// @vitest-environment node
/**
 * 第五回合补充(2026-11-30):Claude 心跳改由 Mac 侧探测代发。
 *
 * 虚拟机里发 curl 到 Mac:8791 实测不通(直连被沙箱拦、走出网代理被白名单拦),改成**工作台服务端内嵌一个探测模块**,
 * 跟着 DSH 自起:借工作台现成的「读窗口那只手」(壳 `agent_read`,辅助功能只读,早就在读各家 Agent 的窗口)
 * 隔一会儿看一眼 Claude 桌面 App(com.anthropic.claudefordesktop)的窗口:
 *
 * - 窗口里有「停止」一类的键(侧栏里的不算)→ working(在干活);
 * - 对话区尾巴上露着「允许 / 拒绝」这类批准键 → waiting(在等你;压过停止键 —— 它停在那儿等他点);
 * - App 开着、两样都没有 → done(空闲);
 * - App 没开 / 读不到窗口 / 壳没连上 → 不报,交给 3 分钟失联(读不到);
 * - 窗口被窗口槽藏着(辅助功能树停在藏起那一刻,看不准)→ 沿用上一次看得见时的判断保活,最多 10 分钟。
 *
 * 只报状态,不报内容:activity 只能是固定词表(在干活 / 在等你 / 空闲),窗口标题、对话、侧栏一个字都不进心跳与台账。
 * 报送:变了立刻报;不变每 75 秒补一跳保活;两跳之间至少 30 秒。走的是 /activity/external 背后同一个台账函数(进程内,不出网)。
 * 失联:**哪一态都按 3 分钟**(有了保活,waiting / done 也会一直跳;App 一关就不跳了)—— 第五回合「waiting 挂 12 小时」那条作废。
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { WindowRead } from '../src/server/agentWindowModel.ts'
import { createActivityLedger } from '../src/server/activityLedger.ts'
import {
  CLAUDE_WATCH_HIDDEN_KEEP_MS, CLAUDE_WATCH_KEEPALIVE_MS, CLAUDE_WATCH_MIN_GAP_MS, CLAUDE_WATCH_TEXT, claudeStateOf, createClaudeMacWatch,
  type ClaudeWatchBeat,
} from '../src/server/claudeMacWatch.ts'
import { TIMELINE_COPY, nowCells } from '../src/client/timelineModel.ts'

const dirs: string[] = []
afterEach(() => { while (dirs.length) rmSync(dirs.pop() as string, { recursive: true, force: true }) })
function tmp(): string {
  const dir = mkdtempSync(join(tmpdir(), 'wb-claude-watch-'))
  dirs.push(dir)
  return dir
}

/** 一段谁都不该看到的会话标题 / 对话(窗口里有,心跳里不许出现)。 */
const SECRET = '给回响实验室写的第三版脚本'

function read(over: Partial<WindowRead> = {}): WindowRead {
  return {
    running: true,
    windows: 1,
    window: { w: 1200, h: 800 },
    title: `${SECRET} - Claude`,
    sidebar: { x: 0, y: 0, w: 260, h: 800 },
    stop: [],
    tail: [{ x: 400, y: 500, w: 600, h: 20, t: SECRET }],
    side: [{ x: 10, y: 100, w: 240, h: 20, t: SECRET, sel: true }],
    ...over,
  }
}
const STOP = { x: 900, y: 700, w: 24, h: 24 }
const APPROVE = [
  { x: 600, y: 600, w: 80, h: 28, t: '允许', ctl: true },
  { x: 700, y: 600, w: 80, h: 28, t: '拒绝', ctl: true },
]

describe('状态映射(纯函数)', () => {
  it('★ 四种结果:停止键 → working;批准键 → waiting(压过停止键);开着没动静 → done;没开 / 读不到 → 不报', () => {
    expect(claudeStateOf(read({ stop: [STOP] }))).toBe('working')
    expect(claudeStateOf(read({ stop: [STOP], tail: [...APPROVE] }))).toBe('waiting')
    expect(claudeStateOf(read())).toBe('done')
    expect(claudeStateOf(undefined)).toBeUndefined()
    expect(claudeStateOf(read({ running: false }))).toBeUndefined()
    expect(claudeStateOf(read({ ax_err: -25204 }))).toBeUndefined()
    expect(claudeStateOf(read({ windows: 0 }))).toBeUndefined()
  })

  it('侧栏里的停止键不算;对话里的字恰好是「允许」但不是键,也不算批准', () => {
    expect(claudeStateOf(read({ stop: [{ x: 20, y: 300, w: 20, h: 20 }] }))).toBe('done')
    expect(claudeStateOf(read({ tail: [{ x: 400, y: 500, w: 600, h: 20, t: '允许' }] }))).toBe('done')
  })

  it('英文界面的批准键也认(Allow / Deny / Always allow)', () => {
    expect(claudeStateOf(read({ tail: [{ x: 600, y: 600, w: 80, h: 28, t: 'Always allow', ctl: true }] }))).toBe('waiting')
    expect(claudeStateOf(read({ tail: [{ x: 600, y: 600, w: 80, h: 28, t: 'Deny', ctl: true }] }))).toBe('waiting')
  })

  it('窗口被窗口槽藏着:这一眼看不准,沿用上一次(keep)', () => {
    expect(claudeStateOf(read({ hidden: true }))).toBe('keep')
  })

  it('★ 文案只有固定词表', () => {
    expect(CLAUDE_WATCH_TEXT).toEqual({ working: '在干活', waiting: '在等你', done: '空闲' })
  })
})

function harness(start = 1_000_000) {
  let clock = start
  let next: WindowRead | undefined | Error = undefined
  const beats: ClaudeWatchBeat[] = []
  const logs: string[] = []
  const watch = createClaudeMacWatch({
    read: async () => { if (next instanceof Error) throw next; return next },
    report: beat => beats.push(beat),
    nowMs: () => clock,
    log: line => logs.push(line),
  })
  return {
    beats, logs, watch,
    set(value: WindowRead | undefined | Error) { next = value },
    async at(ms: number) { clock = start + ms; await watch.tick() },
  }
}

describe('报送节奏', () => {
  it('★ 变了立刻报;不变每 75 秒补一跳保活', async () => {
    const h = harness()
    h.set(read({ stop: [STOP] }))
    await h.at(0)
    await h.at(20_000)
    await h.at(60_000)
    expect(h.beats.map(b => b.state)).toEqual(['working'])
    await h.at(CLAUDE_WATCH_KEEPALIVE_MS)
    expect(h.beats.map(b => b.state)).toEqual(['working', 'working'])
    expect(CLAUDE_WATCH_KEEPALIVE_MS).toBeGreaterThanOrEqual(60_000)
    expect(CLAUDE_WATCH_KEEPALIVE_MS).toBeLessThanOrEqual(90_000)
  })

  it('★ 两跳之间至少 30 秒:刚报完就变了,等够 30 秒再报', async () => {
    const h = harness()
    h.set(read({ stop: [STOP] }))
    await h.at(0)
    h.set(read())
    await h.at(20_000)
    expect(h.beats.map(b => b.state)).toEqual(['working'])
    await h.at(CLAUDE_WATCH_MIN_GAP_MS)
    expect(h.beats.map(b => b.state)).toEqual(['working', 'done'])
  })

  it('★ App 没开 / 壳没连上 / 读出错:一跳都不报(交给 3 分钟失联),出错只记一行,不刷屏', async () => {
    const h = harness()
    h.set(undefined)
    await h.at(0)
    h.set(new Error('壳没连上'))
    await h.at(20_000)
    await h.at(40_000)
    await h.at(60_000)
    expect(h.beats).toEqual([])
    expect(h.logs.length).toBeLessThanOrEqual(1)
    h.set(read())
    await h.at(80_000)
    expect(h.beats.map(b => b.state)).toEqual(['done'])
  })

  it('窗口藏着:沿用上一次的判断保活,最多 10 分钟;之后不再跳', async () => {
    const h = harness()
    h.set(read())
    await h.at(0)
    h.set(read({ hidden: true }))
    await h.at(CLAUDE_WATCH_KEEPALIVE_MS)
    expect(h.beats.map(b => b.state)).toEqual(['done', 'done'])
    // 从最后一次看得见(第 0 秒)算起过了 10 分钟:藏着的那一眼不再算数,不跳 → 交给 3 分钟失联。
    await h.at(CLAUDE_WATCH_HIDDEN_KEEP_MS + CLAUDE_WATCH_KEEPALIVE_MS)
    expect(h.beats.map(b => b.state)).toEqual(['done', 'done'])
  })

  it('★ 心跳里没有会话内容:窗口标题、对话、侧栏里的字一个都不带', async () => {
    const h = harness()
    for (const [ms, value] of [[0, read({ stop: [STOP] })], [40_000, read({ tail: [...APPROVE] })], [80_000, read()]] as const) {
      h.set(value)
      await h.at(ms)
    }
    expect(h.beats.map(b => b.state)).toEqual(['working', 'waiting', 'done'])
    for (const beat of h.beats) {
      expect(Object.values(CLAUDE_WATCH_TEXT)).toContain(beat.activity)
      expect(JSON.stringify(beat)).not.toContain(SECRET)
    }
  })
})

describe('接到台账与「现在」一行', () => {
  it('★ 报进台账就是 claude 的外部自报;三分钟没新心跳,哪一态都算失联(空闲也不例外)', () => {
    const ledger = createActivityLedger({ dir: tmp() })
    const T0 = 1_796_000_000
    ledger.external({ source: 'claude', state: 'done', activity: CLAUDE_WATCH_TEXT.done, project: '工作台修复' }, T0)
    expect(ledger.externalNow(T0 + 120)[0]).toMatchObject({ source: 'claude', state: 'done', stale: false })
    const later = ledger.externalNow(T0 + 181)
    expect(later[0]).toMatchObject({ state: 'done', stale: true })
    const cell = nowCells([], new Set(), { external: later, nowSec: T0 + 181 }).find(one => one.source === 'claude')
    expect(cell).toMatchObject({ text: TIMELINE_COPY.unread, tip: TIMELINE_COPY.staleTip })
  })

  it('等你:有保活就一直红点;App 关了三分钟没新心跳,同样降成读不到(不挂 12 小时)', () => {
    const ledger = createActivityLedger({ dir: tmp() })
    const T0 = 1_796_000_000
    ledger.external({ source: 'claude', state: 'waiting', activity: CLAUDE_WATCH_TEXT.waiting, project: '工作台修复' }, T0)
    ledger.external({ source: 'claude', state: 'waiting', activity: CLAUDE_WATCH_TEXT.waiting, project: '工作台修复' }, T0 + 75)
    expect(nowCells([], new Set(), { external: ledger.externalNow(T0 + 150), nowSec: T0 + 150 }).find(one => one.source === 'claude'))
      .toMatchObject({ waiting: true })
    expect(ledger.externalNow(T0 + 75 + 181)[0]).toMatchObject({ state: 'waiting', stale: true })
  })
})
