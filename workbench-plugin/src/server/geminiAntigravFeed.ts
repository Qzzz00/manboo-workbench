/**
 * Gemini 反重力(Antigravity)数据源接进会话表(2026-12-04;读法见 geminiAntigravDb.ts)。
 *
 * 与 codexHistoryFeed 同一套纪律:
 * - **什么时候读**:起服务读一遍;`~/.gemini/antigravity/conversation_summaries.db`(及 `-wal`)有写入事件时
 *   去抖读一遍(FSEvents 订阅,空闲零开销);`GET /state` 的组装路径顺手要一次(请求驱动 + 限频)。不是常驻轮询。
 * - **读通了就报一声**(`onReadable`):工作台据此认「Gemini 接上了」——这会儿没活也是读得到的真状态(空闲),
 *   不该因为没有会话就写「读不到」。读不通(库不在 / 坏了 / 表的样子不对)不报,「现在」一行照旧如实「读不到」。
 * - 状态 / 标题 / 时刻没变不重复报;报过在跑、后来新鲜度过了窗口(挂着 RUNNING 没收尾)→ 补一条 offline 收尾,
 *   不让它一直「在跑」。
 */
import { watch as fsWatch } from 'node:fs'
import { dirname } from 'node:path'
import type { WorkbenchEvent } from '../protocol.ts'
import { GEMINI_ANTIGRAV_DB, readGeminiAntigrav, type GeminiAntigravRead } from './geminiAntigravDb.ts'
import { UNKNOWN_PROJECT } from './sessions.ts'

export interface GeminiAntigravFeedOptions {
  /** Gemini 的家目录(默认 `~/.gemini`;测试换 sandbox)。 */
  geminiHome: string
  /** 吃进一条上报 —— 生产传 `service.applyEvent`(外加推快照)。 */
  applyEvent: (event: WorkbenchEvent) => void
  /** 这一遍读通了(含「一条都没有」)。 */
  onReadable?: () => void
  /** cwd → 项目名(与 Codex / Claude / Kimi 同一条归属解析);拿不到就归「未归类」。 */
  resolveProject?: (cwd: string) => Promise<string | undefined>
  /** 当前 Unix 毫秒(测试可控)。 */
  nowMs?: () => number
  /** 请求驱动那一路的限频,默认 5 秒(强制读不受限)。 */
  minIntervalMs?: number
  /** 文件事件去抖,默认 800 毫秒。 */
  debounceMs?: number
  /** 盯 `~/.gemini/antigravity` 目录(非递归);缺省用 fs.watch,目录不在就不盯。 */
  watch?: (dir: string, listener: (eventType: string, filename: string | null) => void) => { close: () => void, unref?: () => void }
  /** 读库(测试可换)。 */
  read?: (input: { geminiHome: string, nowMs: number }) => GeminiAntigravRead
}

export interface GeminiAntigravFeed {
  /** 读一遍并上报。`force` 不受限频;正在读时等那一遍读完(不叠着读)。 */
  refresh: (force?: boolean) => Promise<void>
  stop: () => void
}

/** 哪些文件变了值得马上重读:对话总表(含 WAL)。 */
const WATCHED_FILE = new RegExp(`^${GEMINI_ANTIGRAV_DB}(-wal)?$`.replace(/\./, '\\.'))

export function startGeminiAntigravFeed(options: GeminiAntigravFeedOptions): GeminiAntigravFeed {
  const nowMs = options.nowMs ?? (() => Date.now())
  const minIntervalMs = options.minIntervalMs ?? 5_000
  const debounceMs = options.debounceMs ?? 800
  const read = options.read ?? readGeminiAntigrav
  /** 每个会话上次报过的指纹与状态。 */
  const lastApplied = new Map<string, { fingerprint: string, type: string }>()
  let lastReadAt = Number.NEGATIVE_INFINITY
  let inflight: Promise<void> | undefined
  let debounce: ReturnType<typeof setTimeout> | undefined
  let stopped = false

  async function applyConversations(conversations: Extract<GeminiAntigravRead, { ok: true }>['conversations']): Promise<void> {
    const present = new Set<string>()
    for (const one of conversations) {
      present.add(one.id)
      const fingerprint = [one.type, one.reason ?? '', one.ts, one.title ?? '', one.cwd ?? ''].join('|')
      if (lastApplied.get(one.id)?.fingerprint === fingerprint) continue
      let project: string | undefined
      if (one.cwd !== undefined && options.resolveProject !== undefined) {
        try { project = await options.resolveProject(one.cwd) }
        catch { project = undefined }
      }
      if (stopped) return
      lastApplied.set(one.id, { fingerprint, type: one.type })
      options.applyEvent({
        agent: 'gemini',
        session_id: one.id,
        project: project ?? UNKNOWN_PROJECT,
        ...(one.cwd === undefined ? {} : { cwd: one.cwd }),
        type: one.type,
        ...(one.reason === undefined ? {} : { reason: one.reason }),
        ...(one.title === undefined ? {} : { title: one.title }),
        ts: one.ts,
      })
    }
    // 报过在跑、这一遍不在了(新鲜度过了窗口)→ 收个尾,别一直挂着「在跑」。
    for (const [id, applied] of lastApplied) {
      if (present.has(id)) continue
      lastApplied.delete(id)
      if (applied.type !== 'running') continue
      options.applyEvent({ agent: 'gemini', session_id: id, project: UNKNOWN_PROJECT, type: 'offline', ts: Math.floor(nowMs() / 1000) })
    }
  }

  async function readOnce(): Promise<void> {
    const result = read({ geminiHome: options.geminiHome, nowMs: nowMs() })
    if (stopped) return
    if (!result.ok) return
    await applyConversations(result.conversations)
    if (stopped) return
    // 读通了报一声放在最后:会话收尾的 offline 会把整家记成不在线,源本身还读得到,这里立回来。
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
    watcher = watch(dirname(joinChecked(options.geminiHome)), (_eventType, filename) => {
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

/** 总表所在的目录(`<geminiHome>/antigravity`)。 */
function joinChecked(geminiHome: string): string {
  return `${geminiHome}/antigravity/${GEMINI_ANTIGRAV_DB}`
}
