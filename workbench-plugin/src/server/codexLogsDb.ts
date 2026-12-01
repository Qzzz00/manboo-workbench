/**
 * Codex 的第三个信号源:`~/.codex/logs_<N>.sqlite`(2026-11-30 第五回合补充②;规格《Codex 内嵌版检测修补》)。
 *
 * 维护者用的是 **ChatGPT.app 内嵌的 Codex**(`codex app-server`):它不写 `~/.codex/sessions` 的 rollout,也不写
 * `thread_history_<N>.sqlite`(那两样是 codex CLI 的痕迹),于是「近期没有回合」→ 一直误判空闲。它的活动落在 logs 表里
 * (`ts` Unix 秒、`ts_nanos` 小数部分;实测近 30 分钟 819 行,含 `codex_app_server::message_processor`、
 * `codex_core::stream_events_utils` 这类干活信号)。
 *
 * - **只读 `ts` / `level` / `target` 三列**,`feedback_log_body` 一个字不碰,也不 `SELECT *`;只读打开(同 codexHistoryDb)。
 * - 从表尾往前取最近几千行(按 rowid,不扫全表),近 5 分钟里**真实回合才有的信号**(回合流转 / 工具 / 流式输出,
 *   见 WORK_TARGET)达到 {@link CODEX_LOGS_WORK_MIN_ROWS} 条 → 在干活,`since` = 这一段最早那一行;
 *   只有传输 / 保活 / 重试与配置加载、feedback 标签之类的背景噪音(哪怕挂在 codex_core 下),或干脆没有新行
 *   → `working: false`,这一路不下判断。
 * - 库不在 / 打不开 / 没有 logs 表 → 缺席(`ok: false`),不抛,不影响另两路。
 * - 显示名不从日志里拼:拿得到标题才给 —— state 总表(`state_<N>.sqlite` 的 `threads`)里 5 分钟内动过的那条线程,
 *   只取标题与 cwd(第五回合同一档「标题级元数据」),首句不读;拿不到就由调用方写「在干活」。
 */
import type { DatabaseSync } from 'node:sqlite'
import { columnsOf, newestDb, openReadOnly } from './codexHistoryDb.ts'

/** 多近算「在干活」(规格建议 5 分钟)。 */
export const CODEX_LOGS_WINDOW_MS = 5 * 60_000
/** 从表尾往前最多看几行(日志一分钟几十行,5 分钟远用不了这么多)。 */
export const CODEX_LOGS_TAIL_ROWS = 4000
/** logs 这一路报的那条会话(内嵌版没有线程号可用,整家一条)。 */
export const CODEX_APP_SERVER_SESSION = 'codex-app-server'
/** 拿不到标题时「现在」一行写的那句(固定词表,不从日志拼)。 */
export const CODEX_LOGS_WORKING_TEXT = '在干活'

const LOGS_DB = /^logs_(\d+)\.sqlite$/
const STATE_DB = /^state_(\d+)\.sqlite$/
/**
 * 干活信号只认**真实回合才有**的那几类(2026-12-01 真机修补):
 * ChatGPT 内嵌 Codex 空闲时也在持续写传输 / 保活 / 重试行(`outgoing_message`、`message_processor`、
 * `session::handlers`、`mcp_refresh`、`responses_retry` 等),第五回合把 `codex_app_server` / `codex_core`
 * 开头的行全算干活,于是 logs 一路永远 working,「在跑」整晚挂住。真实回合独有的信号是回合流转、工具执行、
 * 流式输出那几类(一分钟几十上百条);空闲段偶尔残留一两条,由 {@link CODEX_LOGS_WORK_MIN_ROWS} 的门槛兜住。
 */
const WORK_TARGET = /^(?:codex_core::(?:tools::|stream_events_utils$|session::turn$|history_item_count$|shell_snapshot$|tasks$)|codex_app_server::request_processors::thread_processor$)/
/** 窗口内强信号至少几条才算在干活(空闲段残留的一两条不掀浪)。 */
export const CODEX_LOGS_WORK_MIN_ROWS = 3
/** 背景噪音:配置加载、feedback 标签之类(哪怕挂在 codex_core 下也不算干活)。 */
const NOISE_TARGET = /config|feedback/i

export type CodexLogsRead =
  | { ok: true, working: boolean, since?: number, title?: string, cwd?: string }
  | { ok: false, reason: 'missing' | 'unreadable' | 'schema' }

/** 这一行的 target 算不算干活。 */
export function isCodexWorkTarget(target: string): boolean {
  return WORK_TARGET.test(target) && !NOISE_TARGET.test(target)
}

/** state 总表里最近动过的那条线程(只取标题与 cwd;`sinceSec` 之前动的不要)。读不到就缺席。 */
function freshThread(codexHome: string, sinceSec: number): { title?: string, cwd?: string } {
  const path = newestDb(codexHome, STATE_DB)
  if (path === undefined) return {}
  let db: DatabaseSync | undefined
  try {
    db = openReadOnly(path)
    const cols = columnsOf(db, 'threads')
    if (!cols.has('title') || !cols.has('updated_at')) return {}
    const pick = ['title', 'updated_at', ...(cols.has('cwd') ? ['cwd'] : [])].join(', ')
    const where = cols.has('archived') ? 'WHERE archived = 0' : ''
    const row = db.prepare(`SELECT ${pick} FROM threads ${where} ORDER BY updated_at DESC LIMIT 1`).get() as Record<string, unknown> | undefined
    if (row === undefined) return {}
    const updated = Number(row.updated_at)
    const updatedSec = updated > 1e12 ? Math.floor(updated / 1000) : updated
    if (!Number.isFinite(updatedSec) || updatedSec < sinceSec) return {}
    const title = typeof row.title === 'string' && row.title.trim() !== '' ? row.title.trim() : undefined
    const cwd = typeof row.cwd === 'string' && row.cwd !== '' ? row.cwd : undefined
    return { ...(title === undefined ? {} : { title }), ...(cwd === undefined ? {} : { cwd }) }
  }
  catch {
    return {}
  }
  finally {
    try { db?.close() }
    catch { /* 关不上不要紧 */ }
  }
}

export function readCodexLogs(input: { codexHome: string, nowMs: number, windowMs?: number }): CodexLogsRead {
  const path = newestDb(input.codexHome, LOGS_DB)
  if (path === undefined) return { ok: false, reason: 'missing' }
  const sinceSec = Math.floor((input.nowMs - (input.windowMs ?? CODEX_LOGS_WINDOW_MS)) / 1000)
  let db: DatabaseSync | undefined
  try {
    db = openReadOnly(path)
    const cols = columnsOf(db, 'logs')
    if (!cols.has('ts') || !cols.has('target')) return { ok: false, reason: 'schema' }
    const rows = db.prepare(`SELECT ts, ${cols.has('level') ? 'level, ' : ''}target FROM logs ORDER BY rowid DESC LIMIT ${CODEX_LOGS_TAIL_ROWS}`).all() as Array<Record<string, unknown>>
    let count = 0
    let since: number | undefined
    for (const row of rows) {
      const ts = Number(row.ts)
      if (!Number.isFinite(ts) || ts < sinceSec) continue
      if (typeof row.target !== 'string' || !isCodexWorkTarget(row.target)) continue
      count += 1
      since = since === undefined ? ts : Math.min(since, ts)
    }
    // 强信号少于门槛:空闲段偶尔残留一两条回合收尾的行,不算在干活(2026-12-01 真机)。
    if (since === undefined || count < CODEX_LOGS_WORK_MIN_ROWS) return { ok: true, working: false }
    return { ok: true, working: true, since, ...freshThread(input.codexHome, sinceSec) }
  }
  catch {
    return { ok: false, reason: 'unreadable' }
  }
  finally {
    try { db?.close() }
    catch { /* 关不上不要紧 */ }
  }
}
