// @vitest-environment node
/**
 * 第七回合(2026-11-30):「魅力值」健身小组件 —— 服务端那一半。
 *
 * 维护者拍板三条:简单打卡(每次只记「部位 + 时长」,备注可选);建议全部从记录用本地规则推导(不调模型);
 * 手机也要(小米「事务官」App 打卡,与第六回合记账同一套机制:配对手机 = trusted,门禁一行不动)。
 *
 * - 小账本 `ops-desk.json` 多一档 `fitness`(records / plan / goals);落盘 version 2 → 3,旧文件没有这档按空的读,不报错,
 *   只读不写 —— 下一次写才按 version 3 落盘;
 * - `POST /desk/fitness/add | remove | plan | goals`:参数不对 400、一个字不写;删不存在回 ok:false(同 cost);
 * - `/state.desk.fitness` 随 desk 一起走(只在非缺省模板下给),带 `summary`(连续天数、本周练过几天、本周七格、
 *   今天该练、部位提醒)—— 手机原样显示;规则只在 src/fitnessRules.ts 一处,电脑小组件用的也是它。
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { WorkbenchLayout, WorkbenchState } from '../src/protocol.ts'
import { FITNESS_PARTS, FITNESS_WEEKDAYS } from '../src/protocol.ts'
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
  const dir = mkdtempSync(join(tmpdir(), 'wb-fitness-'))
  dirs.push(dir)
  return dir
}

/** 电脑本机 2026-12-03(星期四)中午。那一周是 11-30(一)到 12-06(日)。 */
const THU = (): Date => new Date(2026, 11, 3, 12)
const EMPTY_PLAN = { mon: '', tue: '', wed: '', thu: '', fri: '', sat: '', sun: '' }

/** 第六回合那份文件(version 2,只有记账):没有 fitness 这一档。 */
const V2 = {
  version: 2,
  goals: { week: '本周 3 条', month: '' },
  cost: [{ id: 'c-k', kind: 'topup', tool: 'Kimi', amount: 799, at: '2026-11-29', created_at: '2026-11-29T03:00:00.000Z' }],
  today_order: ['t-1'],
}

function v2File(): string {
  const file = join(tmp(), 'ops-desk.json')
  writeFileSync(file, `${JSON.stringify(V2, null, 2)}\n`)
  return file
}

function service(file = join(tmp(), 'ops-desk.json')) {
  let n = 0
  return { file, desk: createDeskService({ file, now: THU, newId: () => `f-${++n}` }) }
}

describe('迁移:旧文件没有 fitness 这一档按空的读', () => {
  it('★ version 2 的老文件:fitness 是空的(没有记录、一周全是休息、目标空着),记账与别的几样原样', async () => {
    const desk = createDeskService({ file: v2File(), now: THU })
    const view = await desk.view()
    expect(view.fitness?.records).toEqual([])
    expect(view.fitness?.plan).toEqual(EMPTY_PLAN)
    expect(view.fitness?.goals).toEqual({ week_text: '', month_text: '' })
    expect(view.cost.map(one => one.id)).toEqual(['c-k'])
    expect(view.goals.week).toBe('本周 3 条')
  })

  it('只读不写:读一遍文件一个字节不变;下一次写才按 version 3 落盘,记账原样带过去', async () => {
    const file = v2File()
    const before = readFileSync(file, 'utf8')
    const desk = createDeskService({ file, now: THU, newId: () => 'f-1' })
    await desk.view()
    expect(readFileSync(file, 'utf8')).toBe(before)
    await desk.addFitness({ part: '胸', minutes: 45, at: '2026-12-03' })
    const saved = JSON.parse(readFileSync(file, 'utf8')) as { version: number, cost: unknown[], fitness: { records: { id: string, part: string }[] } }
    expect(saved.version).toBe(3)
    expect(saved.cost).toHaveLength(1)
    expect(saved.fitness.records.map(one => [one.id, one.part])).toEqual([['f-1', '胸']])
  })

  it('写坏的那几格各按空的兜底:认不出的部位那一笔不读、计划里认不出的值当休息、次数不是正整数当没定', async () => {
    const file = join(tmp(), 'ops-desk.json')
    writeFileSync(file, JSON.stringify({
      version: 3,
      goals: { week: '', month: '' }, cost: [], today_order: [],
      fitness: {
        records: [
          { id: 'ok', part: '腿', at: '2026-12-01', created_at: '2026-12-01T10:00:00.000Z' },
          { id: 'bad', part: '屁股', at: '2026-12-01', created_at: '2026-12-01T10:00:00.000Z' },
        ],
        plan: { mon: '胸', tue: '瑜伽', wed: 3 },
        goals: { week_count: 2.5, week_text: '练 4 次', month_text: 7 },
      },
    }))
    const view = await createDeskService({ file, now: THU }).view()
    expect(view.fitness?.records.map(one => one.id)).toEqual(['ok'])
    expect(view.fitness?.plan).toEqual({ ...EMPTY_PLAN, mon: '胸' })
    expect(view.fitness?.goals).toEqual({ week_text: '练 4 次', month_text: '' })
  })
})

describe('服务层', () => {
  it('★ 打卡:部位 / 时长 / 备注 / 日期;新的在前;删得掉,删不存在回 false', async () => {
    const { desk } = service()
    await desk.addFitness({ part: '背', at: '2026-12-02' })
    const leg = await desk.addFitness({ part: '腿', minutes: 50, note: '深蹲 5×5', at: '2026-12-03' })
    expect(leg).toMatchObject({ id: 'f-2', part: '腿', minutes: 50, note: '深蹲 5×5', at: '2026-12-03' })
    expect((await desk.view()).fitness?.records.map(one => one.part)).toEqual(['腿', '背'])
    expect(await desk.removeFitness('f-1')).toBe(true)
    expect(await desk.removeFitness('f-1')).toBe(false)
    expect((await desk.view()).fitness?.records.map(one => one.id)).toEqual(['f-2'])
  })

  it('★ 周计划给哪天改哪天;周目标只给一样就只改那一样,次数给 null 是清掉', async () => {
    const { desk } = service()
    await desk.setFitnessPlan({ mon: '胸', thu: '腿' })
    await desk.setFitnessPlan({ thu: '' })
    expect((await desk.view()).fitness?.plan).toEqual({ ...EMPTY_PLAN, mon: '胸' })
    await desk.setFitnessGoals({ week_count: 4 })
    await desk.setFitnessGoals({ month_text: '体脂到 18%' })
    expect((await desk.view()).fitness?.goals).toEqual({ week_count: 4, week_text: '', month_text: '体脂到 18%' })
    await desk.setFitnessGoals({ week_count: null })
    expect((await desk.view()).fitness?.goals).toEqual({ week_text: '', month_text: '体脂到 18%' })
  })

  it('★ view() 带 summary(今天按电脑本机日期):连续天数、本周练过几天、本周七格、今天该练、部位提醒', async () => {
    const { desk } = service()
    await desk.setFitnessPlan({ thu: '肩' })
    for (const [part, at] of [['腿', '2026-11-26'], ['胸', '2026-12-01'], ['背', '2026-12-02'], ['胸', '2026-12-03']] as const) {
      await desk.addFitness({ part, at })
    }
    expect((await desk.view()).fitness?.summary).toEqual({
      today: '2026-12-03',
      today_weekday: 'thu',
      streak: 3,
      week_done: 3,
      week_days: [false, true, true, true, false, false, false],
      today_plan: '肩',
      reminder: { part: '腿', days: 7 },
    })
  })
})

async function serve(opts: { template?: 'ops' | 'product', remote?: string } = {}) {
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
  if ((opts.template ?? 'ops') === 'ops') await template.apply('ops')
  let n = 0
  const desk: DeskService = createDeskService({ file: join(dir, 'ops-desk.json'), now: THU, newId: () => `f-${++n}` })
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

describe('路由 /desk/fitness/*', () => {
  it('部位固定词表七项;一周七天从周一起', () => {
    expect([...FITNESS_PARTS]).toEqual(['胸', '背', '腿', '肩', '手臂', '核心', '有氧'])
    expect([...FITNESS_WEEKDAYS]).toEqual(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'])
  })

  it('★ 打卡、排计划、定目标,/state.desk.fitness 跟着变;不给日期记今天(电脑本机那一天)', async () => {
    const { url } = await serve()
    const added = await post(url, '/desk/fitness/add', { part: '胸', minutes: 40, note: '卧推' })
    expect(added.status).toBe(200)
    expect(added.body.record).toMatchObject({ part: '胸', minutes: 40, note: '卧推' })
    expect(String((added.body.record as { at: string }).at)).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect((await post(url, '/desk/fitness/plan', { mon: '背', sun: '' })).status).toBe(200)
    expect((await post(url, '/desk/fitness/goals', { week_count: 4, week_text: '练满 4 次' })).status).toBe(200)
    const fitness = (await state(url)).desk?.fitness
    expect(fitness?.records.map(one => one.part)).toEqual(['胸'])
    expect(fitness?.plan.mon).toBe('背')
    expect(fitness?.goals).toEqual({ week_count: 4, week_text: '练满 4 次', month_text: '' })
    expect(fitness?.summary?.today).toBe('2026-12-03')
  })

  it('★ 参数不对 400,一个字不写:部位不在词表、时长不是正整数、备注超 200 字、日期不像日期', async () => {
    const { url, desk } = await serve()
    for (const body of [
      { part: '屁股' },
      { part: '胸', minutes: 0 },
      { part: '胸', minutes: 12.5 },
      { part: '胸', minutes: '30' },
      { part: '胸', note: 'x'.repeat(201) },
      { part: '胸', at: '12/03' },
    ]) {
      expect((await post(url, '/desk/fitness/add', body)).status, JSON.stringify(body)).toBe(400)
    }
    expect((await desk.view()).fitness?.records).toEqual([])
  })

  it('★ 计划的值只认部位词或空字符串、至少给一天;目标至少给一样、次数是正整数或 null —— 不对 400', async () => {
    const { url, desk } = await serve()
    expect((await post(url, '/desk/fitness/plan', { mon: '瑜伽' })).status).toBe(400)
    expect((await post(url, '/desk/fitness/plan', {})).status).toBe(400)
    expect((await post(url, '/desk/fitness/goals', {})).status).toBe(400)
    expect((await post(url, '/desk/fitness/goals', { week_count: 0 })).status).toBe(400)
    expect((await post(url, '/desk/fitness/goals', { week_text: 'x'.repeat(2001) })).status).toBe(400)
    const view = (await desk.view()).fitness
    expect(view?.plan).toEqual(EMPTY_PLAN)
    expect(view?.goals).toEqual({ week_text: '', month_text: '' })
  })

  it('删不存在的那一笔:200 + ok:false(同 cost)', async () => {
    const { url } = await serve()
    const res = await post(url, '/desk/fitness/remove', { id: 'nope' })
    expect(res.status).toBe(200)
    expect(res.body.ok).toBe(false)
  })

  it('★ 门禁同款、一行没动:没令牌的非本机 403「只能在本机记」,一个字不写', async () => {
    const { url, desk } = await serve({ remote: '192.168.1.20' })
    const res = await post(url, '/desk/fitness/add', { part: '胸' })
    expect(res.status).toBe(403)
    expect(res.body.error).toBe('只能在本机记')
    expect((await desk.view()).fitness?.records).toEqual([])
  })

  it('做产品模板:/state 里没有 desk(魅力值一个字不多)', async () => {
    const { url } = await serve({ template: 'product' })
    expect(await state(url)).not.toHaveProperty('desk')
  })
})
