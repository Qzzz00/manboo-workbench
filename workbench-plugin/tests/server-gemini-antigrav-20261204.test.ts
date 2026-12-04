// @vitest-environment node
/**
 * Gemini 反重力(Antigravity)接入项目时间带(2026-12-04)。
 *
 * 真机查明:反重力在跑时活跃写 `~/.gemini/antigravity/conversation_summaries.db`(对话总表,
 * 每个会话一行)。`status` 是 CASCADE_RUN_STATUS_RUNNING / IDLE;时间写法
 * `2026-12-04 07:48:53.13236+00:00`(空格分隔、UTC);`conversations/<id>.db` 里是正文,一个字不读。
 *
 * 这一份钉:
 * - RUNNING 且新鲜(last_modified 在 2 小时内)→ 在跑;IDLE → 做完;killed → 中断;
 *   挂着 RUNNING 太久没动 / 收场太久 → 不报(不装作在跑);子对话不报;认不出的状态不报;
 * - 库不在 / 坏了 / 表的样子不对 → 如实「读不到」(ok:false),不装作空闲;
 * - 读通了报一声「接上了」(一条会话都没有也是读得到的真状态);
 * - 报过在跑后来新鲜度过了窗口 → 补 offline 收尾,别一直挂着「在跑」;
 * - 状态 / 标题 / 时刻没变不重复报;正文列(preview / raw_summary)一个字不读。
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { WorkbenchEvent } from '../src/protocol.ts'
import {
  GEMINI_ANTIGRAV_ACTIVE_MS,
  antigravTimeMs,
  cwdOfWorkspaceUris,
  phaseOfCascadeStatus,
  readGeminiAntigrav,
} from '../src/server/geminiAntigravDb.ts'
import { startGeminiAntigravFeed } from '../src/server/geminiAntigravFeed.ts'
import { createActivityLedger } from '../src/server/activityLedger.ts'
import { createWorkbenchService } from '../src/server/service.ts'
import { localDayOf } from '../src/todayTodos.ts'

const homes: string[] = []
afterEach(() => { for (const h of homes.splice(0)) rmSync(h, { recursive: true, force: true }) })

const NOW = Math.floor(new Date(2026, 11, 4, 16, 0).getTime() / 1000) * 1000
const MIN = 60_000
const SECRET = '正文不许读-这一句只在 preview 和 raw_summary 里'

interface Row {
  id: string
  status: string
  modifiedMs: number
  title?: string
  userInputMs?: number
  workspaces?: string
  parent?: string
  killed?: number
}

/** 反重力时间写法:`2026-12-04 07:48:53.13236+00:00`(空格、UTC)。 */
function antigravTime(ms: number): string {
  return new Date(ms).toISOString().replace('T', ' ').replace('Z', '+00:00')
}

function home(): string {
  const dir = mkdtempSync(join(tmpdir(), 'gemini-antigrav-'))
  homes.push(dir)
  return dir
}

function summariesDb(dir: string, rows: Row[]): void {
  mkdirSync(join(dir, 'antigravity'), { recursive: true })
  const db = new DatabaseSync(join(dir, 'antigravity', 'conversation_summaries.db'))
  db.exec(`CREATE TABLE conversation_summaries (
    conversation_id TEXT PRIMARY KEY,
    title TEXT,
    status TEXT,
    step_count INTEGER,
    last_modified_time TEXT,
    last_user_input_time TEXT,
    workspace_uris TEXT,
    parent_conversation_id TEXT,
    not_fully_idle INTEGER,
    killed INTEGER,
    preview TEXT,
    raw_summary TEXT
  )`)
  const ins = db.prepare(`INSERT INTO conversation_summaries
    (conversation_id, title, status, last_modified_time, last_user_input_time, workspace_uris, parent_conversation_id, not_fully_idle, killed, preview, raw_summary)
    VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`)
  for (const r of rows) {
    ins.run(
      r.id, r.title ?? null, r.status, antigravTime(r.modifiedMs),
      r.userInputMs === undefined ? null : antigravTime(r.userInputMs),
      r.workspaces ?? null, r.parent ?? null, r.killed ?? 0, SECRET, SECRET,
    )
  }
  db.close()
}

/** 一屋子典型会话:在跑、做完、被停、挂着 RUNNING 的陈年会话、太久以前做完、子对话、认不出的状态。 */
function typicalHome(): string {
  const dir = home()
  summariesDb(dir, [
    { id: 'a', status: 'CASCADE_RUN_STATUS_RUNNING', title: 'CAD Drawing Assignment DWG', modifiedMs: NOW - 2 * MIN, userInputMs: NOW - 5 * MIN, workspaces: 'file:///Users/x/工作台修复' },
    { id: 'b', status: 'CASCADE_RUN_STATUS_IDLE', title: 'Receiving User Message Check', modifiedMs: NOW - 10 * MIN, workspaces: 'file:///Users/x/工作台修复' },
    { id: 'c', status: 'CASCADE_RUN_STATUS_IDLE', title: '被停下的那条', modifiedMs: NOW - 20 * MIN, killed: 1 },
    { id: 'd', status: 'CASCADE_RUN_STATUS_RUNNING', title: '陈年 RUNNING', modifiedMs: NOW - 3 * 1440 * MIN, userInputMs: NOW - 3 * 1440 * MIN },
    { id: 'e', status: 'CASCADE_RUN_STATUS_IDLE', title: '三天前做完', modifiedMs: NOW - 3 * 1440 * MIN },
    { id: 'f', status: 'CASCADE_RUN_STATUS_RUNNING', title: '子对话', modifiedMs: NOW - MIN, parent: 'a' },
    { id: 'g', status: 'SOMETHING_ELSE', title: '认不出的状态', modifiedMs: NOW - MIN },
  ])
  return dir
}

const sec = (ms: number): number => Math.floor(ms / 1000)

describe('读 conversation_summaries 那份库(纯函数,只读)', () => {
  it('★ 三态:RUNNING 新鲜在跑(时刻取最后用户输入),IDLE 做完,killed 中断;陈年 RUNNING、太久以前、子对话、认不出的状态不报', () => {
    const read = readGeminiAntigrav({ geminiHome: typicalHome(), nowMs: NOW })
    if (!read.ok) throw new Error(read.reason)
    expect(read.conversations).toEqual([
      { id: 'a', type: 'running', ts: sec(NOW - 5 * MIN), title: 'CAD Drawing Assignment DWG', cwd: '/Users/x/工作台修复' },
      { id: 'b', type: 'done', ts: sec(NOW - 10 * MIN), title: 'Receiving User Message Check', cwd: '/Users/x/工作台修复' },
      { id: 'c', type: 'error', reason: 'interrupted', ts: sec(NOW - 20 * MIN), title: '被停下的那条' },
    ])
    expect(GEMINI_ANTIGRAV_ACTIVE_MS).toBe(2 * 60 * MIN)
  })

  it('★ 正文一个字都不读(preview / raw_summary 不碰)', () => {
    const read = readGeminiAntigrav({ geminiHome: typicalHome(), nowMs: NOW })
    expect(JSON.stringify(read)).not.toContain(SECRET)
  })

  it('RUNNING 缺 last_user_input:时刻退回 last_modified', () => {
    const dir = home()
    summariesDb(dir, [{ id: 'h', status: 'CASCADE_RUN_STATUS_RUNNING', title: '没有用户输入时刻', modifiedMs: NOW - MIN }])
    const read = readGeminiAntigrav({ geminiHome: dir, nowMs: NOW })
    expect(read.ok && read.conversations).toEqual([{ id: 'h', type: 'running', ts: sec(NOW - MIN), title: '没有用户输入时刻' }])
  })

  it('时间写法 `2026-12-04 07:48:53.13236+00:00` 能解析(空格换 T);缺列缺值不崩', () => {
    expect(antigravTimeMs('2026-12-04 07:48:53.13236+00:00')).toBe(Date.parse('2026-12-04T07:48:53.13236+00:00'))
    expect(antigravTimeMs('2026-12-04 07:48:53+00:00')).toBe(Date.parse('2026-12-04T07:48:53+00:00'))
    expect(antigravTimeMs('不是时间')).toBeUndefined()
    expect(antigravTimeMs(undefined)).toBeUndefined()
    expect(antigravTimeMs('')).toBeUndefined()
  })

  it('状态推三态:前缀可缺、大小写不挑;killed 压过一切;认不出 undefined(不猜)', () => {
    expect(phaseOfCascadeStatus('CASCADE_RUN_STATUS_RUNNING', 0)).toEqual({ type: 'running' })
    expect(phaseOfCascadeStatus('RUNNING', null)).toEqual({ type: 'running' })
    expect(phaseOfCascadeStatus('cascade_run_status_idle', 0)).toEqual({ type: 'done' })
    expect(phaseOfCascadeStatus('CASCADE_RUN_STATUS_FAILED', 0)).toEqual({ type: 'error' })
    expect(phaseOfCascadeStatus('CASCADE_RUN_STATUS_RUNNING', 1)).toEqual({ type: 'error', reason: 'interrupted' })
    expect(phaseOfCascadeStatus('别的', 0)).toBeUndefined()
  })

  it('workspace_uris 第一个 file:// → 本地路径;不是 file 开头不给', () => {
    expect(cwdOfWorkspaceUris('file:///Users/x/工作台修复')).toBe('/Users/x/工作台修复')
    expect(cwdOfWorkspaceUris('file:///Users/x/a, file:///Users/x/b')).toBe('/Users/x/a')
    expect(cwdOfWorkspaceUris('vscode-remote://x')).toBeUndefined()
    expect(cwdOfWorkspaceUris(undefined)).toBeUndefined()
  })

  it('★ 读不出来如实说:库不在 → missing;坏文件 → unreadable;表 / 列不对 → schema(不当成「一条都没有」)', () => {
    expect(readGeminiAntigrav({ geminiHome: home(), nowMs: NOW })).toEqual({ ok: false, reason: 'missing' })
    const broken = home()
    mkdirSync(join(broken, 'antigravity'), { recursive: true })
    writeFileSync(join(broken, 'antigravity', 'conversation_summaries.db'), 'not a database at all')
    expect(readGeminiAntigrav({ geminiHome: broken, nowMs: NOW })).toMatchObject({ ok: false, reason: 'unreadable' })
    const noTable = home()
    mkdirSync(join(noTable, 'antigravity'), { recursive: true })
    const db1 = new DatabaseSync(join(noTable, 'antigravity', 'conversation_summaries.db')); db1.exec('CREATE TABLE something_else (x TEXT)'); db1.close()
    expect(readGeminiAntigrav({ geminiHome: noTable, nowMs: NOW })).toMatchObject({ ok: false, reason: 'schema' })
    const noStatus = home()
    mkdirSync(join(noStatus, 'antigravity'), { recursive: true })
    const db2 = new DatabaseSync(join(noStatus, 'antigravity', 'conversation_summaries.db')); db2.exec('CREATE TABLE conversation_summaries (conversation_id TEXT, title TEXT)'); db2.close()
    expect(readGeminiAntigrav({ geminiHome: noStatus, nowMs: NOW })).toMatchObject({ ok: false, reason: 'schema' })
  })
})

describe('Gemini 数据源接进会话表', () => {
  const noWatch = () => ({ close() {} })

  it('★ 读通了:在跑 / 做完 / 中断报进会话表(带标题与项目),并报一声「接上了」;状态变了才再报', async () => {
    const dir = typicalHome()
    const events: WorkbenchEvent[] = []
    const onReadable = vi.fn()
    const feed = startGeminiAntigravFeed({
      geminiHome: dir, applyEvent: e => events.push(e), onReadable, nowMs: () => NOW, watch: noWatch,
      resolveProject: async cwd => (cwd.endsWith('工作台修复') ? '工作台修复' : undefined),
    })
    await feed.refresh(true)
    expect(onReadable).toHaveBeenCalled()
    expect(events.find(e => e.session_id === 'a')).toMatchObject({ agent: 'gemini', type: 'running', ts: sec(NOW - 5 * MIN), title: 'CAD Drawing Assignment DWG', project: '工作台修复', cwd: '/Users/x/工作台修复' })
    expect(events.map(e => `${e.session_id}:${e.type}`)).toEqual(['a:running', 'b:done', 'c:error'])
    // a 停住了(IDLE):再读一遍只多报 a 的 done,别的不重复。
    const db = new DatabaseSync(join(dir, 'antigravity', 'conversation_summaries.db'))
    db.prepare("UPDATE conversation_summaries SET status = 'CASCADE_RUN_STATUS_IDLE', last_modified_time = ? WHERE conversation_id = 'a'").run(antigravTime(NOW - 30_000))
    db.close()
    await feed.refresh(true)
    expect(events.slice(3).map(e => `${e.session_id}:${e.type}`)).toEqual(['a:done'])
    feed.stop()
  })

  it('★ 读不出来:不报「接上了」,一条事件都没有(「现在」一行如实写读不到)', async () => {
    const dir = home()
    mkdirSync(join(dir, 'antigravity'), { recursive: true })
    writeFileSync(join(dir, 'antigravity', 'conversation_summaries.db'), 'garbage')
    const events: WorkbenchEvent[] = []
    const onReadable = vi.fn()
    const feed = startGeminiAntigravFeed({ geminiHome: dir, applyEvent: e => events.push(e), onReadable, nowMs: () => NOW, watch: noWatch })
    await feed.refresh(true)
    expect(onReadable).not.toHaveBeenCalled()
    expect(events).toEqual([])
    feed.stop()
  })

  it('★ 报过在跑、后来新鲜度过了窗口(挂着 RUNNING 没收尾)→ 补一条 offline 收尾', async () => {
    const dir = home()
    summariesDb(dir, [{ id: 'a', status: 'CASCADE_RUN_STATUS_RUNNING', title: '跑着', modifiedMs: NOW - MIN, userInputMs: NOW - MIN }])
    const events: WorkbenchEvent[] = []
    let now = NOW
    const feed = startGeminiAntigravFeed({ geminiHome: dir, applyEvent: e => events.push(e), nowMs: () => now, watch: noWatch })
    await feed.refresh(true)
    expect(events.map(e => e.type)).toEqual(['running'])
    // 会话被搁置:modified 停在原地,now 往前走了 3 小时 → 过了窗口,补 offline。
    now = NOW + 3 * 60 * MIN
    await feed.refresh(true)
    expect(events.map(e => e.type)).toEqual(['running', 'offline'])
    feed.stop()
  })

  it('请求驱动的重读有限频(不是常驻轮询):限频窗内再要一次不读库', async () => {
    const read = vi.fn(() => ({ ok: true as const, db: 'x', conversations: [] }))
    const feed = startGeminiAntigravFeed({ geminiHome: home(), applyEvent: () => {}, nowMs: () => NOW, watch: noWatch, read, minIntervalMs: 5000 })
    await feed.refresh(true)
    await feed.refresh()
    await feed.refresh()
    expect(read).toHaveBeenCalledTimes(1)
    feed.stop()
  })

  it('★ 会话表:读通了就算接上(空闲也是真状态);在跑进台账画成段、做完收尾', async () => {
    const dir = typicalHome()
    const ledgerDir = home()
    const ledger = createActivityLedger({ dir: ledgerDir })
    let nowSec = sec(NOW)
    const service = createWorkbenchService({ now: () => nowSec, onSessions: (store, s) => ledger.observe(store, s) })
    expect(service.getState().agents.find(a => a.id === 'gemini')?.connected).toBe(false)
    const feed = startGeminiAntigravFeed({ geminiHome: dir, applyEvent: service.applyEvent, onReadable: () => service.noteSourceReadable('gemini'), nowMs: () => NOW, watch: noWatch })
    await feed.refresh(true)
    expect(service.getState().agents.find(a => a.id === 'gemini')).toMatchObject({ connected: true, online: true })
    // a 停住了 → 台账那段收尾。
    const db = new DatabaseSync(join(dir, 'antigravity', 'conversation_summaries.db'))
    db.prepare("UPDATE conversation_summaries SET status = 'CASCADE_RUN_STATUS_IDLE', last_modified_time = ? WHERE conversation_id = 'a'").run(antigravTime(NOW + 2 * MIN))
    db.close()
    nowSec = sec(NOW + 3 * MIN)
    await feed.refresh(true)
    await ledger.flush()
    const segments = await ledger.day(localDayOf(new Date(NOW)), nowSec)
    expect(segments.find(one => one.session_id === 'a')).toMatchObject({ source: 'gemini', start: sec(NOW - 5 * MIN), end: sec(NOW + 2 * MIN), ongoing: false, activity: 'CAD Drawing Assignment DWG' })
    feed.stop()
  })

  it('空库也算读通(Gemini 这会儿没活 → 接上了、空闲)', async () => {
    const dir = home()
    summariesDb(dir, [])
    const onReadable = vi.fn()
    const feed = startGeminiAntigravFeed({ geminiHome: dir, applyEvent: () => {}, onReadable, nowMs: () => NOW, watch: noWatch })
    await feed.refresh(true)
    expect(onReadable).toHaveBeenCalled()
    feed.stop()
  })
})
