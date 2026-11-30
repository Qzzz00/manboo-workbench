// @vitest-environment node
/**
 * Codex 接入修复(2026-11-30 第五回合 ①)。
 *
 * Kimi 真机查明:Codex 跑在 ChatGPT 桌面 App 内嵌的 Codex(app-server),它已经不写老的
 * `~/.codex/sessions/rollout-*.jsonl`,改写 `~/.codex/thread_history_<N>.sqlite`(分页历史的回合 / 条目投影;
 * 公开资料:表 `thread_turns` 每个回合一行 —— `thread_id`、`status`(`inProgress` / `completed` / `interrupted` / `failed`)、
 * `started_at`、`completed_at`、`rollout_ordinal`;条目正文在 `thread_items.item_json`)。工作台只盯 rollout,于是「读不到」。
 *
 * 这一份钉新数据源(只读、只取状态 / 时间 / 标题级元数据,`thread_items` 一个字都不读):
 * - 每条线程取**最新那个回合**(按 rollout_ordinal,没有就按插入顺序)推三态:在跑 / 做完 / 中断或失败;
 * - 「在跑」要真新鲜:回合开始或总表 `state_<N>.sqlite` 的更新时刻在 2 小时内 —— 库里有从没收尾的老 inProgress,
 *   那种不报(不装作在跑);收场太久的也不报(启动不回放历史);归档的不报;标题 / cwd 从总表读,读不到就缺席;
 * - 认版本号最大的那份库;时间戳秒 / 毫秒都认;
 * - 库不在 / 坏了 / 表的样子不对 → 如实「读不到」(ok:false),不装作空闲;
 * - 读通了就报一声「接上了」(空闲也是读得到的真状态);同一条线程老 rollout 那一路报过就让给它(合并去重)。
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { WorkbenchEvent } from '../src/protocol.ts'
import { CODEX_HISTORY_ACTIVE_MS, readCodexHistory } from '../src/server/codexHistoryDb.ts'
import { createCodexRolloutClaims, startCodexHistoryFeed } from '../src/server/codexHistoryFeed.ts'
import { createActivityLedger } from '../src/server/activityLedger.ts'
import { createWorkbenchService } from '../src/server/service.ts'
import { localDayOf } from '../src/todayTodos.ts'

const homes: string[] = []
afterEach(() => { for (const h of homes.splice(0)) rmSync(h, { recursive: true, force: true }) })

const NOW = Math.floor(new Date(2026, 10, 30, 11, 0).getTime() / 1000) * 1000
const MIN = 60_000
const SECRET = '正文不许读-这一句只在 item_json 和 first_user_message 里'

interface Turn { thread: string, turn: string, status: string, startedMs?: number, completedMs?: number, ordinal?: number }
interface ThreadRow { id: string, title?: string, cwd?: string, updatedMs: number, archived?: number }

function home(): string {
  const dir = mkdtempSync(join(tmpdir(), 'codex-history-'))
  homes.push(dir)
  return dir
}

function historyDb(dir: string, turns: Turn[], opts: { name?: string, ms?: boolean, ordinal?: boolean } = {}): void {
  const db = new DatabaseSync(join(dir, opts.name ?? 'thread_history_1.sqlite'))
  const withOrdinal = opts.ordinal !== false
  db.exec(`CREATE TABLE thread_turns (thread_id TEXT NOT NULL, turn_id TEXT NOT NULL, status TEXT NOT NULL, started_at INTEGER, completed_at INTEGER, duration_ms INTEGER${withOrdinal ? ', rollout_ordinal INTEGER' : ''})`)
  db.exec('CREATE TABLE thread_items (thread_id TEXT, turn_id TEXT, item_json TEXT)')
  db.exec('CREATE TABLE thread_history_projection_state (thread_id TEXT PRIMARY KEY, next_rollout_ordinal INTEGER)')
  const time = (ms: number | undefined): number | null => (ms === undefined ? null : opts.ms === true ? ms : Math.floor(ms / 1000))
  const ins = withOrdinal
    ? db.prepare('INSERT INTO thread_turns (thread_id, turn_id, status, started_at, completed_at, rollout_ordinal) VALUES (?, ?, ?, ?, ?, ?)')
    : db.prepare('INSERT INTO thread_turns (thread_id, turn_id, status, started_at, completed_at) VALUES (?, ?, ?, ?, ?)')
  for (const t of turns) {
    if (withOrdinal) ins.run(t.thread, t.turn, t.status, time(t.startedMs), time(t.completedMs), t.ordinal ?? 0)
    else ins.run(t.thread, t.turn, t.status, time(t.startedMs), time(t.completedMs))
    db.prepare('INSERT INTO thread_items (thread_id, turn_id, item_json) VALUES (?, ?, ?)').run(t.thread, t.turn, JSON.stringify({ text: SECRET }))
  }
  db.close()
}

function stateDb(dir: string, rows: ThreadRow[], name = 'state_5.sqlite'): void {
  const db = new DatabaseSync(join(dir, name))
  db.exec('CREATE TABLE threads (id TEXT PRIMARY KEY, title TEXT, cwd TEXT, rollout_path TEXT, updated_at INTEGER, updated_at_ms INTEGER, archived INTEGER NOT NULL DEFAULT 0, first_user_message TEXT)')
  const ins = db.prepare('INSERT INTO threads (id, title, cwd, rollout_path, updated_at, updated_at_ms, archived, first_user_message) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
  for (const r of rows) ins.run(r.id, r.title ?? null, r.cwd ?? null, '', Math.floor(r.updatedMs / 1000), r.updatedMs, r.archived ?? 0, SECRET)
  db.close()
}

/** 一屋子典型线程:在跑、做完、中断、失败、陈年 inProgress、太久以前做完、归档、总表里没有的。 */
function typicalHome(opts: { ms?: boolean } = {}): string {
  const dir = home()
  historyDb(dir, [
    { thread: 'a', turn: 'a1', status: 'completed', startedMs: NOW - 60 * MIN, completedMs: NOW - 50 * MIN, ordinal: 1 },
    { thread: 'a', turn: 'a2', status: 'inProgress', startedMs: NOW - 5 * MIN, ordinal: 2 },
    // 早一点那个回合停在 inProgress(从没收尾),最新那个回合做完了 —— 以最新那个为准。
    { thread: 'b', turn: 'b1', status: 'inProgress', startedMs: NOW - 40 * MIN, ordinal: 1 },
    { thread: 'b', turn: 'b2', status: 'completed', startedMs: NOW - 30 * MIN, completedMs: NOW - 10 * MIN, ordinal: 2 },
    { thread: 'c', turn: 'c1', status: 'interrupted', startedMs: NOW - 20 * MIN, completedMs: NOW - 19 * MIN, ordinal: 1 },
    { thread: 'd', turn: 'd1', status: 'failed', startedMs: NOW - 15 * MIN, completedMs: NOW - 14 * MIN, ordinal: 1 },
    { thread: 'e', turn: 'e1', status: 'inProgress', startedMs: NOW - 3 * 1440 * MIN, ordinal: 1 },
    { thread: 'f', turn: 'f1', status: 'completed', startedMs: NOW - 3 * 1440 * MIN, completedMs: NOW - 3 * 1440 * MIN + MIN, ordinal: 1 },
    { thread: 'g', turn: 'g1', status: 'inProgress', startedMs: NOW - 2 * MIN, ordinal: 1 },
    { thread: 'h', turn: 'h1', status: 'inProgress', startedMs: NOW - 1 * MIN, ordinal: 1 },
  ], opts)
  stateDb(dir, [
    { id: 'a', title: '修时间带', cwd: '/Users/x/工作台修复', updatedMs: NOW - MIN },
    { id: 'b', title: '跑整包', cwd: '/Users/x/工作台修复', updatedMs: NOW - 10 * MIN },
    { id: 'c', title: '被停下的那条', updatedMs: NOW - 19 * MIN },
    { id: 'd', title: '失败的那条', updatedMs: NOW - 14 * MIN },
    { id: 'e', title: '陈年 inProgress', updatedMs: NOW - 3 * 1440 * MIN },
    { id: 'f', title: '三天前做完', updatedMs: NOW - 3 * 1440 * MIN },
    { id: 'g', title: '归档了', updatedMs: NOW - MIN, archived: 1 },
  ])
  return dir
}

const sec = (ms: number): number => Math.floor(ms / 1000)

describe('读 thread_history 那份库(纯函数,只读)', () => {
  it('★ 三态:每条线程取最新那个回合;在跑带开始时刻,收场带收场时刻;陈年 inProgress、太久以前、归档的不报', () => {
    const read = readCodexHistory({ codexHome: typicalHome(), nowMs: NOW })
    if (!read.ok) throw new Error(read.reason)
    expect(read.threads).toEqual([
      { id: 'a', type: 'running', ts: sec(NOW - 5 * MIN), title: '修时间带', cwd: '/Users/x/工作台修复' },
      { id: 'b', type: 'done', ts: sec(NOW - 10 * MIN), title: '跑整包', cwd: '/Users/x/工作台修复' },
      { id: 'c', type: 'error', reason: 'interrupted', ts: sec(NOW - 19 * MIN), title: '被停下的那条' },
      { id: 'd', type: 'error', ts: sec(NOW - 14 * MIN), title: '失败的那条' },
      // 总表里没有这条:照报,标题 / cwd 缺席,不编。
      { id: 'h', type: 'running', ts: sec(NOW - MIN) },
    ])
  })

  it('★ 正文一个字都不读(thread_items.item_json、总表的 first_user_message 都不碰)', () => {
    const read = readCodexHistory({ codexHome: typicalHome(), nowMs: NOW })
    expect(JSON.stringify(read)).not.toContain(SECRET)
  })

  it('回合开始得早、总表说它刚动过 → 还算在跑(长回合不被误判成陈年)', () => {
    const dir = home()
    historyDb(dir, [{ thread: 'i', turn: 'i1', status: 'inProgress', startedMs: NOW - 3 * 60 * MIN, ordinal: 1 }])
    stateDb(dir, [{ id: 'i', title: '长任务', updatedMs: NOW - MIN }])
    const read = readCodexHistory({ codexHome: dir, nowMs: NOW })
    expect(read.ok && read.threads).toEqual([{ id: 'i', type: 'running', ts: sec(NOW - 3 * 60 * MIN), title: '长任务' }])
    expect(CODEX_HISTORY_ACTIVE_MS).toBe(2 * 60 * MIN)
  })

  it('时间戳是毫秒也认', () => {
    const read = readCodexHistory({ codexHome: typicalHome({ ms: true }), nowMs: NOW })
    expect(read.ok && read.threads.map(one => [one.id, one.type, one.ts])).toEqual([
      ['a', 'running', sec(NOW - 5 * MIN)], ['b', 'done', sec(NOW - 10 * MIN)], ['c', 'error', sec(NOW - 19 * MIN)], ['d', 'error', sec(NOW - 14 * MIN)], ['h', 'running', sec(NOW - MIN)],
    ])
  })

  it('没有 rollout_ordinal 那一列:按插入顺序取最新回合', () => {
    const dir = home()
    historyDb(dir, [
      { thread: 'j', turn: 'j1', status: 'inProgress', startedMs: NOW - 9 * MIN },
      { thread: 'j', turn: 'j2', status: 'completed', startedMs: NOW - 8 * MIN, completedMs: NOW - 2 * MIN },
    ], { ordinal: false })
    const read = readCodexHistory({ codexHome: dir, nowMs: NOW })
    expect(read.ok && read.threads).toEqual([{ id: 'j', type: 'done', ts: sec(NOW - 2 * MIN) }])
  })

  it('认版本号最大的那份库(thread_history_2 之后才是它)', () => {
    const dir = home()
    historyDb(dir, [{ thread: 'old', turn: 'o1', status: 'inProgress', startedMs: NOW - MIN, ordinal: 1 }], { name: 'thread_history_1.sqlite' })
    historyDb(dir, [{ thread: 'new', turn: 'n1', status: 'inProgress', startedMs: NOW - MIN, ordinal: 1 }], { name: 'thread_history_2.sqlite' })
    const read = readCodexHistory({ codexHome: dir, nowMs: NOW })
    expect(read.ok && read.threads.map(one => one.id)).toEqual(['new'])
  })

  it('★ 读不出来如实说:库不在 → missing;坏文件 → unreadable;表 / 列不对 → schema(不当成「一条都没有」)', () => {
    expect(readCodexHistory({ codexHome: home(), nowMs: NOW })).toEqual({ ok: false, reason: 'missing' })
    const broken = home()
    writeFileSync(join(broken, 'thread_history_1.sqlite'), 'not a database at all')
    expect(readCodexHistory({ codexHome: broken, nowMs: NOW })).toMatchObject({ ok: false, reason: 'unreadable' })
    const noTable = home()
    const db1 = new DatabaseSync(join(noTable, 'thread_history_1.sqlite')); db1.exec('CREATE TABLE something_else (x TEXT)'); db1.close()
    expect(readCodexHistory({ codexHome: noTable, nowMs: NOW })).toMatchObject({ ok: false, reason: 'schema' })
    const noStatus = home()
    const db2 = new DatabaseSync(join(noStatus, 'thread_history_1.sqlite')); db2.exec('CREATE TABLE thread_turns (thread_id TEXT, started_at INTEGER)'); db2.close()
    expect(readCodexHistory({ codexHome: noStatus, nowMs: NOW })).toMatchObject({ ok: false, reason: 'schema' })
  })
})

describe('Codex 新数据源接进会话表', () => {
  const noWatch = () => ({ close() {} })

  it('★ 读通了:在跑 / 做完的线程报进会话表(带标题与项目),并报一声「接上了」;状态变了才再报', async () => {
    const dir = typicalHome()
    const events: WorkbenchEvent[] = []
    const onReadable = vi.fn()
    const feed = startCodexHistoryFeed({
      codexHome: dir, applyEvent: e => events.push(e), onReadable, nowMs: () => NOW, watch: noWatch,
      resolveProject: async cwd => (cwd.endsWith('工作台修复') ? '工作台修复' : undefined),
    })
    await feed.refresh(true)
    expect(onReadable).toHaveBeenCalled()
    expect(events.find(e => e.session_id === 'a')).toMatchObject({ agent: 'codex', type: 'running', ts: sec(NOW - 5 * MIN), title: '修时间带', project: '工作台修复', cwd: '/Users/x/工作台修复' })
    expect(events.map(e => `${e.session_id}:${e.type}`)).toEqual(['a:running', 'b:done', 'c:error', 'd:error', 'h:running'])
    // a 那个回合做完了:再读一遍只多报 a 的 done,别的不重复。
    const db = new DatabaseSync(join(dir, 'thread_history_1.sqlite'))
    db.prepare("UPDATE thread_turns SET status = 'completed', completed_at = ? WHERE turn_id = 'a2'").run(sec(NOW - 30_000))
    db.close()
    await feed.refresh(true)
    expect(events.slice(5).map(e => `${e.session_id}:${e.type}`)).toEqual(['a:done'])
    feed.stop()
  })

  it('★ 读不出来:不报「接上了」,一条事件都没有(「现在」一行如实写读不到,见 client-timeline-now-20261130)', async () => {
    const dir = home()
    writeFileSync(join(dir, 'thread_history_1.sqlite'), 'garbage')
    const events: WorkbenchEvent[] = []
    const onReadable = vi.fn()
    const feed = startCodexHistoryFeed({ codexHome: dir, applyEvent: e => events.push(e), onReadable, nowMs: () => NOW, watch: noWatch })
    await feed.refresh(true)
    expect(onReadable).not.toHaveBeenCalled()
    expect(events).toEqual([])
    feed.stop()
  })

  it('★ 两个数据源合并去重:同一条线程老 rollout 那一路最近报过,就让给它;只在新库里的照报', async () => {
    const claims = createCodexRolloutClaims({ nowMs: () => NOW })
    claims.note('a')
    const events: WorkbenchEvent[] = []
    const feed = startCodexHistoryFeed({ codexHome: typicalHome(), applyEvent: e => events.push(e), nowMs: () => NOW, watch: noWatch, claimedByRollout: claims.has })
    await feed.refresh(true)
    expect(events.map(e => e.session_id)).toEqual(['b', 'c', 'd', 'h'])
    feed.stop()
  })

  it('请求驱动的重读有限频(不是常驻轮询):限频窗内再要一次不读库', async () => {
    const read = vi.fn(() => ({ ok: true as const, db: 'x', threads: [] }))
    const feed = startCodexHistoryFeed({ codexHome: home(), applyEvent: () => {}, nowMs: () => NOW, watch: noWatch, read, minIntervalMs: 5000 })
    await feed.refresh(true)
    await feed.refresh()
    await feed.refresh()
    expect(read).toHaveBeenCalledTimes(1)
    feed.stop()
  })

  it('★ 会话表:读通了就算接上(空闲也是真状态);状态变化进台账、画成段', async () => {
    const dir = typicalHome()
    const ledgerDir = home()
    const ledger = createActivityLedger({ dir: ledgerDir })
    let nowSec = sec(NOW)
    const service = createWorkbenchService({ now: () => nowSec, onSessions: (store, s) => ledger.observe(store, s) })
    expect(service.getState().agents.find(a => a.id === 'codex')?.connected).toBe(false)
    const feed = startCodexHistoryFeed({ codexHome: dir, applyEvent: service.applyEvent, onReadable: () => service.noteSourceReadable('codex'), nowMs: () => NOW, watch: noWatch })
    await feed.refresh(true)
    expect(service.getState().agents.find(a => a.id === 'codex')).toMatchObject({ connected: true, online: true })
    // a 在跑 → 台账开一段;做完 → 那段收尾。
    const db = new DatabaseSync(join(dir, 'thread_history_1.sqlite'))
    db.prepare("UPDATE thread_turns SET status = 'completed', completed_at = ? WHERE turn_id = 'a2'").run(sec(NOW + 2 * MIN))
    db.close()
    nowSec = sec(NOW + 3 * MIN)
    await feed.refresh(true)
    await ledger.flush()
    const segments = await ledger.day(localDayOf(new Date(NOW)), nowSec)
    expect(segments.find(one => one.session_id === 'a')).toMatchObject({ source: 'codex', start: sec(NOW - 5 * MIN), end: sec(NOW + 2 * MIN), ongoing: false, activity: '修时间带' })
    feed.stop()
  })

  it('空库也算读通(Codex 这会儿没活 → 接上了、空闲)', async () => {
    const dir = home()
    historyDb(dir, [])
    const onReadable = vi.fn()
    const feed = startCodexHistoryFeed({ codexHome: dir, applyEvent: () => {}, onReadable, nowMs: () => NOW, watch: noWatch })
    await feed.refresh(true)
    expect(onReadable).toHaveBeenCalled()
    feed.stop()
  })
})
