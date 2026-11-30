/**
 * Claude 心跳改由 Mac 侧探测代发(2026-11-30 第五回合补充;规格《第五回合补充 · Claude 心跳改 Mac 侧探测》)。
 *
 * 第五回合原方案是 Claude 在虚拟机里自己 curl 到 Mac:8791 —— 实测直连局域网被沙箱拦(exit 7)、走出网代理被白名单拦(403),
 * 此路不通。改成**工作台服务端内嵌一个探测模块**,跟着 DSH 自起(规格「运行形态」第 ① 种,不用另装 launchd 守护):
 *
 * - **怎么看**:借工作台现成的「读窗口那只手」—— 壳 `agent_read`(workbench-app/Sources/AgentWindow.swift,辅助功能只读;
 *   agentDiscovery 早就拿它读各家 Agent 的窗口,权限是壳那一份,不用另授)。规格首选的「本地信号文件」没走:
 *   Claude 桌面 App 的会话状态在云端、App 的数据目录不对外,读那里既不可靠也碰红线;窗口上的「停止」键与批准键是现成的状态指示。
 * - **只用状态,不用内容**:只看「停止」一类的键在不在(侧栏里的不算,判法同 summarizeRead)、对话区尾巴上有没有
 *   「允许 / 拒绝」这类**键**(只认键上的字,整句比对;对话里的字不算)。窗口标题、对话、侧栏一个字都不往外送;
 *   心跳的 activity 只有固定词表 `CLAUDE_WATCH_TEXT`。
 * - **不碰 App**:只读,不点、不键、不注入、不抢焦点(`agent_read` 本来就是只读的那一支)。
 * - **映射**:批准键露着 → waiting(在等你,压过停止键 —— 它停在那儿等他点);停止键在 → working(在干活);
 *   开着、两样都没有 → done(空闲);没开 / 一扇窗都没有 / 辅助功能读不到 / 壳没连上 → **不报**,交给 3 分钟失联(读不到);
 *   窗口被窗口槽藏着(辅助功能树停在藏起那一刻,看不准)→ 沿用上一次看得见时的判断保活,最多 10 分钟。
 * - **报送**:变了立刻报;不变每 75 秒补一跳保活(规格 60–90 秒);两跳之间至少 30 秒。报进去就是 `/activity/external`
 *   背后同一个台账函数(进程内调用,`source: claude`、`project: 工作台修复`)—— 显示、红点、失联降级、时间带点状描边段全部沿用第五回合。
 * - 读出错只记一行(恢复前不再记),不刷屏。
 */
import { summarizeRead, type WindowRead } from './agentWindowModel.ts'

export const CLAUDE_DESKTOP_BUNDLE = 'com.anthropic.claudefordesktop'
/** 心跳记在哪个项目上(规格固定)。 */
export const CLAUDE_WATCH_PROJECT = '工作台修复'
/** 多久看一眼(规格要求起任务后 60 秒内变「在干活」)。 */
export const CLAUDE_WATCH_PROBE_MS = 20_000
/** 状态不变时多久补一跳保活(规格 60–90 秒)。 */
export const CLAUDE_WATCH_KEEPALIVE_MS = 75_000
/** 两跳之间至少隔多久(规格:不得高于每 30 秒一跳)。 */
export const CLAUDE_WATCH_MIN_GAP_MS = 30_000
/** 窗口藏着时,上一次看得见的判断最多沿用多久。 */
export const CLAUDE_WATCH_HIDDEN_KEEP_MS = 10 * 60_000
/** 心跳里唯一允许出现的几句(规格:固定词表,不报内容)。 */
export const CLAUDE_WATCH_TEXT = { working: '在干活', waiting: '在等你', done: '空闲' } as const

export type ClaudeWatchState = keyof typeof CLAUDE_WATCH_TEXT
export interface ClaudeWatchBeat { state: ClaudeWatchState, activity: string }

/** 批准 / 拒绝一类的**键**(只比键上的字,整句;中英两种界面都认)。 */
const WAITING_CONTROL = /^(允许|允许一次|始终允许|总是允许|仅此一次|拒绝|不允许|批准|allow|allow once|always allow|allow always|deny|don't allow|approve|reject)$/iu

/**
 * 一份窗口读回 → 状态(纯函数)。`undefined` = 这一眼不报(没开 / 读不到);`keep` = 藏着,看不准,沿用上一次。
 */
export function claudeStateOf(read: WindowRead | undefined): ClaudeWatchState | 'keep' | undefined {
  if (read === undefined || !read.running) return undefined
  const summary = summarizeRead(read, 'Claude')
  if (summary.hidden === true) return 'keep'
  if (!summary.ok) return undefined
  if (read.tail.some(block => block.ctl === true && WAITING_CONTROL.test(block.t.trim()))) return 'waiting'
  return summary.busy ? 'working' : 'done'
}

export interface ClaudeMacWatch {
  /** 看一眼,该报就报(用例直接调;start 之后定时调)。 */
  tick(): Promise<void>
  start(): void
  stop(): void
}

export function createClaudeMacWatch(opts: {
  /** 读一次 Claude 的窗口;读不到(没开、壳没连上)回 undefined,出错就抛。 */
  read: () => Promise<WindowRead | undefined>
  report: (beat: ClaudeWatchBeat) => void
  nowMs?: () => number
  log?: (line: string) => void
  probeMs?: number
}): ClaudeMacWatch {
  const nowMs = opts.nowMs ?? Date.now
  /** 最后报出去的那一跳。 */
  let last: { state: ClaudeWatchState, at: number } | undefined
  /** 最后一次真看清(不是藏着)的判断。 */
  let seen: { state: ClaudeWatchState, at: number } | undefined
  let failing = false
  let inflight: Promise<void> | undefined
  let timer: ReturnType<typeof setInterval> | undefined

  async function once(): Promise<void> {
    let read: WindowRead | undefined
    try {
      read = await opts.read()
      failing = false
    }
    catch (error) {
      if (!failing) opts.log?.(`[claude-mac-watch] 读不到 Claude 的窗口,先不报(3 分钟后显示读不到):${error instanceof Error ? error.message : String(error)}`)
      failing = true
      read = undefined
    }
    const now = nowMs()
    const judged = claudeStateOf(read)
    let state: ClaudeWatchState | undefined
    if (judged === 'keep') state = seen !== undefined && now - seen.at <= CLAUDE_WATCH_HIDDEN_KEEP_MS ? seen.state : undefined
    else if (judged !== undefined) {
      state = judged
      seen = { state, at: now }
    }
    if (state === undefined) return
    const gap = last === undefined ? Number.POSITIVE_INFINITY : now - last.at
    const due = last === undefined || state !== last.state ? gap >= CLAUDE_WATCH_MIN_GAP_MS : gap >= CLAUDE_WATCH_KEEPALIVE_MS
    if (!due) return
    last = { state, at: now }
    opts.report({ state, activity: CLAUDE_WATCH_TEXT[state] })
  }

  function tick(): Promise<void> {
    if (inflight !== undefined) return inflight
    inflight = once().finally(() => { inflight = undefined })
    return inflight
  }

  return {
    tick,
    start() {
      if (timer !== undefined) return
      void tick()
      timer = setInterval(() => { void tick() }, opts.probeMs ?? CLAUDE_WATCH_PROBE_MS)
      timer.unref?.()
    },
    stop() {
      if (timer !== undefined) clearInterval(timer)
      timer = undefined
    },
  }
}
