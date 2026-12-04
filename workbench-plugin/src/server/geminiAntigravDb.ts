/**
 * Gemini 反重力(Antigravity)的数据源:`~/.gemini/antigravity/conversation_summaries.db`(2026-12-04)。
 *
 * 真机查明:反重力把每个会话写成 `conversations/<id>.db`(正文),另有一份**对话总表**
 * `conversation_summaries.db` —— 每个会话一行:`status`(CASCADE_RUN_STATUS_RUNNING / IDLE)、
 * `title`、`last_modified_time`、`workspace_uris`、`not_fully_idle`、`killed`。
 *
 * **只读、只取状态 / 时间 / 标题级元数据**(AGENTS.md):`conversations/` 里的正文库一个字不碰;
 * 总表的 `preview` / `raw_summary` 这类正文列不读。字段有什么读什么:列按 `PRAGMA table_info` 现查,缺了就缺席,不编。
 *
 * 推法(与 codexHistoryDb 同一条纪律):
 * - `RUNNING` → 在跑,但要**真新鲜**:`last_modified_time` 在 {@link GEMINI_ANTIGRAV_ACTIVE_MS} 之内;
 *   挂着 RUNNING 却太久没动(App 崩了 / 被搁置)不报 —— 不装作在跑;
 * - `IDLE` → 做完(他那边停住了);`killed` → 中断。收场太久以前的不报(启动不回放历史);
 * - 子对话(有 parent_conversation_id)不报,同 Codex 那一路。
 * 库不在 / 坏了 / 表的样子不对 → `ok: false` 并说是哪一种,调用方据此如实「读不到」,不当成「一条都没有」。
 */
import { join } from 'node:path'
import { openReadOnly, columnsOf } from './codexHistoryDb.ts'

/** 在跑的会话多久没动静就不算在跑了;收场的多久以内还报(与 codexHistoryDb 同刻度)。 */
export const GEMINI_ANTIGRAV_ACTIVE_MS = 2 * 60 * 60_000

export const GEMINI_ANTIGRAV_DB = 'conversation_summaries.db'

export interface GeminiConversation {
  id: string
  type: 'running' | 'done' | 'error'
  reason?: 'interrupted'
  /** Unix 秒:在跑 = 会话开始干活那一带(拿得到 last_user_input 用它,拿不到用最后更新);收场 = 最后更新。 */
  ts: number
  title?: string
  cwd?: string
}

export type GeminiAntigravRead =
  | { ok: true, db: string, conversations: GeminiConversation[] }
  | { ok: false, reason: 'missing' | 'unreadable' | 'schema' }

/** 反重力状态时间的写法:`2026-12-04 07:48:53.13236+00:00`(空格分隔,UTC)—— Date.parse 认不下这个空格,先换成 T。 */
export function antigravTimeMs(value: unknown): number | undefined {
  if (typeof value !== 'string' || value.trim() === '') return undefined
  const parsed = Date.parse(value.trim().replace(' ', 'T'))
  return Number.isFinite(parsed) ? parsed : undefined
}

/** 会话状态的写法(前缀 CASCADE_RUN_STATUS_ 可缺、大小写不挑)→ 三态;认不出 undefined(不猜)。 */
export function phaseOfCascadeStatus(status: unknown, killed: unknown): { type: 'running' } | { type: 'done' } | { type: 'error', reason?: 'interrupted' } | undefined {
  if (Number(killed ?? 0) === 1) return { type: 'error', reason: 'interrupted' }
  const s = String(status ?? '').toUpperCase().replace(/^CASCADE_RUN_STATUS_/, '')
  if (s === 'RUNNING' || s === 'ACTIVE' || s === 'IN_PROGRESS') return { type: 'running' }
  if (s === 'IDLE' || s === 'DONE' || s === 'COMPLETED') return { type: 'done' }
  if (s === 'FAILED' || s === 'ERROR') return { type: 'error' }
  return undefined
}

/** workspace_uris 的第一个 uri → 本地路径(拿不到 undefined)。`file:///Users/…` 原样剥。 */
export function cwdOfWorkspaceUris(value: unknown): string | undefined {
  const text = String(value ?? '').trim()
  if (text === '') return undefined
  // 可能是单个 uri,也可能是逗号 / 空白分隔的几个。
  const first = text.split(/[\s,]+/u).find(one => one.startsWith('file://'))
  if (first === undefined) return undefined
  try { return decodeURIComponent(first.slice('file://'.length)) }
  catch { return first.slice('file://'.length) }
}

/** 读一遍:每个会话 → 三态(只报新鲜的),按 id 排。 */
export function readGeminiAntigrav(input: { geminiHome: string, nowMs: number, activeMs?: number }): GeminiAntigravRead {
  const path = join(input.geminiHome, 'antigravity', GEMINI_ANTIGRAV_DB)
  const activeMs = input.activeMs ?? GEMINI_ANTIGRAV_ACTIVE_MS
  let db: ReturnType<typeof openReadOnly>
  try { db = openReadOnly(path) }
  catch { return { ok: false, reason: 'missing' } }
  try {
    let cols: Set<string>
    try { cols = columnsOf(db, 'conversation_summaries') }
    catch { return { ok: false, reason: 'unreadable' } }
    if (!cols.has('conversation_id') || !cols.has('status')) return { ok: false, reason: 'schema' }
    const pick = (name: string): string => (cols.has(name) ? name : 'NULL')
    const rows = db.prepare(
      `SELECT conversation_id AS id, ${pick('title')} AS title, status AS status, ${pick('killed')} AS killed,
        ${pick('last_modified_time')} AS modified, ${pick('last_user_input_time')} AS user_input,
        ${pick('workspace_uris')} AS workspaces, ${pick('parent_conversation_id')} AS parent
       FROM conversation_summaries`,
    ).all() as Array<Record<string, unknown>>
    const conversations: GeminiConversation[] = []
    for (const row of rows) {
      const parent = typeof row.parent === 'string' && row.parent.trim() !== ''
      if (parent) continue // 子对话不算他的(同 Codex)
      const phase = phaseOfCascadeStatus(row.status, row.killed)
      if (phase === undefined) continue
      const modifiedMs = antigravTimeMs(row.modified)
      if (modifiedMs === undefined) continue
      if (input.nowMs - modifiedMs > activeMs) continue // 收场太久、挂着 RUNNING 太久没动都不报
      const userMs = antigravTimeMs(row.user_input)
      const title = typeof row.title === 'string' && row.title.trim() !== '' ? row.title.trim() : undefined
      const cwd = cwdOfWorkspaceUris(row.workspaces)
      conversations.push({
        id: String(row.id),
        type: phase.type,
        ...(phase.type === 'error' && phase.reason !== undefined ? { reason: phase.reason } : {}),
        ts: Math.floor((phase.type === 'running' ? (userMs ?? modifiedMs) : modifiedMs) / 1000),
        ...(title === undefined ? {} : { title }),
        ...(cwd === undefined ? {} : { cwd }),
      })
    }
    conversations.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    return { ok: true, db: path, conversations }
  }
  catch { return { ok: false, reason: 'unreadable' } }
  finally {
    try { db.close() }
    catch { /* 关不上不改结果 */ }
  }
}
