// @vitest-environment node
/**
 * 第五回合补充②(2026-11-30):ChatGPT.app 内嵌的 Codex(`codex app-server`)显示空闲的修补。
 *
 * 内嵌版不写 `~/.codex/sessions/rollout-*.jsonl`,也不写 `thread_history_<N>.sqlite`(那两样是 codex CLI 的痕迹,停在 11-29),
 * 它的活动落在 `~/.codex/logs_<N>.sqlite` 的 logs 表(`ts` Unix 秒、`ts_nanos` 小数部分)。给 Codex 那一路加第三个信号源,三路取并集:
 *
 * - 近 5 分钟内真实回合才有的信号(回合流转 / 工具 / 流式输出)达到门槛 → 在干活;
 * - 只有背景噪音(传输 / 保活、配置加载、feedback 标签之类,哪怕挂在 codex_core 下)或干脆没有新行 → 这一路不下判断(在跑过的那条收成做完);
 * - 库不在 / 没有 logs 表 → 这一路缺席,不报错、不影响另两路;
 * - **只读 ts / level / target 三列**,`feedback_log_body` 一个字不碰;显示名不从日志里拼:拿得到标题(state 总表最近那条线程)
 *   才给标题,拿不到就写「在干活」。
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { WorkbenchEvent } from '../src/protocol.ts'
import {
  CODEX_APP_SERVER_SESSION, CODEX_LOGS_WINDOW_MS, CODEX_LOGS_WORKING_TEXT, isCodexWorkTarget, readCodexLogs,
} from '../src/server/codexLogsDb.ts'
import { startCodexHistoryFeed } from '../src/server/codexHistoryFeed.ts'

const homes: string[] = []
afterEach(() => {
  vi.restoreAllMocks()
  for (const h of homes.splice(0)) rmSync(h, { recursive: true, force: true })
})

const NOW = Math.floor(new Date(2026, 10, 30, 15, 50).getTime() / 1000) * 1000
const MIN = 60_000
const SECRET = '日志正文不许读-这一句只在 feedback_log_body 里'

function home(): string {
  const dir = mkdtempSync(join(tmpdir(), 'codex-logs-'))
  homes.push(dir)
  return dir
}

function logsDb(dir: string, rows: { atMs: number, target: string, level?: string }[], opts: { name?: string, table?: string } = {}): void {
  const db = new DatabaseSync(join(dir, opts.name ?? 'logs_2.sqlite'))
  db.exec(`CREATE TABLE ${opts.table ?? 'logs'} (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, ts_nanos INTEGER NOT NULL, level TEXT, target TEXT, feedback_log_body TEXT)`)
  const ins = db.prepare(`INSERT INTO ${opts.table ?? 'logs'} (ts, ts_nanos, level, target, feedback_log_body) VALUES (?, ?, ?, ?, ?)`)
  for (const row of rows) ins.run(Math.floor(row.atMs / 1000), (row.atMs % 1000) * 1_000_000, row.level ?? 'INFO', row.target, SECRET)
  db.close()
}

function stateDb(dir: string, rows: { id: string, title: string, cwd?: string, updatedMs: number }[]): void {
  const db = new DatabaseSync(join(dir, 'state_5.sqlite'))
  db.exec('CREATE TABLE threads (id TEXT PRIMARY KEY, title TEXT, cwd TEXT, updated_at INTEGER, updated_at_ms INTEGER, archived INTEGER NOT NULL DEFAULT 0, first_user_message TEXT)')
  const ins = db.prepare('INSERT INTO threads (id, title, cwd, updated_at, updated_at_ms, archived, first_user_message) VALUES (?, ?, ?, ?, ?, 0, ?)')
  for (const r of rows) ins.run(r.id, r.title, r.cwd ?? null, Math.floor(r.updatedMs / 1000), r.updatedMs, SECRET)
  db.close()
}

const WORK = [
  { atMs: NOW - 4 * MIN, target: 'codex_core::session::turn', level: 'TRACE' },
  { atMs: NOW - 3 * MIN, target: 'codex_core::stream_events_utils' },
  { atMs: NOW - 1 * MIN, target: 'codex_core::tools::parallel' },
]
const NOISE = [
  { atMs: NOW - 2 * MIN, target: 'codex_core::config::loader' },
  { atMs: NOW - 1 * MIN, target: 'codex_feedback::feedback_tags' },
]

describe('干活类 target(纯函数)', () => {
  it('★ 只认真实回合的信号;配置加载、feedback、传输 / 保活之类是噪音(挂在 codex_core 下也不算);别家的不算', () => {
    expect(isCodexWorkTarget('codex_core::stream_events_utils')).toBe(true)
    expect(isCodexWorkTarget('codex_core::tools::parallel')).toBe(true)
    expect(isCodexWorkTarget('codex_core::session::turn')).toBe(true)
    expect(isCodexWorkTarget('codex_app_server::request_processors::thread_processor')).toBe(true)
    expect(isCodexWorkTarget('codex_core::config::loader')).toBe(false)
    expect(isCodexWorkTarget('codex_core::config_loader')).toBe(false)
    expect(isCodexWorkTarget('codex_core')).toBe(false)
    expect(isCodexWorkTarget('codex_app_server::outgoing_message')).toBe(false)
    expect(isCodexWorkTarget('codex_feedback::feedback_tags')).toBe(false)
    expect(isCodexWorkTarget('hyper::client')).toBe(false)
    expect(isCodexWorkTarget('codex_corex::x')).toBe(false)
  })
})

describe('读 logs_<N>.sqlite', () => {
  it('★ 近 5 分钟有干活类的行 → 在干活;从这一段最早那一行算起', () => {
    const dir = home()
    logsDb(dir, [...WORK, ...NOISE])
    const read = readCodexLogs({ codexHome: dir, nowMs: NOW })
    expect(read).toMatchObject({ ok: true, working: true, since: Math.floor((NOW - 4 * MIN) / 1000) })
  })

  it('★ 只有噪音 / 干活的行都在 5 分钟以前 → 不下判断(working: false)', () => {
    const dir = home()
    logsDb(dir, [...NOISE, { atMs: NOW - CODEX_LOGS_WINDOW_MS - MIN, target: 'codex_core::stream_events_utils' }])
    expect(readCodexLogs({ codexHome: dir, nowMs: NOW })).toMatchObject({ ok: true, working: false })
  })

  it('★ 库不在 / 没有 logs 表 → 这一路缺席(不抛)', () => {
    expect(readCodexLogs({ codexHome: home(), nowMs: NOW })).toEqual({ ok: false, reason: 'missing' })
    const dir = home()
    logsDb(dir, WORK, { table: 'other' })
    expect(readCodexLogs({ codexHome: dir, nowMs: NOW })).toEqual({ ok: false, reason: 'schema' })
  })

  it('有好几份时读编号最大的那一份', () => {
    const dir = home()
    logsDb(dir, NOISE, { name: 'logs_1.sqlite' })
    logsDb(dir, WORK, { name: 'logs_2.sqlite' })
    expect(readCodexLogs({ codexHome: dir, nowMs: NOW })).toMatchObject({ ok: true, working: true })
  })

  it('★ 只碰 ts / level / target:正文那一列一个字不读,也没有 SELECT *', () => {
    const dir = home()
    logsDb(dir, [...WORK, ...NOISE])
    const prepare = vi.spyOn(DatabaseSync.prototype, 'prepare')
    const read = readCodexLogs({ codexHome: dir, nowMs: NOW })
    const sql = prepare.mock.calls.map(call => String(call[0]))
    expect(sql.length).toBeGreaterThan(0)
    for (const one of sql) {
      expect(one).not.toMatch(/feedback_log_body|\*/)
    }
    expect(JSON.stringify(read)).not.toContain(SECRET)
  })

  it('拿得到标题就带上(state 总表里 5 分钟内动过的那条线程):只有标题与 cwd,不带首句', () => {
    const dir = home()
    logsDb(dir, WORK)
    stateDb(dir, [{ id: 't-1', title: '修时间带', cwd: '/Users/arong/x', updatedMs: NOW - 2 * MIN }, { id: 't-0', title: '老的', updatedMs: NOW - 90 * MIN }])
    const read = readCodexLogs({ codexHome: dir, nowMs: NOW })
    expect(read).toMatchObject({ ok: true, working: true, title: '修时间带', cwd: '/Users/arong/x' })
    expect(JSON.stringify(read)).not.toContain(SECRET)
  })
})

describe('接进 Codex 那一路(与 rollout / thread_history 取并集)', () => {
  const noWatch = () => ({ close() {} })

  it('★ 只有 logs 这一路(内嵌版):在干活 → 一条「在干活」的在跑会话;静下来 5 分钟以后收成做完;读通就算接上', async () => {
    const dir = home()
    logsDb(dir, WORK)
    let clock = NOW
    const events: WorkbenchEvent[] = []
    let readable = 0
    const feed = startCodexHistoryFeed({ codexHome: dir, applyEvent: e => events.push(e), onReadable: () => { readable += 1 }, nowMs: () => clock, watch: noWatch })
    await feed.refresh(true)
    const running = events.find(e => e.type === 'running')
    expect(running).toMatchObject({ agent: 'codex', session_id: CODEX_APP_SERVER_SESSION, type: 'running', activity: { line: CODEX_LOGS_WORKING_TEXT } })
    expect(running?.title).toBeUndefined()
    expect(readable).toBeGreaterThan(0)
    expect(JSON.stringify(events)).not.toContain(SECRET)
    const count = events.length
    await feed.refresh(true)
    expect(events).toHaveLength(count)
    clock = NOW + CODEX_LOGS_WINDOW_MS + MIN
    await feed.refresh(true)
    expect(events.at(-1)).toMatchObject({ session_id: CODEX_APP_SERVER_SESSION, type: 'done' })
    feed.stop()
  })

  it('拿得到标题:在跑那条带标题,不再写「在干活」', async () => {
    const dir = home()
    logsDb(dir, WORK)
    stateDb(dir, [{ id: 't-1', title: '修时间带', updatedMs: NOW - MIN }])
    const events: WorkbenchEvent[] = []
    const feed = startCodexHistoryFeed({ codexHome: dir, applyEvent: e => events.push(e), nowMs: () => NOW, watch: noWatch })
    await feed.refresh(true)
    const running = events.find(e => e.session_id === CODEX_APP_SERVER_SESSION)
    expect(running).toMatchObject({ type: 'running', title: '修时间带' })
    expect(running?.activity).toBeUndefined()
    feed.stop()
  })

  it('★ logs 库不在、另两路也不在:一条都不报,也不算接上(不写空闲)', async () => {
    const events: WorkbenchEvent[] = []
    let readable = 0
    const feed = startCodexHistoryFeed({ codexHome: home(), applyEvent: e => events.push(e), onReadable: () => { readable += 1 }, nowMs: () => NOW, watch: noWatch })
    await feed.refresh(true)
    expect(events).toEqual([])
    expect(readable).toBe(0)
    feed.stop()
  })

  it('只有噪音:不报在跑', async () => {
    const dir = home()
    logsDb(dir, NOISE)
    const events: WorkbenchEvent[] = []
    const feed = startCodexHistoryFeed({ codexHome: dir, applyEvent: e => events.push(e), nowMs: () => NOW, watch: noWatch })
    await feed.refresh(true)
    expect(events.filter(e => e.type === 'running')).toEqual([])
    feed.stop()
  })
})
