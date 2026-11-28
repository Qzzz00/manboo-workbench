// @vitest-environment node
/**
 * Claude 额度「一键接上」那一层(2026-10-03,卡「不让用户知道什么叫 setup-token」;
 * 2026-11-25 改走「窗口 + 回执文件」,原由见文件头)。
 *
 * 这一组钉的是**她能不能只按一颗键**:
 * - 起一扇看得见的窗口跑 Claude 自己的授权(与「登录 X」同一副骨架),授权码她粘进那扇窗;
 * - 密钥从回执文件里收 → 写进凭据库,进度、日志、回包里一个字节都没有(`scrubClaudeToken` 那道闸);
 * - 窗口脚本只跑那一条命令,回执文件 0600、收摊即删。
 *
 * 所有 I/O 全是假的(假写脚本、假开窗口、假回执文件),**绝不起真的命令、绝不开真的窗口**。
 */
import { describe, expect, it, vi } from 'vitest'
import {
  CLAUDE_CONNECT_DONE,
  CLAUDE_CONNECT_NO_CLI,
  CLAUDE_CONNECT_NO_TOKEN,
  CLAUDE_CONNECT_OPENING,
  CLAUDE_CONNECT_TIMEOUT,
  CLAUDE_CONNECT_WAITING,
  claudeConnectFailed,
  claudeConnectScript,
  claudeQuotaWords,
  connectClaudeQuota,
  findClaudeSetupToken,
  findClaudeTokenExpiry,
  resolveClaudeCli,
  scrubClaudeToken,
  stripTerminalPaint,
} from '../src/quota/claudeSetupToken.ts'

/** 假密钥。形状照真的来(前缀 + 够长),但**不是**任何真实凭据。 */
const FAKE_TOKEN = 'sk-ant-oat01-0000000000000000000000000000-fake-for-tests'
/** 回执那几份文件的假路径(workDir 是 /fake/login)。 */
const SCRIPT = '/fake/login/claude-connect.command'
const CAPTURE = '/fake/login/claude-connect.capture'
const EXIT = '/fake/login/claude-connect.exit'
const PID = '/fake/login/claude-connect.pid'

/** 一次「接上」要的那几样,全是假的:没有真窗口、没有真凭据文件。 */
function harness(options: { cli?: string | undefined, openFails?: boolean, saveFails?: boolean } = {}) {
  const files = new Map<string, string>()
  const scripts: { file: string, text: string }[] = []
  const opened: string[] = []
  const saved: string[] = []
  const killed: number[] = []
  const removed: string[] = []
  let timer: (() => void) | undefined
  let ticker: (() => void) | undefined
  const run = connectClaudeQuota({
    findCli: () => (options.cli === undefined ? '/fake/bin/claude' : options.cli),
    workDir: '/fake/login',
    writeScript: async (file, text) => { scripts.push({ file, text }) },
    openTerminal: async (file) => {
      if (options.openFails === true) throw new Error('窗口没能打开')
      opened.push(file)
    },
    readFile: async file => files.get(file),
    removeFiles: async (list) => { for (const file of list) { files.delete(file); removed.push(file) } },
    killRun: (pid) => { killed.push(pid) },
    save: async (token) => {
      if (options.saveFails === true) throw new Error('假的写盘失败')
      saved.push(token)
      return '本周还剩 81%'
    },
    // 计时器与轮询都注入:超时不必真等五分钟,回执那一眼用例自己喊。
    schedule: (fn) => { timer = fn; return { cancel: () => { timer = undefined } } },
    every: (fn) => { ticker = fn; return { cancel: () => { ticker = undefined } } },
  })
  return {
    run, files, scripts, opened, saved, killed, removed,
    fireTimeout: () => timer?.(),
    tick: () => ticker?.(),
  }
}

const settled = () => new Promise(resolve => setTimeout(resolve, 0))

describe('认密钥 / 认有效期 / 抹密钥(纯函数)', () => {
  it('密钥认得出来,认不出来就缺席(绝不编一串)', () => {
    expect(findClaudeSetupToken(`Your token:\n${FAKE_TOKEN}\n`)).toBe(FAKE_TOKEN)
    expect(findClaudeSetupToken('授权完成,没有密钥')).toBeUndefined()
  })

  it('有效期只在命令真的打印了的时候才有', () => {
    expect(findClaudeTokenExpiry('This token expires at 2027-01-02.')).toBe('2027-01-02')
    expect(findClaudeTokenExpiry('有效期至 2027-01-02')).toBe('2027-01-02')
    // 一个日子都没写 → 缺席。界面那一行于是只写「实时」,不编一个到期日(D13)。
    expect(findClaudeTokenExpiry('token created')).toBeUndefined()
  })

  it('★ 任何要上屏的文字先过一道:密钥样子的串抹掉', () => {
    const said = scrubClaudeToken(`failed with ${FAKE_TOKEN} oops`)
    expect(said).not.toContain(FAKE_TOKEN)
    expect(said).not.toContain('sk-ant-')
  })

  it('★ 回执是窗口里那层「皮」的实录:光标码、折行都剥掉之后,密钥还要认得出', () => {
    // 窗口输出的真实样子:几乎每个词之间都有光标码,长串会折行(2026-11-25 真机录的)。
    const painted = `\x1b[2GSuccess!\x1b[20GYour long-lived token:\r\n\x1b[2Gsk-ant-oat01-00000000000000\r\n\x1b[2G00000000000000-fake-for-tests\r\n`
    const stripped = stripTerminalPaint(painted)
    expect(stripped).not.toContain('\x1b')
    expect(findClaudeSetupToken(stripped.replace(/[\r\n]+/g, ''))).toBe(FAKE_TOKEN)
  })
})

describe('这台机器上 claude 在哪', () => {
  const probe = (files: readonly string[], pathEnv = '') => ({
    pathEnv,
    home: '/fake/home',
    exists: (file: string) => files.includes(file),
    listDir: () => [],
  })

  it('PATH 上有就用 PATH 上那一份', () => {
    expect(resolveClaudeCli(probe(['/usr/bin/claude'], '/usr/bin'))).toBe('/usr/bin/claude')
  })

  it('Claude 官方安装程序装的那一份也认(DSH 的 PATH 里常常没有 ~/.local/bin)', () => {
    expect(resolveClaudeCli(probe(['/fake/home/.claude/local/claude']))).toBe('/fake/home/.claude/local/claude')
  })

  it('★ Homebrew 装的那一份也认 —— DSH 继承的 PATH 里常常没有 /opt/homebrew/bin', () => {
    expect(resolveClaudeCli(probe(['/opt/homebrew/bin/claude']))).toBe('/opt/homebrew/bin/claude')
  })

  it('一处都没有就回 undefined(调用方据此说那句人话,不猜一个路径)', () => {
    expect(resolveClaudeCli(probe([]))).toBeUndefined()
  })
})

describe('那份窗口脚本', () => {
  const paths = { pid: PID, capture: CAPTURE, exit: EXIT }

  it('只跑那一条授权命令,路径带空格也断不开(这台机器的二进制就在带空格的目录里)', () => {
    const text = claudeConnectScript('/Users/her/Library/Application Support/Claude/claude', paths)
    expect(text).toContain("'/Users/her/Library/Application Support/Claude/claude' setup-token")
  })

  it('★ 回执文件 0600(umask 077):那里面有密钥,同组用户也不许读', () => {
    expect(claudeConnectScript('/fake/bin/claude', paths)).toContain('umask 077')
  })

  it('先清上一轮的回执再起跑 —— 不然上一轮留下的旧密钥会被当成这一轮的', () => {
    const text = claudeConnectScript('/fake/bin/claude', paths)
    expect(text.indexOf(`rm -f '${CAPTURE}'`)).toBeLessThan(text.indexOf('setup-token'))
  })

  it('跑完把退出码写下来(授权没走完与接上了,靠它分清)', () => {
    const text = claudeConnectScript('/fake/bin/claude', paths)
    expect(text).toContain(`'${EXIT}'`)
    expect(text).toContain('PIPESTATUS')
  })

  it('把自己的 pid 写下来 —— 她按「取消」时工作台好把那扇窗里的一组进程收掉', () => {
    expect(claudeConnectScript('/fake/bin/claude', paths)).toContain(`'${PID}'`)
  })

  it('脚本里一个字节的密钥形状都没有(它只是管道,不是容器)', () => {
    expect(claudeConnectScript('/fake/bin/claude', paths)).not.toContain('sk-ant')
  })
})

describe('一键接上:几种结局', () => {
  it('① 回执里出现密钥 → 写进凭据库、格子变实时,回执文件当场删掉,进度里一个字节都没有那串', async () => {
    const { run, files, scripts, opened, saved, removed, tick } = harness()

    expect(run.progress().state).toBe('opening')
    expect(run.progress().message).toBe(CLAUDE_CONNECT_OPENING)

    await settled()
    // 窗口开起来了,脚本写的是那一条命令。
    expect(opened).toEqual([SCRIPT])
    expect(scripts).toHaveLength(1)
    expect(scripts[0]!.text).toContain('setup-token')
    expect(run.progress()).toMatchObject({ state: 'waiting', message: CLAUDE_CONNECT_WAITING })

    // 她在浏览器里授权、把码粘进窗口,命令把密钥打印出来 → tee 落进回执。
    files.set(CAPTURE, `Welcome to Claude Code\nSuccess! expires at 2027-01-02\n${FAKE_TOKEN}\n`)
    tick()
    await settled()

    expect(saved).toEqual([FAKE_TOKEN])
    const done = run.progress()
    expect(done.state).toBe('done')
    // 「接上了 · 本周还剩 81%」—— 那个数是采了一轮真读到的,读不到就只说「接上了」。
    expect(done.message).toBe(`${CLAUDE_CONNECT_DONE} · 本周还剩 81%`)
    expect(done.expires_at).toBe('2027-01-02')
    expect(JSON.stringify(done)).not.toContain('sk-ant-')
    // ★ 回执当场删掉:密钥不该在凭据库之外的地方躺着。
    expect(removed).toContain(CAPTURE)
    expect(removed).toContain(EXIT)
    expect(removed).toContain(PID)
  })

  it('② 窗口关停了也没见到密钥 → 如实说没成,不写任何凭据', async () => {
    const { run, files, saved, tick } = harness()
    await settled()
    files.set(PID, '4242')
    files.set(EXIT, '1')
    tick()
    await settled()

    expect(saved).toEqual([])
    expect(run.progress()).toMatchObject({ state: 'failed', message: claudeConnectFailed(CLAUDE_CONNECT_NO_TOKEN) })
  })

  it('③ 超时 → 把那扇窗里的一组进程收掉、回执删掉,并说「再试一次」', async () => {
    const { run, files, killed, removed, fireTimeout } = harness()
    await settled()
    files.set(PID, '4242')
    fireTimeout()
    await settled()

    expect(killed).toEqual([4242])
    expect(removed).toEqual(expect.arrayContaining([CAPTURE, EXIT, PID]))
    expect(run.progress()).toMatchObject({ state: 'failed', message: claudeConnectFailed(CLAUDE_CONNECT_TIMEOUT) })
  })

  it('④ 这台电脑上没装那一份 → 一次脚本都不写,给出能照做的那一步', () => {
    const writeScript = vi.fn()
    const run = connectClaudeQuota({
      findCli: () => undefined,
      workDir: '/fake/login',
      writeScript: writeScript as never,
      openTerminal: async () => {},
      readFile: async () => undefined,
      removeFiles: async () => {},
      killRun: () => {},
      save: async () => undefined,
    })
    expect(writeScript).not.toHaveBeenCalled()
    expect(run.progress()).toEqual({ state: 'failed', message: CLAUDE_CONNECT_NO_CLI })
    // 「先在 Claude 桌面端里装一次」那一步要**写在话里**,不是让她自己猜。
    expect(CLAUDE_CONNECT_NO_CLI).toContain('Claude 桌面端')
    // ★ 而且不说程序员的话(同设置页那条老纪律:tests/client-settings-groups.test.tsx 的 ④)。
    for (const jargon of ['命令行', 'CLI', '终端', 'Terminal', 'setup-token']) {
      expect(CLAUDE_CONNECT_NO_CLI).not.toContain(jargon)
    }
  })

  it('⑤ 窗口没能打开 → 如实说没成(而不是挂在「等你授权」上等五分钟)', async () => {
    const { run } = harness({ openFails: true })
    await settled()
    const said = run.progress()
    expect(said.state).toBe('failed')
    expect(said.message).toBe(claudeConnectFailed('窗口没能打开'))
  })

  it('⑥ 取消:把那扇窗收掉、状态回「没在接」—— 之后回执里迟到的那串一概不算数', async () => {
    const { run, files, killed, tick } = harness()
    await settled()
    files.set(PID, '4242')

    run.cancel()
    await settled()
    expect(killed).toEqual([4242])
    expect(run.progress().state).toBe('idle')

    // 取消之后迟到的密钥一概不算数(否则会把界面又点亮成「接上了」)。
    files.set(CAPTURE, `${FAKE_TOKEN}\n`)
    tick()
    await settled()
    expect(run.progress().state).toBe('idle')
  })

  it('⑦ 存凭据这一步自己失败时,如实说没成(而不是说「接上了」)', async () => {
    const { run, files, tick } = harness({ saveFails: true })
    await settled()
    files.set(CAPTURE, `${FAKE_TOKEN}\n`)
    tick()
    await settled()
    expect(run.progress()).toMatchObject({ state: 'failed', message: claudeConnectFailed('假的写盘失败') })
  })

  it('★ 进度那几句人话里不说程序员的话(界面纪律同 NO_CLI 那条)', () => {
    for (const words of [CLAUDE_CONNECT_OPENING, CLAUDE_CONNECT_WAITING, CLAUDE_CONNECT_DONE]) {
      for (const jargon of ['命令行', 'CLI', '终端', 'Terminal', 'setup-token']) {
        expect(words).not.toContain(jargon)
      }
    }
    // 要等她在浏览器里授权、把码粘进窗口 —— 这两步都得写在话里。
    expect(CLAUDE_CONNECT_WAITING).toContain('浏览器')
    expect(CLAUDE_CONNECT_WAITING).toContain('窗口')
  })
})

describe('接上之后那半句「本周还剩 x%」', () => {
  it('周窗口有就说周的 —— 她问的是「这周还能用多少」', () => {
    expect(claudeQuotaWords({
      kind: 'quota',
      windows: [{ label: '5h', left_pct: 42 }, { label: '周', left_pct: 81 }],
    })).toBe('本周还剩 81%')
  })

  it('只有短窗口时照实说那一扇,不把它冒充成周', () => {
    expect(claudeQuotaWords({ kind: 'quota', windows: [{ label: '5h', left_pct: 9 }] })).toBe('5h 还剩 9%')
  })

  it('★ 取不到数就不说 —— 不编一个百分比(D13)', () => {
    expect(claudeQuotaWords({ kind: 'unknown', note: '取不到' })).toBeUndefined()
    expect(claudeQuotaWords(undefined)).toBeUndefined()
    expect(claudeQuotaWords({ kind: 'quota', windows: [] })).toBeUndefined()
  })
})
