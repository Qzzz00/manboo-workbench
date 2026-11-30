/**
 * Codex 的新数据源:`~/.codex/thread_history_<N>.sqlite`(2026-11-30 第五回合 ①)。
 *
 * Kimi 真机查明:Codex 跑在 ChatGPT 桌面 App 内嵌的 Codex(app-server),已经不写老的
 * `sessions/rollout-*.jsonl`,改写这份分页历史库(回合 / 条目的投影)。公开资料里的样子:
 * `thread_turns` 每个回合一行 —— `thread_id`、`status`(`inProgress` / `completed` / `interrupted` / `failed`)、
 * `started_at`、`completed_at`、`rollout_ordinal`;条目正文在 `thread_items.item_json`。
 *
 * **只读、只取状态 / 时间 / 标题级元数据**(AGENTS.md):`thread_items` 一个字不读;标题、cwd、最后更新时刻从
 * 对话总表 `state_<N>.sqlite` 的 `threads` 读(`first_user_message`、`preview` 这类正文不碰)。字段有什么读什么:
 * 列按 `PRAGMA table_info` 现查,缺了就缺席,不编。
 *
 * 推法:每条线程取**最新那个回合**(有 `rollout_ordinal` 按它,没有按插入顺序):
 * - `inProgress` → 在跑,但要**真新鲜**:回合开始或总表更新在 {@link CODEX_HISTORY_ACTIVE_MS} 之内。
 *   库里有从没收尾的老 inProgress(App 崩了 / 重开那种,公开 issue 里一台机器几十条),那种不报 —— 不装作在跑;
 * - `completed` → 做完;`interrupted` → 中断(停下);`failed` → 出错;
 * - 收场太久以前的不报(同 rollout 那一路「启动不回放历史」);总表里归档了的不报;子对话(有父对话 / 审查子会话)不报。
 * 库不在 / 坏了 / 表的样子不对 → `ok: false` 并说是哪一种,调用方据此如实「读不到」,不当成「一条都没有」。
 */
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

/** 在跑的回合多久没动静就不算在跑了;收场的回合多久以内还报(同 codexSessionFeed 的 idleOfflineMs 默认值)。 */
export const CODEX_HISTORY_ACTIVE_MS = 2 * 60 * 60_000

const HISTORY_DB = /^thread_history_(\d+)\.sqlite$/
const STATE_DB = /^state_(\d+)\.sqlite$/
/** 总表一次 IN 查几条(SQLite 参数个数有上限)。 */
const META_CHUNK = 400

export interface CodexHistoryThread {
  id: string
  type: 'running' | 'done' | 'error'
  /** `interrupted` 那一种(他按了停)。 */
  reason?: 'interrupted'
  /** Unix 秒:在跑 = 这一回合开始的时刻;收场 = 收场那一刻(读不到就用开始)。 */
  ts: number
  title?: string
  cwd?: string
}

export type CodexHistoryRead =
  | { ok: true, db: string, threads: CodexHistoryThread[] }
  | { ok: false, reason: 'missing' | 'unreadable' | 'schema' }

/** 目录里编号最大的那一份库(`<名字>_<N>.sqlite`);codexLogsDb.ts 也用。 */
export function newestDb(dir: string, pattern: RegExp): string | undefined {
  let best: { n: number, name: string } | undefined
  let names: string[]
  try { names = readdirSync(dir) }
  catch { return undefined }
  for (const name of names) {
    const m = pattern.exec(name)
    if (m === null) continue
    const n = Number(m[1])
    if (best === undefined || n > best.n) best = { n, name }
  }
  return best === undefined ? undefined : join(dir, best.name)
}

/** 版本号最大的那份 `thread_history_<N>.sqlite`(Codex 换存储格式时会升这个号)。 */
export function newestThreadHistoryDb(codexHome: string): string | undefined {
  return newestDb(codexHome, HISTORY_DB)
}

/** 只读打开:`-wal` 在(App 在跑,新行在 WAL 里)就直开;不在用 immutable,不给 Codex 的目录添 `-shm`(同 codexThreadIndex)。 */
export function openReadOnly(path: string): DatabaseSync {
  if (existsSync(`${path}-wal`)) return new DatabaseSync(path, { readOnly: true })
  const uri = `file:${path.split('/').map(segment => encodeURIComponent(segment)).join('/')}?immutable=1`
  return new DatabaseSync(uri, { readOnly: true })
}

/** 一张表有哪些列(只看表结构,不读数据)。codexLogsDb.ts 也用。 */
export function columnsOf(db: DatabaseSync, table: string): Set<string> {
  const rows = db.prepare(`PRAGMA table_info(${table})`).all() as Array<Record<string, unknown>>
  return new Set(rows.map(row => String(row.name)))
}

/** 秒 / 毫秒 / ISO 文字都认,回 Unix 毫秒;认不出 undefined。 */
function toMs(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value > 100_000_000_000 ? value : value * 1000
  if (typeof value === 'bigint') return toMs(Number(value))
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value)
    if (Number.isFinite(n)) return toMs(n)
    const parsed = Date.parse(value)
    return Number.isFinite(parsed) ? parsed : undefined
  }
  return undefined
}

type Phase = { type: 'running' } | { type: 'done' } | { type: 'error', reason?: 'interrupted' }

/** 回合状态的写法(驼峰 / 下划线 / 大小写都认)→ 三态;认不出 undefined(不猜)。 */
export function phaseOfTurnStatus(status: unknown): Phase | undefined {
  const s = String(status ?? '').toLowerCase().replace(/[^a-z]/g, '')
  if (s === 'inprogress' || s === 'running' || s === 'active' || s === 'started') return { type: 'running' }
  if (s === 'completed' || s === 'complete' || s === 'succeeded' || s === 'success' || s === 'done') return { type: 'done' }
  if (s === 'interrupted' || s === 'aborted' || s === 'cancelled' || s === 'canceled') return { type: 'error', reason: 'interrupted' }
  if (s === 'failed' || s === 'failure' || s === 'error' || s === 'errored') return { type: 'error' }
  return undefined
}

interface ThreadMeta { title?: string, cwd?: string, updatedMs?: number, archived: boolean, child: boolean }

/** 总表里这几条线程的标题 / cwd / 最后更新 / 归档 / 是不是子对话。总表不在或读坏 → 空(标题等缺席,照报)。 */
function readThreadMeta(codexHome: string, ids: readonly string[]): Map<string, ThreadMeta> {
  const out = new Map<string, ThreadMeta>()
  const path = newestDb(codexHome, STATE_DB)
  if (path === undefined || ids.length === 0) return out
  let db: DatabaseSync | undefined
  try {
    db = openReadOnly(path)
    const cols = columnsOf(db, 'threads')
    if (!cols.has('id')) return out
    const pick = (name: string): string => (cols.has(name) ? name : 'NULL')
    const updated = cols.has('updated_at_ms')
      ? (cols.has('updated_at') ? 'COALESCE(updated_at_ms, updated_at * 1000)' : 'updated_at_ms')
      : cols.has('updated_at') ? 'updated_at' : 'NULL'
    const sql = (n: number): string => `SELECT id, ${pick('title')} AS title, ${pick('cwd')} AS cwd, ${updated} AS updated, ${pick('archived')} AS archived,
      ${pick('parent_thread_id')} AS parent, ${pick('thread_source')} AS thread_source, ${pick('source')} AS source
      FROM threads WHERE id IN (${Array.from({ length: n }, () => '?').join(', ')})`
    for (let i = 0; i < ids.length; i += META_CHUNK) {
      const chunk = ids.slice(i, i + META_CHUNK)
      for (const row of db.prepare(sql(chunk.length)).all(...chunk) as Array<Record<string, unknown>>) {
        const title = typeof row.title === 'string' && row.title.trim() !== '' ? row.title.trim() : undefined
        const cwd = typeof row.cwd === 'string' && row.cwd.trim() !== '' ? row.cwd : undefined
        const updatedMs = toMs(row.updated)
        const parent = typeof row.parent === 'string' && row.parent !== ''
        const childSource = row.thread_source === 'guardian_review' || row.thread_source === 'subagent'
          || (typeof row.source === 'string' && row.source.includes('"subagent"'))
        out.set(String(row.id), {
          ...(title === undefined ? {} : { title }),
          ...(cwd === undefined ? {} : { cwd }),
          ...(updatedMs === undefined ? {} : { updatedMs }),
          archived: Number(row.archived ?? 0) === 1,
          child: parent || childSource,
        })
      }
    }
    // 派生出来的子对话(总表另有一张父子边表)也不算他的。列名按「带 child 的那一列」认,认不出就不筛。
    try {
      const edgeCols = [...columnsOf(db, 'thread_spawn_edges')]
      const childCol = edgeCols.find(name => name === 'child_thread_id') ?? edgeCols.find(name => name.includes('child'))
      if (childCol !== undefined) {
        for (const row of db.prepare(`SELECT ${childCol} AS child FROM thread_spawn_edges`).all() as Array<Record<string, unknown>>) {
          const meta = out.get(String(row.child))
          if (meta !== undefined) meta.child = true
        }
      }
    }
    catch { /* 没有这张表 = 不筛 */ }
  }
  catch { /* 总表读不了:标题等缺席,状态照报 */ }
  finally {
    try { db?.close() }
    catch { /* 关不上不改结果 */ }
  }
  return out
}

/** 读一遍:每条线程的最新回合 → 三态(只报新鲜的),按 id 排。 */
export function readCodexHistory(input: { codexHome: string, nowMs: number, activeMs?: number }): CodexHistoryRead {
  const path = newestThreadHistoryDb(input.codexHome)
  if (path === undefined) return { ok: false, reason: 'missing' }
  const activeMs = input.activeMs ?? CODEX_HISTORY_ACTIVE_MS
  let db: DatabaseSync
  try { db = openReadOnly(path) }
  catch { return { ok: false, reason: 'unreadable' } }
  const latest = new Map<string, { status: unknown, startedMs?: number, completedMs?: number }>()
  try {
    let cols: Set<string>
    try { cols = columnsOf(db, 'thread_turns') }
    catch { return { ok: false, reason: 'unreadable' } }
    if (!cols.has('thread_id') || !cols.has('status')) return { ok: false, reason: 'schema' }
    const order = cols.has('rollout_ordinal') ? 'rollout_ordinal' : 'rowid'
    const started = cols.has('started_at') ? 't.started_at' : 'NULL'
    const completed = cols.has('completed_at') ? 't.completed_at' : 'NULL'
    const rows = db.prepare(
      `SELECT t.thread_id AS id, t.status AS status, ${started} AS started, ${completed} AS completed
       FROM thread_turns t
       JOIN (SELECT thread_id, MAX(${order}) AS m FROM thread_turns GROUP BY thread_id) last
         ON last.thread_id = t.thread_id AND t.${order} = last.m`,
    ).all() as Array<Record<string, unknown>>
    for (const row of rows) {
      const startedMs = toMs(row.started)
      const completedMs = toMs(row.completed)
      latest.set(String(row.id), {
        status: row.status,
        ...(startedMs === undefined ? {} : { startedMs }),
        ...(completedMs === undefined ? {} : { completedMs }),
      })
    }
  }
  catch { return { ok: false, reason: 'unreadable' } }
  finally {
    try { db.close() }
    catch { /* 关不上不改结果 */ }
  }

  // 先按回合自己的时刻挑出可能要报的(在跑的不论多久 —— 总表的更新时刻可能还新;收场的在窗口内),再去总表补元数据。
  const candidates: { id: string, phase: Phase, startedMs?: number, completedMs?: number }[] = []
  for (const [id, turn] of latest) {
    const phase = phaseOfTurnStatus(turn.status)
    if (phase === undefined) continue
    if (phase.type !== 'running') {
      const endMs = turn.completedMs ?? turn.startedMs
      if (endMs === undefined || input.nowMs - endMs > activeMs) continue
    }
    candidates.push({ id, phase, ...(turn.startedMs === undefined ? {} : { startedMs: turn.startedMs }), ...(turn.completedMs === undefined ? {} : { completedMs: turn.completedMs }) })
  }
  const meta = readThreadMeta(input.codexHome, candidates.map(one => one.id))

  const threads: CodexHistoryThread[] = []
  for (const one of candidates) {
    const info = meta.get(one.id)
    if (info?.archived === true || info?.child === true) continue
    let tsMs: number
    if (one.phase.type === 'running') {
      const lastMs = Math.max(one.startedMs ?? 0, info?.updatedMs ?? 0)
      if (lastMs === 0 || input.nowMs - lastMs > activeMs) continue
      tsMs = one.startedMs ?? lastMs
    }
    else {
      tsMs = (one.completedMs ?? one.startedMs) as number
    }
    threads.push({
      id: one.id,
      type: one.phase.type,
      ...(one.phase.type === 'error' && one.phase.reason !== undefined ? { reason: one.phase.reason } : {}),
      ts: Math.floor(tsMs / 1000),
      ...(info?.title === undefined ? {} : { title: info.title }),
      ...(info?.cwd === undefined ? {} : { cwd: info.cwd }),
    })
  }
  threads.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  return { ok: true, db: path, threads }
}
