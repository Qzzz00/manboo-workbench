// @vitest-environment node
/**
 * 第六回合(2026-11-30):「AI 工具成本」改成「账户余额」—— 一个总钱袋,余额 = 累计充值 − 累计支出。
 *
 * 维护者拍板三条:一个总钱袋;充值、支出都手动记(不靠自动摊算);看板 = 余额大数字 + 流水。手机(安卓「事务官」App)
 * 记一笔,电脑上直接显示 —— 已配对手机本来就带设备令牌,8791 那道 trusted 门对它天然放行,**门禁一行不动**。
 *
 * - 流水分「充值 / 支出」(`kind: 'topup' | 'spend'`);落盘 version 1 → 2:旧记录没有 kind 一律按充值读
 *   (迁移 = 读的时候补默认;只读不写,下一次写才按新版落盘);
 * - 工具多一项「其他」(支出可能花在三家之外的 AI 工具上);
 * - `POST /desk/cost/add` 收 `kind`(缺省 topup,兼容老调用方),认不出 400、一个字不写;
 * - `/state.desk.summary`:余额、本月充值、本月支出(电脑本机月份)。手机直接显示它,不自己再算一遍 ——
 *   余额只在一处算(`src/deskBalance.ts`),电脑看板用的也是这三个函数。
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { DeskCostRecord, WorkbenchLayout, WorkbenchState } from '../src/protocol.ts'
import { DESK_COST_KINDS, DESK_COST_TOOLS } from '../src/protocol.ts'
import { deskBalance, deskMonthSpend, deskMonthTopup, deskSummaryOf } from '../src/deskBalance.ts'
import type { WorkbenchServer } from '../src/server/http.ts'
import { startWorkbenchServer } from '../src/server/http.ts'
import { createDeskService, type DeskService } from '../src/server/opsDesk.ts'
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
  const dir = mkdtempSync(join(tmpdir(), 'wb-desk-balance-'))
  dirs.push(dir)
  return dir
}

/** 电脑本机 2026-11-30 中午(本机时区)。 */
const NOV_30 = (): Date => new Date(2026, 10, 30, 12)

/** 第三回合那份老文件:3 笔,都没有 kind(她 11-29 记的 Codex 133 / Claude 133 / Kimi 799)。 */
const V1 = {
  version: 1,
  goals: { week: '本周 3 条', month: '' },
  cost: [
    { id: 'c-k', tool: 'Kimi', amount: 799, at: '2026-11-29', created_at: '2026-11-29T03:00:00.000Z' },
    { id: 'c-c', tool: 'Claude', amount: 133, at: '2026-11-29', created_at: '2026-11-29T02:00:00.000Z' },
    { id: 'c-x', tool: 'Codex', amount: 133, at: '2026-11-29', created_at: '2026-11-29T01:00:00.000Z' },
  ],
  today_order: ['t-1'],
}

function oldFile(extra: unknown[] = []): string {
  const file = join(tmp(), 'ops-desk.json')
  writeFileSync(file, `${JSON.stringify({ ...V1, cost: [...extra, ...V1.cost] }, null, 2)}\n`)
  return file
}

function rec(id: string, kind: DeskCostRecord['kind'], tool: DeskCostRecord['tool'], amount: number, at: string): DeskCostRecord {
  return { id, kind, tool, amount, at, created_at: `${at}T00:00:00.000Z` }
}

describe('迁移:旧记录没有 kind 一律按充值读', () => {
  it('★ 老文件三笔读出来都是充值,余额 = 1065 − 0 = 1065', async () => {
    const desk = createDeskService({ file: oldFile(), now: NOV_30 })
    const view = await desk.view()
    expect(view.cost.map(one => [one.tool, one.kind, one.amount])).toEqual([['Kimi', 'topup', 799], ['Claude', 'topup', 133], ['Codex', 'topup', 133]])
    expect(view.summary).toEqual({ balance: 1065, month: '2026-11', month_topup: 1065, month_spend: 0 })
    // 别的两样一个字不动。
    expect(view.goals.week).toBe('本周 3 条')
    expect(view.today_order).toEqual(['t-1'])
  })

  // 2026-11-30 第七回合:小账本落盘 version 2 → 3(多 fitness 一档),版本号断言跟着走。
  it('只读不写:读一遍文件一个字节不变;下一次写才按 version 3 落盘、每笔带上 kind', async () => {
    const file = oldFile()
    const before = readFileSync(file, 'utf8')
    let n = 0
    const desk = createDeskService({ file, now: NOV_30, newId: () => `n-${++n}` })
    await desk.view()
    expect(readFileSync(file, 'utf8')).toBe(before)
    await desk.addCost({ kind: 'spend', tool: '其他', amount: 20, at: '2026-11-30' })
    const saved = JSON.parse(readFileSync(file, 'utf8')) as { version: number, cost: { id: string, kind: string }[], goals: { week: string } }
    expect(saved.version).toBe(3)
    expect(saved.cost.map(one => [one.id, one.kind])).toEqual([['n-1', 'spend'], ['c-k', 'topup'], ['c-c', 'topup'], ['c-x', 'topup']])
    expect(saved.goals.week).toBe('本周 3 条')
    expect((await desk.view()).summary).toEqual({ balance: 1045, month: '2026-11', month_topup: 1065, month_spend: 20 })
  })

  it('认不出的 kind:那一笔不算进来(不按充值硬算进余额)', async () => {
    const desk = createDeskService({ file: oldFile([{ id: 'c-r', kind: 'refund', tool: 'Kimi', amount: 50, at: '2026-11-29', created_at: '2026-11-29T04:00:00.000Z' }]), now: NOV_30 })
    const view = await desk.view()
    expect(view.cost.map(one => one.id)).toEqual(['c-k', 'c-c', 'c-x'])
    expect(view.summary?.balance).toBe(1065)
  })

  it('不给 kind 记一笔 = 充值(服务层同样兼容老调用方)', async () => {
    const desk = createDeskService({ file: join(tmp(), 'ops-desk.json'), now: NOV_30 })
    const record = await desk.addCost({ tool: 'Codex', amount: 10, at: '2026-11-30' })
    expect(record.kind).toBe('topup')
  })
})

describe('余额 / 本月充值 / 本月支出(纯函数;电脑看板与 /state.desk.summary 同一处)', () => {
  const R = [
    rec('r4', 'spend', '其他', 30, '2026-10-20'),
    rec('r3', 'topup', 'Claude', 100, '2026-10-15'),
    rec('r2', 'spend', 'Kimi', 50, '2026-11-20'),
    rec('r1', 'topup', 'Codex', 300, '2026-11-01'),
  ]
  it('★ 余额 = 累计充值 − 累计支出(不分月份)', () => {
    expect(deskBalance(R)).toBe(320)
  })
  it('★ 本月按 at 的年月算(电脑本机月份由调用方给)', () => {
    expect(deskMonthTopup(R, '2026-11')).toBe(300)
    expect(deskMonthSpend(R, '2026-11')).toBe(50)
    expect(deskMonthTopup(R, '2026-10')).toBe(100)
    expect(deskMonthSpend(R, '2026-10')).toBe(30)
    expect(deskMonthTopup(R, '2026-12')).toBe(0)
  })
  it('分位收整:浮点加法的尾巴不上屏', () => {
    expect(deskBalance([rec('a', 'topup', 'Kimi', 0.1, '2026-11-01'), rec('b', 'topup', 'Kimi', 0.2, '2026-11-01')])).toBe(0.3)
  })
  it('花超了余额就是负数,照实给', () => {
    expect(deskBalance([rec('a', 'topup', 'Kimi', 10, '2026-11-01'), rec('b', 'spend', 'Kimi', 25, '2026-11-02')])).toBe(-15)
  })
  it('一笔都没有:全是 0', () => {
    expect(deskSummaryOf([], '2026-11')).toEqual({ balance: 0, month: '2026-11', month_topup: 0, month_spend: 0 })
  })
})

async function serve(opts: { remote?: string } = {}) {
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
  await template.apply('ops')
  let n = 0
  const desk: DeskService = createDeskService({ file: join(dir, 'ops-desk.json'), now: NOV_30, newId: () => `c-${++n}` })
  const server = await startWorkbenchServer({
    port: 0,
    service: createWorkbenchService(),
    tickIntervalMs: 0,
    template,
    desk,
    ...(opts.remote === undefined ? {} : { remoteAddress: () => opts.remote, isRemoteAllowed: () => true }),
  })
  started.push(server)
  return { url: server.url, desk }
}

async function post(url: string, path: string, body: unknown) {
  const res = await fetch(`${url}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  return { status: res.status, body: await res.json() as Record<string, unknown> }
}

async function state(url: string): Promise<WorkbenchState> {
  return await (await fetch(`${url}/state`)).json() as WorkbenchState
}

describe('路由 POST /desk/cost/add', () => {
  it('四项工具(Codex / Claude / Kimi / 其他)、两种类型(充值 / 支出)', () => {
    expect([...DESK_COST_TOOLS]).toEqual(['Codex', 'Claude', 'Kimi', '其他'])
    expect([...DESK_COST_KINDS]).toEqual(['topup', 'spend'])
  })

  it('★ 记一笔支出(工具「其他」)、一笔充值;/state.desk 带 summary,本月按电脑本机月份', async () => {
    const { url } = await serve()
    const spent = await post(url, '/desk/cost/add', { kind: 'spend', tool: '其他', amount: 12.5, at: '2026-11-30' })
    expect(spent.status).toBe(200)
    expect(spent.body.record).toMatchObject({ kind: 'spend', tool: '其他', amount: 12.5, at: '2026-11-30' })
    expect((await post(url, '/desk/cost/add', { kind: 'topup', tool: 'Codex', amount: 100, at: '2026-11-02' })).status).toBe(200)
    expect((await post(url, '/desk/cost/add', { kind: 'topup', tool: 'Kimi', amount: 40, at: '2026-10-31' })).status).toBe(200)
    const desk = (await state(url)).desk
    expect(desk?.cost.map(one => [one.kind, one.tool, one.amount])).toEqual([['topup', 'Kimi', 40], ['topup', 'Codex', 100], ['spend', '其他', 12.5]])
    expect(desk?.summary).toEqual({ balance: 127.5, month: '2026-11', month_topup: 100, month_spend: 12.5 })
  })

  it('不给 kind = 充值(老调用方照旧)', async () => {
    const { url } = await serve()
    const added = await post(url, '/desk/cost/add', { tool: 'Claude', amount: 30, at: '2026-11-30' })
    expect(added.status).toBe(200)
    expect((added.body.record as { kind: string }).kind).toBe('topup')
  })

  it('★ 类型认不出 / 工具认不出 / 金额不是正数:400,一个字不写', async () => {
    const { url, desk } = await serve()
    expect((await post(url, '/desk/cost/add', { kind: 'refund', tool: 'Kimi', amount: 10 })).status).toBe(400)
    expect((await post(url, '/desk/cost/add', { kind: 'spend', tool: 'Gemini', amount: 10 })).status).toBe(400)
    expect((await post(url, '/desk/cost/add', { kind: 'spend', tool: 'Kimi', amount: -5 })).status).toBe(400)
    expect((await post(url, '/desk/cost/add', { kind: 'spend', tool: 'Kimi', amount: 10, at: '11/30' })).status).toBe(400)
    expect((await desk.view()).cost).toEqual([])
  })

  it('★ 门禁一行没动:没令牌的非本机照旧 403「只能在本机记」,一个字不写', async () => {
    const { url, desk } = await serve({ remote: '192.168.1.20' })
    const res = await post(url, '/desk/cost/add', { kind: 'spend', tool: 'Kimi', amount: 5 })
    expect(res.status).toBe(403)
    expect(res.body.error).toBe('只能在本机记')
    expect((await post(url, '/desk/cost/remove', { id: 'c-1' })).status).toBe(403)
    expect((await desk.view()).cost).toEqual([])
  })
})
