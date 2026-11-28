/**
 * Claude 额度「一键接上」(2026-10-03,卡「不让用户知道什么叫 setup-token」;
 * 2026-11-25 改走「窗口 + 回执文件」)。
 *
 * ## 2026-11-25 为什么改
 *
 * 旧路在后台起 `claude setup-token`、从它的 stdout 里捡授权链接与密钥。2.1.x 起那条命令
 * 整副界面只画在真终端上(Ink):**管道里一个字节都没有** —— 真机实测 40 秒零输出;
 * 而且它自己开浏览器,授权完还要把页面给的那串码**粘回那扇窗**。后台那一份 stdin 关着,
 * 码永远没人粘,浏览器授权完回跳的地址早已没人听 —— 她授权多少次都是「没走完」,
 * 看到的只是浏览器一遍遍弹授权页(2026-11-25 她手机反馈的真实现场)。
 *
 * ## 这一层现在做什么
 *
 * 与「登录 X」同一副骨架(`server/agentCapsIo.ts` 的 loginLauncher,那张卡早就写过:
 * 「有时还要把一串码贴回来 —— 一扇看得见的窗口」):写一份 `.command` 脚本、用「终端」
 * 打开。窗口里跑 Claude 自己的授权命令:浏览器她自己点「Authorize」,那串码她粘进窗口。
 * 脚本用 tee 把窗口输出记进 0600 的回执文件;工作台每两秒看一眼:
 * - 密钥出现 → 收进凭据库(0600),回执当场删掉,格子变实时(`quota/claudeHeaders.ts` 那条唯一实时的路);
 * - 退出码先出现而密钥没来 → 授权没走完,如实说。
 *
 * ## 纪律(AGENTS.md:不展示或写入 API Key、密码、Cookie、Token 或其他凭据)
 *
 * - 密钥**只经过一条路**:回执文件(0600,收摊即删)→ `save()` → 0600 的凭据文件。
 *   进度、错误信息、HTTP 回包、日志里一个字节都没有(`scrubClaudeToken` 是那道闸)。
 * - 有效期**读到才说**:回执里没有就缺席,界面那一行只写「实时」,不编一个到期日(D13)。
 * - 找不到那条命令时**一个文件都不写**,如实说「这台电脑上没装」并给出那一步。
 */
import type { QuotaEntry } from '../protocol.ts'
import type { AgentCliProbe } from '../server/agentDispatch.ts'
import { resolveAgentCli } from '../server/agentDispatch.ts'

/** 进度的形状。与 Kimi 那套登录进度逐字同形(state + 一句人话),界面因此能用同一副骨架轮询。 */
export interface ClaudeConnectProgress {
  state: 'idle' | 'opening' | 'waiting' | 'done' | 'failed'
  message: string
  /**
   * 这把密钥到哪天(`YYYY-MM-DD`)。**只有回执里真的写了才有** —— 读不到就缺席,
   * 设置里那一行于是只写「实时」。进程重启后这半句也会缺席(它只在内存里),那同样是实话。
   */
  expires_at?: string
}

export const CLAUDE_CONNECT_OPENING = '正在打开授权窗口…'
export const CLAUDE_CONNECT_WAITING = '开了一个窗口:在浏览器里授权之后,把页面给你的那串码粘进那个窗口,这边会自己接上(最多 5 分钟)'
export const CLAUDE_CONNECT_DONE = '接上了'
export const CLAUDE_CONNECT_TIMEOUT = '等了 5 分钟没等到授权完成'
export const CLAUDE_CONNECT_NO_TOKEN = '授权没走完'

/**
 * 这台电脑上找不到那条命令时那一句。**要给出她能照做的那一步**:
 * 它是 Claude 桌面端自己装的(设置里就有那一项),不是让她去终端里敲什么。
 *
 * ★ 措辞里**不出现「命令行 / CLI / 终端」**:界面上不说程序员的话是设置页那条老纪律
 * (`tests/client-settings-groups.test.tsx` 的 ④ 走六组逐词查)。
 */
export const CLAUDE_CONNECT_NO_CLI
  = '还差一步:这台电脑上还没装 Claude Code —— 打开 Claude 桌面端,在它的设置里装一次,装完回来再点一次「接上」'

/** 没成时那一句。原因在前,下一步在后 —— 她看完就知道还能再点一次。 */
export function claudeConnectFailed(why: string): string {
  return `没成:${why},再试一次`
}

/** 密钥长什么样。认它只为两件事:从回执里把它捡出来、以及**从任何要上屏的文字里把它抹掉**。 */
const TOKEN_PATTERN = /sk-ant-[A-Za-z0-9_-]{16,}/

/** 任何要上屏 / 进回包的文字都先过这一道。 */
export function scrubClaudeToken(text: string): string {
  return text.replace(new RegExp(TOKEN_PATTERN.source, 'g'), '[密钥已抹掉]')
}

export function findClaudeSetupToken(text: string): string | undefined {
  return TOKEN_PATTERN.exec(text)?.[0]
}

/**
 * 有效期。命令行的措辞会变,所以**只认「某个表示到期的词 + 一个日子」这一种形状**;
 * 认不出就缺席 —— 到期日是她要信的东西,猜一个比不说糟得多。
 */
export function findClaudeTokenExpiry(text: string): string | undefined {
  const hit = /(?:expires?(?:\s+(?:at|on))?|expiry|expiration|有效期(?:至)?|到期(?:日|时间)?)\D{0,24}?(\d{4}-\d{2}-\d{2})/i.exec(text)
  return hit?.[1]
}

/**
 * 剥掉窗口那层「皮」。回执是终端的**实录**:几乎每个词之间都有光标码,长串会折行
 * (2026-11-25 真机录的:CSI、OSC 超链接、ESC 7/8、退格全有)。剥干净之后密钥才认得出。
 */
export function stripTerminalPaint(text: string): string {
  return text
    .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '') // CSI:光标、颜色、模式
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '') // OSC:标题、超链接
    .replace(/\x1b[()#%][0-9A-Za-z]/g, '') // 字符集那一类三字节序列
    .replace(/\x1b./gs, '') // 剩下的两字节序列(ESC 7 / ESC c / ESC M …)
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '') // 控制字符(退格那一些;\t \r \n 留下)
}

/** Homebrew 装的那两个位置。DSH 继承来的 PATH 里常常没有它们,所以单独探一遍。 */
const BREW_BINS: readonly string[] = ['/opt/homebrew/bin/claude', '/usr/local/bin/claude']

/**
 * 这台电脑上 `claude` 在哪。**先问派活那条已有的接缝**(`resolveAgentCli`:PATH →
 * `~/.local/bin` → `~/.claude/local` → Claude 桌面端自己管的那一份,含版本/构建哈希子目录),
 * 它说没有再补 Homebrew 那两个。
 */
export function resolveClaudeCli(probe: AgentCliProbe): string | undefined {
  const found = resolveAgentCli('claude', probe)
  if (found.found) return found.bin
  for (const bin of BREW_BINS) if (probe.exists(bin)) return bin
  return undefined
}

/** 接上之后那半句:「本周还剩 81%」。取不到数就缺席 —— 不编一个百分比(D13)。 */
export function claudeQuotaWords(entry: QuotaEntry | undefined): string | undefined {
  if (entry === undefined || entry.kind !== 'quota') return undefined
  const windows = entry.windows.filter(one => Number.isFinite(one.left_pct))
  if (windows.length === 0) return undefined
  // 她问的是「这周还能用多少」,所以周窗口优先;没有周窗口就照实说最紧的那一扇,不冒充成周。
  const week = windows.find(one => one.label.includes('周'))
  if (week !== undefined) return `本周还剩 ${Math.round(week.left_pct)}%`
  const tightest = [...windows].sort((left, right) => left.left_pct - right.left_pct)[0]!
  return `${tightest.label} 还剩 ${Math.round(tightest.left_pct)}%`
}

/** 脚本与回执各自叫什么。都在 workDir 里(生产:`~/.dsh/workbench/login`,与「登录 X」同一个目录)。 */
export interface ClaudeConnectPaths {
  script: string
  /** 窗口输出的实录(0600)——密钥会来这儿躺一小会儿,收走就删。 */
  capture: string
  /** 命令跑完把退出码写在这儿:密钥没来而它来了 = 授权没走完。 */
  exit: string
  /** 脚本自己的 pid:她按「取消」时工作台好把那扇窗里的一组进程收掉。 */
  pid: string
}

export function claudeConnectPaths(workDir: string): ClaudeConnectPaths {
  return {
    script: `${workDir}/claude-connect.command`,
    capture: `${workDir}/claude-connect.capture`,
    exit: `${workDir}/claude-connect.exit`,
    pid: `${workDir}/claude-connect.pid`,
  }
}

/** shell 单引号写法:路径里有空格、有单引号都断不开(这台机器的二进制就在带空格的目录里)。 */
function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`
}

/**
 * 那份窗口脚本。**它只是管道,不是容器**:脚本里一个字节的密钥形状都没有;
 * 回执文件 0600(umask 077),只有本用户读得到。
 */
export function claudeConnectScript(bin: string, paths: Omit<ClaudeConnectPaths, 'script'>): string {
  return `#!/bin/bash
# 工作台「接上 Claude」:这扇窗口里跑的是 Claude 自己的授权,账号密码与那串码都不经过工作台。
umask 077
echo $$ > ${shellQuote(paths.pid)}
rm -f ${shellQuote(paths.capture)} ${shellQuote(paths.exit)}
${shellQuote(bin)} setup-token 2>&1 | tee ${shellQuote(paths.capture)}
echo "\${PIPESTATUS[0]}" > ${shellQuote(paths.exit)}
`
}

export interface ClaudeConnectDeps {
  /** 这台电脑上 `claude` 在哪。回 `undefined` = 没装(那时一个文件都不写)。 */
  findCli: () => string | undefined
  /** 脚本与回执放哪个目录(生产:`~/.dsh/workbench/login`)。 */
  workDir: string
  /** 写一份 `.command` 脚本(0700)。 */
  writeScript: (file: string, text: string) => Promise<void>
  /** 用「终端」打开那份脚本。开不起来要抛 —— 那时如实说「没成」,不挂在「等你授权」上等五分钟。 */
  openTerminal: (file: string) => Promise<void>
  /** 读回执文件:没有就 `undefined`。**绝不抛**(下一轮再来看)。 */
  readFile: (file: string) => Promise<string | undefined>
  /** 收摊:删掉回执那几份。**绝不抛**。 */
  removeFiles: (files: readonly string[]) => Promise<void>
  /** 把那扇窗里的一组进程收掉(pid 来自 pid 文件)。**绝不抛**。 */
  killRun: (pid: number) => void
  /**
   * 拿到密钥之后那一步:写进凭据库(0600)+ 立刻采一轮,回一句「本周还剩 81%」。
   * 读不到那个数就回 `undefined` —— 那时只说「接上了」。
   *
   * ★ 密钥**只从这里出去**。它自己失败(写盘坏了)要抛,我们据此如实说没成。
   */
  save: (token: string, expiresAt?: string) => Promise<string | undefined>
  /** 最多等多久(缺省 5 分钟 —— 界面上那句话里写的就是这个数)。 */
  timeoutMs?: number
  /** 计时器(测试注入,免得真等五分钟)。 */
  schedule?: (fn: () => void, ms: number) => { cancel: () => void }
  /** 每两秒看一眼回执(测试注入,用例自己喊那一眼)。 */
  every?: (fn: () => void, ms: number) => { cancel: () => void }
}

export interface ClaudeConnectRun {
  progress: () => ClaudeConnectProgress
  /** 她按「取消」,或者上一次还挂着时又按了一次「接上」:收掉那扇窗、状态回「没在接」。 */
  cancel: () => void
}

/**
 * 这条路要**外面那几只手**(写脚本、开窗口、读回执、收进程)。
 *
 * 为什么不在 `server/http.ts` 里直接碰文件与进程:那一层一个子进程都不起、一个文件都不写
 * (这类事一律在 `src/index.ts` 那半区接线,`runCommand` / `loginLauncher` 都是这么来的)。
 * **缺席 = 这台服务没接这条路** → `/quota/connect/claude` 整条 404,设置里那颗「接上」键照旧不画
 * (不摆一颗点了没用的按钮)。
 */
export type ClaudeConnectIo = Pick<
  ClaudeConnectDeps,
  'findCli' | 'workDir' | 'writeScript' | 'openTerminal' | 'readFile' | 'removeFiles' | 'killRun'
>

export const CLAUDE_CONNECT_TIMEOUT_MS = 5 * 60_000
/** 每两秒看一眼回执 —— 与界面问进度的节奏一样,密钥出现最迟两秒后就被收走。 */
export const CLAUDE_CONNECT_POLL_MS = 2_000

/**
 * 起一次「接上」。**立刻返回**(写脚本、开窗口是异步的;授权要她在浏览器里走几十秒到几分钟),
 * 进度另外轮询 —— 与 Kimi 那条登录路同一副骨架。
 */
export function connectClaudeQuota(deps: ClaudeConnectDeps): ClaudeConnectRun {
  let progress: ClaudeConnectProgress = { state: 'opening', message: CLAUDE_CONNECT_OPENING }
  /** 已经收摊了(取消 / 超时 / 成了 / 没成):之后回执里迟到的内容一概不算数。 */
  let closed = false
  let timer: { cancel: () => void } | undefined
  let poller: { cancel: () => void } | undefined
  const paths = claudeConnectPaths(deps.workDir)

  const bin = deps.findCli()
  if (bin === undefined) {
    // 没装那一份:一个文件都不写,如实说那一步。
    return { progress: () => ({ state: 'failed', message: CLAUDE_CONNECT_NO_CLI }), cancel: () => {} }
  }

  function stop(): void {
    closed = true
    timer?.cancel()
    timer = undefined
    poller?.cancel()
    poller = undefined
    // 那扇窗里的一组进程收掉。读得到 pid 才杀;读不到说明脚本根本没起来,没什么可杀。
    void deps.readFile(paths.pid).then((raw) => {
      const pid = raw === undefined ? NaN : Number.parseInt(raw, 10)
      if (Number.isInteger(pid) && pid > 1) deps.killRun(pid)
    })
    // 回执当场删掉:密钥不该在凭据库之外的地方躺着。
    void deps.removeFiles([paths.capture, paths.exit, paths.pid])
  }

  function fail(why: string): void {
    if (closed) return
    stop()
    progress = { state: 'failed', message: claudeConnectFailed(scrubClaudeToken(why)) }
  }

  async function onToken(token: string, expiresAt: string | undefined): Promise<void> {
    // 先收摊再写:写盘这一步要几十毫秒,这期间不该再有第二次「拿到密钥」。
    stop()
    let words: string | undefined
    try { words = await deps.save(token, expiresAt) }
    catch (error) {
      // 这里**绝不**把原始错误原样带出去:它可能把我们刚传进去的那串密钥打出来。
      progress = { state: 'failed', message: claudeConnectFailed(scrubClaudeToken(error instanceof Error ? error.message : '密钥没能存下来')) }
      return
    }
    progress = {
      state: 'done',
      message: words === undefined ? CLAUDE_CONNECT_DONE : `${CLAUDE_CONNECT_DONE} · ${words}`,
      ...(expiresAt === undefined ? {} : { expires_at: expiresAt }),
    }
  }

  /** 那一眼:密钥来了收密钥;退出码来了而密钥没来,如实说没走完。 */
  async function look(): Promise<void> {
    if (closed) return
    try {
      const raw = await deps.readFile(paths.capture)
      if (raw !== undefined) {
        const plain = stripTerminalPaint(raw)
        // 长密钥在窗口里会折行 —— 剥掉那层「皮」之后把行接回去再认。
        const token = findClaudeSetupToken(plain.replace(/[\r\n]+/g, ''))
        if (token !== undefined) {
          await onToken(token, findClaudeTokenExpiry(plain.replace(/[\r\n]+/g, ' ')))
          return
        }
      }
      if (closed) return
      if (await deps.readFile(paths.exit) !== undefined) fail(CLAUDE_CONNECT_NO_TOKEN)
    }
    catch { /* 这一轮眼看花了不算事 —— 下一轮再来;deps 按契约本就不该抛 */ }
  }

  const schedule = deps.schedule ?? ((fn, ms) => {
    const handle = setTimeout(fn, ms)
    handle.unref?.()
    return { cancel: () => clearTimeout(handle) }
  })
  const every = deps.every ?? ((fn, ms) => {
    const handle = setInterval(fn, ms)
    handle.unref?.()
    return { cancel: () => clearInterval(handle) }
  })

  void (async () => {
    try {
      // 先清上一轮的回执再起跑:上一轮留下的旧密钥不该被当成这一轮的。
      await deps.removeFiles([paths.capture, paths.exit, paths.pid])
      await deps.writeScript(paths.script, claudeConnectScript(bin, paths))
      await deps.openTerminal(paths.script)
    }
    catch (error) {
      fail(error instanceof Error ? error.message : '窗口没能打开')
      return
    }
    // 启动那几十毫秒里她可能已按了取消 —— 那时什么都不再点亮。
    if (closed) return
    progress = { state: 'waiting', message: CLAUDE_CONNECT_WAITING }
    poller = every(() => { void look() }, CLAUDE_CONNECT_POLL_MS)
    timer = schedule(() => fail(CLAUDE_CONNECT_TIMEOUT), deps.timeoutMs ?? CLAUDE_CONNECT_TIMEOUT_MS)
  })()

  return {
    progress: () => progress,
    cancel: () => {
      if (closed) return
      stop()
      // 回「没在接」而不是「没成」:她自己取消的,界面上不该挂一句红字。
      progress = { state: 'idle', message: '' }
    },
  }
}
