// @vitest-environment node
/**
 * 自媒体工作台的小账本(2026-11-29 第三回合):周 / 月目标、AI 工具充值记录、今日待办的手排顺序。
 *
 * 维护者原话整理:「今日待办 + 目标」那一格旁边一栏记周目标、月目标;新增「AI 工具使用成本」看板,
 * 手动记账(Codex / Claude / Kimi,记充值时间 + 金额,简单加记录即可);待办可上下拖动排序。
 * 三样都落盘在服务端(`~/.dsh/workbench/ops-desk.json`),换浏览器、重启、重切模板都不丢。
 * 做产品模板的 /state 一个字不多(只在非缺省模板下给 `desk`)。
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { WorkbenchLayout, WorkbenchState } from '../src/protocol.ts'
import type { WorkbenchServer } from '../src/server/http.ts'
import { startWorkbenchServer } from '../src/server/http.ts'
import { createDeskService } from '../src/server/opsDesk.ts'
import { createWorkbenchService } from '../src/server/service.ts'
import { createTemplateService } from '../src/server/templateStore.ts'
import { loadStarterLayoutTemplate } from './helpers/starterLayer.ts'

const OPS_TEMPLATE = await loadStarterLayoutTemplate()
const started: WorkbenchServer[] = []
const dirs: string[] = []

afterEach(async () => {
  while (started.length) await started.pop()?.close()
  while (dirs.length) rmSync(dirs.pop() as string, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
})

function tmp(): string {
  const dir = mkdtempSync(join(tmpdir(), 'wb-desk-'))
  dirs.push(dir)
  return dir
}

function service(file = join(tmp(), 'ops-desk.json')) {
  let n = 0
  return { file, desk: createDeskService({ file, newId: () => `c-${++n}`, now: () => new Date('2026-11-29T06:00:00Z') }) }
}

describe('小账本(服务层)', () => {
  it('第一次读:目标空着、一条记录都没有、没有手排顺序', async () => {
    // 第六回合(2026-11-30)起 view() 顺手带余额汇总(电脑本机月份;这个实例的「现在」是 11-29)。
    // 第七回合起还带「魅力值」那一档(空的;它自己的样子在 server-fitness-20261130 里钉)。
    const { fitness, ...rest } = await service().desk.view()
    expect(rest).toEqual({
      goals: { week: '', month: '' }, cost: [], today_order: [],
      summary: { balance: 0, month: '2026-11', month_topup: 0, month_spend: 0 },
    })
    expect(fitness?.records).toEqual([])
  })

  it('周 / 月目标各存各的:只给一样就只改那一样', async () => {
    const { desk } = service()
    await desk.setGoals({ week: '本周发 3 条图文' })
    await desk.setGoals({ month: '回响实验室涨粉 500' })
    expect((await desk.view()).goals).toEqual({ week: '本周发 3 条图文', month: '回响实验室涨粉 500' })
  })

  it('记一笔充值:工具 / 金额 / 日期;新的在前;删得掉', async () => {
    const { desk } = service()
    await desk.addCost({ tool: 'Codex', amount: 140, at: '2026-11-01' })
    const kimi = await desk.addCost({ tool: 'Kimi', amount: 49.9, at: '2026-11-20' })
    expect(kimi).toMatchObject({ id: 'c-2', tool: 'Kimi', amount: 49.9, at: '2026-11-20' })
    expect((await desk.view()).cost.map(one => one.tool)).toEqual(['Kimi', 'Codex'])
    expect(await desk.removeCost('c-1')).toBe(true)
    expect(await desk.removeCost('c-1')).toBe(false)
    expect((await desk.view()).cost.map(one => one.id)).toEqual(['c-2'])
  })

  it('手排顺序整组替换、去重', async () => {
    const { desk } = service()
    expect(await desk.setTodayOrder(['b', 'a', 'b'])).toEqual(['b', 'a'])
    expect((await desk.view()).today_order).toEqual(['b', 'a'])
  })

  it('落盘:换一个实例读得回来;文件写坏了按空的兜底,不抛', async () => {
    const { file, desk } = service()
    await desk.setGoals({ week: '周目标' })
    await desk.addCost({ tool: 'Claude', amount: 100, at: '2026-11-28' })
    const again = createDeskService({ file })
    expect((await again.view()).goals.week).toBe('周目标')
    expect((await again.view()).cost).toHaveLength(1)
    writeFileSync(file, '{ 坏了', 'utf8')
    const { fitness: brokenFitness, ...broken } = await createDeskService({ file, now: () => new Date('2026-11-29T06:00:00Z') }).view()
    expect(brokenFitness?.records).toEqual([])
    expect(broken).toEqual({
      goals: { week: '', month: '' }, cost: [], today_order: [],
      summary: { balance: 0, month: '2026-11', month_topup: 0, month_spend: 0 },
    })
  })
})

async function serve(templateId: 'ops' | 'product') {
  const dir = tmp()
  let saved: WorkbenchLayout | undefined = { modules: [], butler: { corner: 'br', min: false } }
  const template = createTemplateService({
    file: join(dir, 'template.json'),
    backupsDir: join(dir, 'backups'),
    readLayout: () => Promise.resolve(saved),
    writeLayout: (next) => { saved = next; return Promise.resolve() },
    templates: () => [OPS_TEMPLATE],
  })
  await template.load()
  if (templateId === 'ops') await template.apply('ops')
  const server = await startWorkbenchServer({
    port: 0,
    service: createWorkbenchService(),
    tickIntervalMs: 0,
    template,
    desk: service(join(dir, 'ops-desk.json')).desk,
  })
  started.push(server)
  return server.url
}

async function post(url: string, path: string, body: unknown) {
  const res = await fetch(`${url}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  return { status: res.status, body: await res.json() as Record<string, unknown> }
}

async function state(url: string): Promise<WorkbenchState> {
  return await (await fetch(`${url}/state`)).json() as WorkbenchState
}

describe('路由与 /state.desk', () => {
  it('★ 自媒体模板:写目标、记一笔、排顺序,/state.desk 跟着变', async () => {
    const url = await serve('ops')
    expect((await post(url, '/desk/goals', { week: '本周 3 条' })).status).toBe(200)
    const added = await post(url, '/desk/cost/add', { tool: 'Claude', amount: 100, at: '2026-11-28' })
    expect(added.status).toBe(200)
    expect((await post(url, '/desk/order', { ids: ['t-2', 't-1'] })).status).toBe(200)
    const desk = (await state(url)).desk
    expect(desk?.goals.week).toBe('本周 3 条')
    expect(desk?.cost.map(one => [one.tool, one.amount, one.at])).toEqual([['Claude', 100, '2026-11-28']])
    expect(desk?.today_order).toEqual(['t-2', 't-1'])
    const id = String((added.body.record as { id: string }).id)
    expect((await post(url, '/desk/cost/remove', { id })).body.ok).toBe(true)
    expect((await state(url)).desk?.cost).toEqual([])
  })

  it('不收认不出的工具、不是正数的金额、不像日期的日期(400,一个字都不写)', async () => {
    const url = await serve('ops')
    expect((await post(url, '/desk/cost/add', { tool: 'Gemini', amount: 10 })).status).toBe(400)
    expect((await post(url, '/desk/cost/add', { tool: 'Kimi', amount: 0 })).status).toBe(400)
    expect((await post(url, '/desk/cost/add', { tool: 'Kimi', amount: 'abc' })).status).toBe(400)
    expect((await post(url, '/desk/cost/add', { tool: 'Kimi', amount: 10, at: '11/28' })).status).toBe(400)
    expect((await post(url, '/desk/goals', {})).status).toBe(400)
    expect((await state(url)).desk?.cost).toEqual([])
  })

  it('不给日期就记今天(电脑本机那一天)', async () => {
    const url = await serve('ops')
    const added = await post(url, '/desk/cost/add', { tool: 'Codex', amount: 20 })
    expect(String((added.body.record as { at: string }).at)).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('做产品模板:/state 里没有 desk(一个字不多)', async () => {
    const url = await serve('product')
    expect((await state(url))).not.toHaveProperty('desk')
  })
})
