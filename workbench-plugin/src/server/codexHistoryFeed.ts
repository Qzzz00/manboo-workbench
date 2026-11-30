/**
 * Codex 新数据源接进会话表(2026-11-30 第五回合 ①;读法见 codexHistoryDb.ts)。
 *
 * - **什么时候读**:起服务读一遍;`~/.codex` 里 `thread_history_<N>.sqlite` / `state_<N>.sqlite`(及 `-wal`)有写入事件时
 *   去抖读一遍(FSEvents 订阅,空闲零开销);`GET /state` 的组装路径顺手要一次(同 codexSessionFeed.reconcile 的
 *   请求驱动 + 限频:没人看工作台就一次都不读)。不是常驻轮询。
 * - **读通了就报一声**(`onReadable`):工作台据此认「Codex 接上了」—— Codex 这会儿没活也是读得到的真状态(空闲),
 *   不该因为没有会话就写「读不到」。读不通(库不在 / 坏了 / 表的样子不对)不报,「现在」一行照旧如实「读不到」。
 * - **合并去重**:同一条线程老的 rollout 那一路最近报过(`claimedByRollout`),就让给它 —— rollout 是 Codex 的原始记录,
 *   带「在做什么」,比投影库新;只在新库里的线程由这里报。只有老的那一路时,这里一条都不报,行为照旧。
 * - 状态 / 标题 / 时刻没变不重复报;报过在跑、后来新鲜度过了窗口(没收尾的老回合)→ 补一条 offline 收尾,不让它一直「在跑」。
 */
import { watch as fsWatch } from 'node:fs'
import type { WorkbenchEvent } from '../protocol.ts'
import { readCodexHistory, type CodexHistoryRead } from './codexHistoryDb.ts'
import { UNKNOWN_PROJECT } from './sessions.ts'

/** 老 rollout 那一路报过的线程,多久之内算「它在管」(同 rollout 的空闲收尾刻度)。 */
export const CODEX_ROLLOUT_CLAIM_MS = 2 * 60 * 60_000

/** 老 rollout 那一路报过哪些线程(index.ts 在它的 applyEvent 里记一笔;新库那一路据此让开)。 */
export function createCodexRolloutClaims(opts: { nowMs?: () => number, windowMs?: number } = {}): {
  note: (sessionId: string) => void
  has: (sessionId: string) => boolean
} {
  const nowMs = opts.nowMs ?? (() => Date.now())
  const windowMs = opts.windowMs ?? CODEX_ROLLOUT_CLAIM_MS
  const seen = new Map<string, number>()
  return {
    note: (sessionId) => { seen.set(sessionId, nowMs()) },
    has: (sessionId) => {
      const at = seen.get(sessionId)
      return at !== undefined && nowMs() - at <= windowMs
    },
  }
}

export interface CodexHistoryFeedOptions {
  codexHome: string
  /** 吃进一条上报 —— 生产传 `service.applyEvent`(外加推快照)。 */
  applyEvent: (event: WorkbenchEvent) => void
  /** 这一遍读通了(含「一条都没有」)。 */
  onReadable?: () => void
  /** cwd → 项目名(与 Codex / Claude / Kimi 同一条归属解析);拿不到就归「未归类」。 */
  resolveProject?: (cwd: string) => Promise<string | undefined>
  /** 这条线程老 rollout 那一路最近报过 → 让给它。 */
  claimedByRollout?: (sessionId: string) => boolean
  /** 当前 Unix 毫秒(测试可控)。 */
  nowMs?: () => number
  /** 请求驱动那一路的限频,默认 5 秒(强制读不受限)。 */
  minIntervalMs?: number
  /** 文件事件去抖,默认 800 毫秒。 */
  debounceMs?: number
  /** 盯 `~/.codex` 目录(非递归);缺省用 fs.watch,目录不在就不盯。 */
  watch?: (dir: string, listener: (eventType: string, filename: string | null) => void) => { close: () => void, unref?: () => void }
  /** 读库(测试可换)。 */
  read?: (input: { codexHome: string, nowMs: number }) => CodexHistoryRead
}

export interface CodexHistoryFeed {
  /** 读一遍并上报。`force` 不受限频;正在读时等那一遍读完(不叠着读)。 */
  refresh: (force?: boolean) => Promise<void>
  stop: () => void
}

/** 哪些文件变了值得重读:分页历史库与对话总表(含 WAL)。日志库之类一律不理。 */
const WATCHED_FILE = /^(thread_history|state)_\d+\.sqlite(-wal)?$/

export function startCodexHistoryFeed(options: CodexHistoryFeedOptions): CodexHistoryFeed {
  const nowMs = options.nowMs ?? (() => Date.now())
  const minIntervalMs = options.minIntervalMs ?? 5_000
  const debounceMs = options.debounceMs ?? 800
  const read = options.read ?? readCodexHistory
  /** 每条线程上次报过的指纹与状态。 */
  const lastApplied = new Map<string, { fingerprint: string, type: string }>()
  let lastReadAt = Number.NEGATIVE_INFINITY
  let inflight: Promise<void> | undefined
  let debounce: ReturnType<typeof setTimeout> | undefined
  let stopped = false

  async function readOnce(): Promise<void> {
    const result = read({ codexHome: options.codexHome, nowMs: nowMs() })
    if (!result.ok || stopped) return
    const present = new Set<string>()
    for (const thread of result.threads) {
      present.add(thread.id)
      if (options.claimedByRollout?.(thread.id) === true) continue
      const fingerprint = [thread.type, thread.reason ?? '', thread.ts, thread.title ?? '', thread.cwd ?? ''].join('|')
      if (lastApplied.get(thread.id)?.fingerprint === fingerprint) continue
      let project: string | undefined
      if (thread.cwd !== undefined && options.resolveProject !== undefined) {
        try { project = await options.resolveProject(thread.cwd) }
        catch { project = undefined }
      }
      if (stopped) return
      lastApplied.set(thread.id, { fingerprint, type: thread.type })
      options.applyEvent({
        agent: 'codex',
        session_id: thread.id,
        project: project ?? UNKNOWN_PROJECT,
        ...(thread.cwd === undefined ? {} : { cwd: thread.cwd }),
        type: thread.type,
        ...(thread.reason === undefined ? {} : { reason: thread.reason }),
        ...(thread.title === undefined ? {} : { title: thread.title }),
        ts: thread.ts,
      })
    }
    // 报过在跑、这一遍不在了(新鲜度过了窗口)→ 收个尾,别一直挂着「在跑」。
    for (const [id, applied] of lastApplied) {
      if (present.has(id)) continue
      lastApplied.delete(id)
      if (applied.type !== 'running' || options.claimedByRollout?.(id) === true) continue
      options.applyEvent({ agent: 'codex', session_id: id, project: UNKNOWN_PROJECT, type: 'offline', ts: Math.floor(nowMs() / 1000) })
    }
    // 读通了报一声放在最后:上面某条会话收尾的 offline 会把整家记成不在线,源本身还读得到,这里立回来。
    try { options.onReadable?.() }
    catch { /* 报不上不连累上报 */ }
  }

  function refresh(force = false): Promise<void> {
    if (stopped) return Promise.resolve()
    if (inflight !== undefined) return inflight
    if (!force && nowMs() - lastReadAt < minIntervalMs) return Promise.resolve()
    lastReadAt = nowMs()
    const running = readOnce().catch(() => { /* 这一遍没读成,下一遍再来 */ }).finally(() => {
      if (inflight === running) inflight = undefined
    })
    inflight = running
    return running
  }

  let watcher: { close: () => void, unref?: () => void } | undefined
  try {
    const watch = options.watch ?? ((dir, listener) => fsWatch(dir, { persistent: false }, listener))
    watcher = watch(options.codexHome, (_eventType, filename) => {
      if (stopped) return
      if (filename !== null && !WATCHED_FILE.test(filename)) return
      if (debounce !== undefined) return
      debounce = setTimeout(() => {
        debounce = undefined
        void refresh(true)
      }, debounceMs)
      debounce.unref?.()
    })
    watcher.unref?.()
  }
  catch { watcher = undefined /* 目录不在:只剩请求驱动那一路 */ }

  void refresh(true)

  return {
    refresh,
    stop() {
      stopped = true
      watcher?.close()
      if (debounce !== undefined) clearTimeout(debounce)
    },
  }
}
