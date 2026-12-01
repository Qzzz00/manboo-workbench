// @vitest-environment node
/**
 * 2026-12-01 真机修补:ChatGPT 内嵌 Codex 空闲时也在持续写日志,「干活」判定要把保活/传输行排除。
 *
 * 真机证据(~/.codex/logs_2.sqlite,2026-12-01 08:41–08:47):
 * - 空闲段(没有回合,thread_turns 全部 completed)持续出现 `codex_app_server::outgoing_message`、
 *   `codex_app_server::message_processor`、`codex_core::session::handlers`、`codex_core::session::mcp_refresh`、
 *   `codex_core::responses_retry` 这类传输 / 保活 / 重试行 —— 第五回合把它们全算「干活」,于是 logs 一路
 *   永远 working: true,`codex-app-server` 那条会话整晚挂着「在跑」(维护者 08:44:「GPT 实际没在干活,但读进程显示仍在工作」)。
 * - 真实回合(08:45:55–08:46:25)独有的信号:`codex_core::tools::parallel`、`codex_core::stream_events_utils`、
 *   `codex_core::session::turn`、`codex_core::history_item_count`、`codex_core::shell_snapshot`、`codex_core::tasks`、
 *   `codex_app_server::request_processors::thread_processor` —— 一分钟几十上百条。
 * - 空闲段偶尔也有 1–2 条「强信号」残留(回合收尾那一瞬的 `stream_events_utils` / `session::turn`),
 *   所以窗口内要强信号达到 {@link CODEX_LOGS_WORK_MIN_ROWS} 条才算在干活,单条残留不掀浪。
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { WorkbenchEvent } from '../src/protocol.ts'
import {
  CODEX_APP_SERVER_SESSION, CODEX_LOGS_WORK_MIN_ROWS, CODEX_LOGS_WINDOW_MS, isCodexWorkTarget, readCodexLogs,
} from '../src/server/codexLogsDb.ts'
import { startCodexHistoryFeed } from '../src/server/codexHistoryFeed.ts'

const homes: string[] = []
afterEach(() => {
  vi.restoreAllMocks()
  for (const h of homes.splice(0)) rmSync(h, { recursive: true, force: true })
})

const NOW = Math.floor(new Date(2026, 11, 1, 8, 50).getTime() / 1000) * 1000
const MIN = 60_000
const SECRET = '日志正文不许读-这一句只在 feedback_log_body 里'

function home(): string {
  const dir = mkdtempSync(join(tmpdir(), 'codex-logs-noise-'))
  homes.push(dir)
  return dir
}

function logsDb(dir: string, rows: { atMs: number, target: string, level?: string }[]): void {
  const db = new DatabaseSync(join(dir, 'logs_2.sqlite'))
  db.exec('CREATE TABLE logs (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, ts_nanos INTEGER NOT NULL, level TEXT, target TEXT, feedback_log_body TEXT)')
  const ins = db.prepare('INSERT INTO logs (ts, ts_nanos, level, target, feedback_log_body) VALUES (?, ?, ?, ?, ?)')
  for (const row of rows) ins.run(Math.floor(row.atMs / 1000), (row.atMs % 1000) * 1_000_000, row.level ?? 'INFO', row.target, SECRET)
  db.close()
}

/** 真实回合独有的强信号(与真机回合段一致,一分钟几十上百条)。 */
const TURN = [
  { atMs: NOW - 3 * MIN, target: 'codex_core::session::turn', level: 'TRACE' },
  { atMs: NOW - 2 * MIN, target: 'codex_core::stream_events_utils', level: 'DEBUG' },
  { atMs: NOW - 2 * MIN + 1_000, target: 'codex_core::tools::parallel' },
  { atMs: NOW - 1 * MIN, target: 'codex_core::history_item_count', level: 'DEBUG' },
  { atMs: NOW - 1 * MIN + 500, target: 'codex_app_server::request_processors::thread_processor', level: 'DEBUG' },
]
/** 空闲时持续在写的保活 / 传输行(真机 idle 段实测)。 */
const IDLE = [
  { atMs: NOW - 4 * MIN, target: 'codex_app_server::outgoing_message', level: 'TRACE' },
  { atMs: NOW - 4 * MIN + 5_000, target: 'codex_app_server::outgoing_message' },
  { atMs: NOW - 3 * MIN, target: 'codex_app_server::message_processor', level: 'TRACE' },
  { atMs: NOW - 3 * MIN + 8_000, target: 'codex_app_server::message_processor' },
  { atMs: NOW - 2 * MIN, target: 'codex_core::session::handlers' },
  { atMs: NOW - 2 * MIN + 3_000, target: 'codex_core::session::handlers', level: 'DEBUG' },
  { atMs: NOW - 2 * MIN + 9_000, target: 'codex_core::session::mcp_refresh' },
  { atMs: NOW - 1 * MIN, target: 'codex_core::responses_retry', level: 'WARN' },
  { atMs: NOW - 1 * MIN + 2_000, target: 'codex_app_server::thread_state', level: 'DEBUG' },
  { atMs: NOW - 30_000, target: 'codex_app_server::request_processors::thread_lifecycle' },
  { atMs: NOW - 20_000, target: 'codex_core::session::world_state', level: 'TRACE' },
  { atMs: NOW - 10_000, target: 'codex_core::exec_policy', level: 'TRACE' },
  { atMs: NOW - 5_000, target: 'codex_core::session::startup_prewarm' },
]

describe('干活判定收紧:只有真实回合的信号算干活(2026-12-01 真机)', () => {
  it('★ 回合独有信号算干活:tools / stream_events / turn / history_item_count / shell_snapshot / tasks / thread_processor', () => {
    expect(isCodexWorkTarget('codex_core::tools::parallel')).toBe(true)
    expect(isCodexWorkTarget('codex_core::tools::exec')).toBe(true)
    expect(isCodexWorkTarget('codex_core::stream_events_utils')).toBe(true)
    expect(isCodexWorkTarget('codex_core::session::turn')).toBe(true)
    expect(isCodexWorkTarget('codex_core::history_item_count')).toBe(true)
    expect(isCodexWorkTarget('codex_core::shell_snapshot')).toBe(true)
    expect(isCodexWorkTarget('codex_core::tasks')).toBe(true)
    expect(isCodexWorkTarget('codex_app_server::request_processors::thread_processor')).toBe(true)
  })

  it('★ 空闲时的传输 / 保活行一律不算:outgoing_message / message_processor / handlers / mcp_refresh / responses_retry 等', () => {
    expect(isCodexWorkTarget('codex_app_server::outgoing_message')).toBe(false)
    expect(isCodexWorkTarget('codex_app_server::message_processor')).toBe(false)
    expect(isCodexWorkTarget('codex_core::session::handlers')).toBe(false)
    expect(isCodexWorkTarget('codex_core::session::mcp_refresh')).toBe(false)
    expect(isCodexWorkTarget('codex_core::session::world_state')).toBe(false)
    expect(isCodexWorkTarget('codex_core::session::session')).toBe(false)
    expect(isCodexWorkTarget('codex_core::responses_retry')).toBe(false)
    expect(isCodexWorkTarget('codex_core::exec_policy')).toBe(false)
    expect(isCodexWorkTarget('codex_core::client')).toBe(false)
    expect(isCodexWorkTarget('codex_core::session::startup_prewarm')).toBe(false)
    expect(isCodexWorkTarget('codex_app_server::thread_state')).toBe(false)
    expect(isCodexWorkTarget('codex_app_server::request_processors::thread_lifecycle')).toBe(false)
    expect(isCodexWorkTarget('codex_core::session::turning_off')).toBe(false) // 前缀撞了不算
  })

  it('★ 满屏保活行 → 不下判断(working: false):维护者那台整晚挂「在跑」的就是这个', () => {
    const dir = home()
    logsDb(dir, IDLE)
    expect(readCodexLogs({ codexHome: dir, nowMs: NOW })).toMatchObject({ ok: true, working: false })
  })

  it('★ 强信号低于门槛(空闲段残留一两条)不掀浪;达到门槛才算在干活', () => {
    const dir = home()
    logsDb(dir, [
      { atMs: NOW - 2 * MIN, target: 'codex_core::stream_events_utils', level: 'DEBUG' },
      { atMs: NOW - 1 * MIN, target: 'codex_core::session::turn', level: 'TRACE' },
      ...IDLE,
    ])
    expect(readCodexLogs({ codexHome: dir, nowMs: NOW })).toMatchObject({ ok: true, working: false })
    const dir2 = home()
    logsDb(dir2, TURN.slice(0, CODEX_LOGS_WORK_MIN_ROWS))
    expect(readCodexLogs({ codexHome: dir2, nowMs: NOW })).toMatchObject({ ok: true, working: true })
  })

  it('★ 真回合:强信号够数 → 在干活,从这一段最早的强信号算起;保活行混在中间不算早', () => {
    const dir = home()
    logsDb(dir, [...IDLE, ...TURN])
    const read = readCodexLogs({ codexHome: dir, nowMs: NOW })
    expect(read).toMatchObject({ ok: true, working: true, since: Math.floor((NOW - 3 * MIN) / 1000) })
    expect(JSON.stringify(read)).not.toContain(SECRET)
  })
})

describe('接回整家:空闲保活不再把「在跑」挂住', () => {
  const noWatch = () => ({ close() {} })

  it('★ 报过在跑、之后只剩保活行 → 收成做完(维护者 08:44 那条卡住的会话)', async () => {
    const dir = home()
    logsDb(dir, TURN)
    let clock = NOW
    const events: WorkbenchEvent[] = []
    const feed = startCodexHistoryFeed({ codexHome: dir, applyEvent: e => events.push(e), nowMs: () => clock, watch: noWatch })
    await feed.refresh(true)
    expect(events.find(e => e.session_id === CODEX_APP_SERVER_SESSION)).toMatchObject({ type: 'running' })
    // 回合收场:强信号不再续,保活行照写(真机实测空闲段每分钟都在写)。
    const db = new DatabaseSync(join(dir, 'logs_2.sqlite'))
    const ins = db.prepare('INSERT INTO logs (ts, ts_nanos, level, target, feedback_log_body) VALUES (?, ?, ?, ?, ?)')
    for (const row of IDLE) ins.run(Math.floor((clock + row.atMs - NOW) / 1000), 0, row.level ?? 'INFO', row.target, SECRET)
    db.close()
    clock = NOW + CODEX_LOGS_WINDOW_MS + MIN
    await feed.refresh(true)
    expect(events.at(-1)).toMatchObject({ session_id: CODEX_APP_SERVER_SESSION, type: 'done' })
    feed.stop()
  })
})
