// @vitest-environment node
/**
 * 项目时间带的两条服务端读路(2026-11-29 自媒体布局第四回合)。
 *
 * ① 会话活跃台账只记**他在 Claude / Codex / Kimi 窗口里敲的会话**(需求规格 A:每条 = 来源 claude/codex/kimi);
 *    事务官自己的会话(dsh)与工作台自检起的会话(selfcheck,舞台、会话列表、「执行」都不数它)不进台账。
 *    以后接 Gemini 往来源表里加一个字,结构不动。
 * ② `GET /collab/runs?date=YYYY-MM-DD`:**那一天开工的**派活片段,含已收场的卡 ——
 *    时间带看今天 / 翻昨天都要它(不带参数那一读只给未结卡,办完收场的那段一收卡就从时间带上消失,一屏看不懂今天)。
 *    日期按段的开工时刻(有开工证据取开工,没有取派出),本机日期;写错了 400。老读法(不带参数 / task_id / goal_id)一字不动。
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { RunSegment } from '../src/protocol.ts'
import { ACTIVITY_SESSION_SOURCES, createActivityLedger } from '../src/server/activityLedger.ts'
import type { SessionStore } from '../src/server/sessions.ts'
import { startWorkbenchServer, type WorkbenchServer } from '../src/server/http.ts'
import { createWorkbenchService } from '../src/server/service.ts'
import { createTasksService } from '../src/server/tasks.ts'
import { createJobLog } from '../src/server/jobLog.ts'
import { createPersonalTokens } from '../src/server/personalToken.ts'
import { localDayOf } from '../src/todayTodos.ts'

const dirs: string[] = []
const servers: WorkbenchServer[] = []
afterEach(async () => {
  while (servers.length) await servers.pop()?.close()
  while (dirs.length) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

function tmp(): string {
  const dir = mkdtempSync(join(tmpdir(), 'wb-timeline-'))
  dirs.push(dir)
  return dir
}

/* ─────────────── ① 台账只记他的三家会话 ─────────────── */

const T0 = Math.floor(new Date(2026, 10, 29, 10, 0).getTime() / 1000)
const DAY = localDayOf(new Date(T0 * 1000))

describe('台账只记他在 Claude / Codex / Kimi 窗口里的会话', () => {
  it('★ 事务官自己的会话(dsh)与工作台自检会话不进台账;三家照记', async () => {
    const ledger = createActivityLedger({ dir: tmp() })
    const running = (agent: string, id: string, over: Record<string, unknown> = {}) => ({ agent, session_id: id, project: '回响实验室', status: 'running', status_since: T0, unread: false, ...over })
    const store = {
      'dsh:d-1': running('dsh', 'd-1'),
      'claude:probe': running('claude', 'probe', { selfcheck: { kind: 'probe' } }),
      'claude:s-1': running('claude', 's-1'),
      'codex:c-1': running('codex', 'c-1'),
      'kimi:k-1': running('kimi', 'k-1'),
    } as unknown as SessionStore
    ledger.observe(store, T0)
    await ledger.flush()
    const segments = await ledger.day(DAY, T0 + 60)
    expect(segments.map(one => `${one.source}:${one.session_id}`).sort()).toEqual(['claude:s-1', 'codex:c-1', 'kimi:k-1'])
  })

  it('★ 此刻还开着的段(不分哪一天开的):带着最新那句在做的事;收了就不在了', async () => {
    const ledger = createActivityLedger({ dir: tmp() })
    const yesterdayLate = T0 - 10 * 3600 - 10 * 60 // 前一天 23:50
    const record = (status: string, activity: string) => ({
      'kimi:k-1': { agent: 'kimi', session_id: 'k-1', project: '工作台修复', status, status_since: yesterdayLate, unread: false, activity: { line: activity, at: new Date(T0 * 1000).toISOString() } },
    }) as unknown as SessionStore
    ledger.observe(record('running', '跑整包'), yesterdayLate)
    ledger.observe(record('running', '修时间带'), T0)
    expect(ledger.current(T0 + 60)).toEqual([expect.objectContaining({ source: 'kimi', session_id: 'k-1', project: '工作台修复', start: yesterdayLate, end: T0 + 60, ongoing: true, activity: '修时间带' })])
    // 那一段记在开始那天的账里:今天这一页的 segments 里没有它,但「此刻开着」里有。
    await ledger.flush()
    expect(await ledger.day(DAY, T0 + 60)).toEqual([])
    ledger.observe(record('waiting', '修时间带'), T0 + 120)
    expect(ledger.current(T0 + 180)).toEqual([])
  })

  it('★ GET /activity/day 回包带 ongoing(「现在」一行用;不分查的是哪一天)', async () => {
    const ledger = createActivityLedger({ dir: tmp() })
    const nowSec = Math.floor(Date.now() / 1000)
    const service = createWorkbenchService({ now: () => nowSec, onSessions: (store, sec) => ledger.observe(store, sec) })
    service.applyEvent({ agent: 'kimi', session_id: 'k-9', project: '工作台修复', type: 'running', ts: nowSec, activity: { line: '跑整包', at: new Date(nowSec * 1000).toISOString() } } as never)
    const server = await startWorkbenchServer({ port: 0, service, tickIntervalMs: 0, activity: ledger })
    servers.push(server)
    const body = await (await fetch(`${server.url}/activity/day?date=2026-11-20`)).json() as { segments: unknown[], ongoing: { source: string, session_id: string, activity?: string }[] }
    expect(body.segments).toEqual([])
    expect(body.ongoing).toEqual([expect.objectContaining({ source: 'kimi', session_id: 'k-9', activity: '跑整包' })])
  })

  it('来源表就是这四家(2026-12-04 接 Gemini 反重力:加一个字)', () => {
    expect([...ACTIVITY_SESSION_SOURCES].sort()).toEqual(['claude', 'codex', 'gemini', 'kimi'])
  })
})

/* ─────────────── ② GET /collab/runs?date= ─────────────── */

async function serve() {
  const dir = tmp()
  let n = 0
  const nowSec = Math.floor(Date.now() / 1000)
  const tasks = createTasksService({ file: join(dir, 'tasks.json'), now: () => nowSec, newId: () => `t-${++n}` })
  const jobLog = createJobLog({ file: join(dir, 'jobs.jsonl'), now: () => new Date(nowSec * 1000) })
  const server = await startWorkbenchServer({
    port: 0,
    service: createWorkbenchService({ now: () => nowSec }),
    tickIntervalMs: 0,
    tasks,
    jobLog,
    personalTokens: createPersonalTokens({ file: join(dir, 'pat.json') }),
    collabWorkdir: async () => join(dir, 'work'),
  })
  servers.push(server)
  return { url: server.url, jobLog }
}

async function post(url: string, path: string, body: unknown) {
  const res = await fetch(`${url}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  return { status: res.status, body: await res.json() as Record<string, unknown> }
}

async function runsOf(url: string, query: string): Promise<{ status: number, runs: RunSegment[] }> {
  const res = await fetch(`${url}/collab/runs${query}`)
  const body = await res.json() as { runs?: RunSegment[] }
  return { status: res.status, runs: body.runs ?? [] }
}

async function makeTask(url: string, title: string): Promise<string> {
  const made = await post(url, '/task/create', { title, status: 'todo' })
  expect(made.status).toBe(200)
  return String(made.body.id)
}

describe('GET /collab/runs?date= —— 那一天开工的派活(含已收场的卡)', () => {
  it('★ 今天:办完收场的那段也在;昨天开工的不在;翻到昨天只有昨天的;老读法照旧', async () => {
    const { url, jobLog } = await serve()
    const now = new Date()
    const dayStart = Math.floor(new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() / 1000)
    const iso = (sec: number): string => new Date(sec * 1000).toISOString()
    const today = localDayOf(new Date(dayStart * 1000))
    const yesterday = localDayOf(new Date((dayStart - 3600) * 1000))

    // 今天派出、今天办完收场的卡(done):不带参数那一读里没有它。
    const doneId = await makeTask(url, '今天办完的')
    expect((await post(url, '/task/move', { id: doneId, status: 'doing' })).status).toBe(200)
    expect((await post(url, '/task/move', { id: doneId, status: 'done' })).status).toBe(200)
    jobLog.append({ job: doneId, step: 'assigned', family: 'kimi', at: iso(dayStart + 1) })
    jobLog.append({ job: doneId, step: 'replied', family: 'kimi', at: iso(dayStart + 2) })
    // 昨天派出、昨天交回、卡还没收(未结)。
    const oldId = await makeTask(url, '昨天的活')
    jobLog.append({ job: oldId, step: 'assigned', family: 'codex', at: iso(dayStart - 3600) })
    jobLog.append({ job: oldId, step: 'replied', family: 'codex', at: iso(dayStart - 3000) })
    // 今天开工、还在跑的。
    const liveId = await makeTask(url, '今天在跑的')
    jobLog.append({ job: liveId, step: 'assigned', family: 'claude', at: iso(dayStart + 1) })
    jobLog.append({ job: liveId, step: 'started', family: 'claude', via: 'cli', pid: 4242, at: iso(dayStart + 1) })

    const got = await runsOf(url, `?date=${today}`)
    expect(got.status).toBe(200)
    expect(got.runs.map(one => one.task_id).sort()).toEqual([doneId, liveId].sort())
    expect(got.runs.find(one => one.task_id === doneId)).toMatchObject({ source: 'kimi', status: 'done' })

    expect((await runsOf(url, `?date=${yesterday}`)).runs.map(one => one.task_id)).toEqual([oldId])

    // 老读法:不带参数 = 全部未结卡(收场的那张不在)。
    expect((await runsOf(url, '')).runs.map(one => one.task_id).sort()).toEqual([oldId, liveId].sort())
    expect((await runsOf(url, `?task_id=${doneId}`)).runs).toHaveLength(1)
  })

  it('日期写错了:400,不猜', async () => {
    const { url } = await serve()
    expect((await runsOf(url, '?date=昨天')).status).toBe(400)
    expect((await runsOf(url, '?date=2026-11-3')).status).toBe(400)
  })
})
