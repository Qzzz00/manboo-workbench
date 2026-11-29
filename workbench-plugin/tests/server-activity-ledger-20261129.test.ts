// @vitest-environment node
/**
 * 会话活跃台账(2026-11-29 第四回合 A + D:协作区收编 + 项目时间带)。
 *
 * 维护者:一个人 + 多个 AI 工具,一个项目同时用 Kimi / Codex / Claude 分工;要看「各家此刻在干什么、今天为这个项目干了多久」。
 * 会话状态迁移原来只在内存,重启即丢。这一份钉台账:
 * - 进入「在干活」(running)记一条开始;干活期间每 5 分钟一次心跳;退出记结束;**重启后台账还在**;
 * - 没写结束的那段(进程中途没了)按**最后一次观察到的时刻**收尾,不编时长;
 * - 窗口型来源(ima)手动补一笔,带「手动」标记;按天读。
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { WorkbenchEvent } from '../src/protocol.ts'
import { createActivityLedger, foldSegments } from '../src/server/activityLedger.ts'
import { createWorkbenchService } from '../src/server/service.ts'
import { startWorkbenchServer, type WorkbenchServer } from '../src/server/http.ts'
import { localDayOf } from '../src/todayTodos.ts'

const dirs: string[] = []
const servers: WorkbenchServer[] = []
afterEach(async () => {
  while (servers.length) await servers.pop()?.close()
  while (dirs.length) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

/** 本机日历上的 2026-11-29 10:00(不管跑用例的机器在哪个时区)。 */
const T0 = Math.floor(new Date(2026, 10, 29, 10, 0).getTime() / 1000)
const DAY = localDayOf(new Date(T0 * 1000))

function tmp(): string {
  const dir = mkdtempSync(join(tmpdir(), 'wb-activity-'))
  dirs.push(dir)
  return dir
}

function event(over: Partial<WorkbenchEvent> & { type: WorkbenchEvent['type'], ts: number }): WorkbenchEvent {
  return { agent: 'claude', session_id: 's-1', project: '回响实验室', ...over } as WorkbenchEvent
}

describe('台账(会话进出「在干活」)', () => {
  it('★ 进入在干活 → 一条开始;每 5 分钟一次心跳;退出 → 那条有了结束时刻', async () => {
    let now = T0
    const dir = tmp()
    const ledger = createActivityLedger({ dir })
    const service = createWorkbenchService({ now: () => now, onSessions: (store, sec) => ledger.observe(store, sec) })
    service.applyEvent(event({ type: 'running', ts: T0, activity: { line: '做第三期封面', at: new Date(T0 * 1000).toISOString() } } as never))
    now = T0 + 6 * 60
    service.tick()
    now = T0 + 20 * 60
    service.applyEvent(event({ type: 'waiting', ts: T0 + 20 * 60 }))
    await ledger.flush()
    const segments = await ledger.day(DAY, now)
    expect(segments).toHaveLength(1)
    expect(segments[0]).toMatchObject({ source: 'claude', session_id: 's-1', project: '回响实验室', start: T0, end: T0 + 20 * 60, ongoing: false, activity: '做第三期封面' })
  })

  it('★ 重启后还在;中途没了的那段按最后一次观察到的时刻收尾(不编时长)', async () => {
    let now = T0
    const dir = tmp()
    const ledger = createActivityLedger({ dir })
    const service = createWorkbenchService({ now: () => now, onSessions: (store, sec) => ledger.observe(store, sec) })
    service.applyEvent(event({ agent: 'codex', session_id: 'c-1', type: 'running', ts: T0 }))
    now = T0 + 11 * 60
    service.tick()
    await ledger.flush()
    // 进程没了:换一个实例读同一个目录。
    const again = createActivityLedger({ dir })
    const segments = await again.day(DAY, T0 + 3 * 3600)
    expect(segments).toHaveLength(1)
    expect(segments[0]).toMatchObject({ source: 'codex', start: T0, ongoing: false })
    // 最后一次观察到它在干活是 11 分钟那一拍(心跳),就收在那儿。
    expect(segments[0]?.end).toBe(T0 + 11 * 60)
  })

  it('还在干活的那段画到「现在」', async () => {
    const dir = tmp()
    const ledger = createActivityLedger({ dir })
    const service = createWorkbenchService({ now: () => T0, onSessions: (store, sec) => ledger.observe(store, sec) })
    service.applyEvent(event({ agent: 'kimi', session_id: 'k-1', type: 'running', ts: T0 }))
    await ledger.flush()
    const segments = await ledger.day(DAY, T0 + 90)
    expect(segments[0]).toMatchObject({ source: 'kimi', ongoing: true, end: T0 + 90 })
  })

  it('★ ima 手动补一笔:带「手动」标记,按天读得到,重启还在', async () => {
    const dir = tmp()
    const ledger = createActivityLedger({ dir })
    await ledger.addManual({ source: 'ima', project: '一地金毛', start: T0, end: T0 + 1800, activity: '整理拍摄素材' })
    const segments = await createActivityLedger({ dir }).day(DAY, T0 + 3600)
    expect(segments).toEqual([expect.objectContaining({ source: 'ima', project: '一地金毛', start: T0, end: T0 + 1800, manual: true, activity: '整理拍摄素材' })])
  })

  it('没有台账的日子:如实空着', async () => {
    expect(await createActivityLedger({ dir: tmp() }).day('2026-11-20', T0)).toEqual([])
  })

  it('折叠是纯函数:认不出的行跳过', () => {
    expect(foldSegments(['{坏了', JSON.stringify({ t: 'manual', key: 'm', source: 'ima', project: 'x', start: 1, end: 2, activity: 'a' })], 10, new Set())).toHaveLength(1)
  })
})

describe('路由', () => {
  async function serve() {
    const ledger = createActivityLedger({ dir: tmp() })
    const server = await startWorkbenchServer({ port: 0, service: createWorkbenchService({ now: () => T0 }), tickIntervalMs: 0, activity: ledger })
    servers.push(server)
    return server.url
  }
  const post = async (url: string, path: string, body: unknown) => {
    const res = await fetch(`${url}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    return { status: res.status, body: await res.json() as Record<string, unknown> }
  }

  it('★ POST /activity/manual:来源 ima、缺省 30 分钟;GET /activity/day 读回来', async () => {
    const url = await serve()
    const added = await post(url, '/activity/manual', { source: 'ima', project: '回响实验室', start: T0, activity: '查资料' })
    expect(added.status).toBe(200)
    const day = await (await fetch(`${url}/activity/day?date=${DAY}`)).json() as { segments: { end: number, manual?: boolean }[] }
    expect(day.segments).toEqual([expect.objectContaining({ end: T0 + 1800, manual: true })])
  })

  it('不收认不出的来源、空的那一句、倒着的起止(400)', async () => {
    const url = await serve()
    expect((await post(url, '/activity/manual', { source: 'claude', project: 'x', start: T0, activity: 'a' })).status).toBe(400)
    expect((await post(url, '/activity/manual', { source: 'ima', project: 'x', start: T0, activity: ' ' })).status).toBe(400)
    expect((await post(url, '/activity/manual', { source: 'ima', project: 'x', start: T0, end: T0 - 60, activity: 'a' })).status).toBe(400)
  })
})
