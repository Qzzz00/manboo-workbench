/**
 * 「魅力值」小组件(2026-11-30 第七回合;模块 id `fitness`,只进自媒体模板)。
 *
 * 自上而下:a 连续打卡大数字 + 「今天该练 / 部位提醒」那一行;b 本周七格(练过的打勾,今天高亮);c 本周进度;
 * d 打卡表单(部位、时长、备注、日期默认今天);e 周计划(七天各一个下拉,改即存);f 周目标次数 + 周目标 + 月目标三行;
 * g 流水(日期、部位、时长、备注、删除)。Mono 黑白红,不引新色。写走 /desk/fitness/*。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { FitnessRecord, FitnessView } from '../src/protocol.ts'
import { FITNESS_PARTS } from '../src/protocol.ts'
import { FitnessModule } from '../src/client/FitnessModule.tsx'
import { FITNESS_COPY } from '../src/client/fitnessModel.ts'

afterEach(cleanup)

const BASE = 'http://127.0.0.1:8791'
/** 本机 2026-12-03(周四)中午;那一周 11-30(一)到 12-06(日)。 */
const NOW = new Date(2026, 11, 3, 12).toISOString()
const BOX = { id: 'fitness', title: '魅力值', basisPct: 26, dragging: false, onResizeStart: () => {}, onResizeMove: () => {}, onResizeEnd: () => {} }
const EMPTY_PLAN = { mon: '', tue: '', wed: '', thu: '', fri: '', sat: '', sun: '' } as const

function rec(id: string, part: FitnessRecord['part'], at: string, extra: Partial<FitnessRecord> = {}): FitnessRecord {
  return { id, part, at, created_at: `${at}T10:00:00.000Z`, ...extra }
}

const RECORDS: FitnessRecord[] = [
  rec('f3', '胸', '2026-12-02', { minutes: 45, note: '卧推 4 组' }),
  rec('f2', '背', '2026-12-01'),
  rec('f1', '腿', '2026-11-26', { minutes: 50 }),
]

function view(over: Partial<FitnessView> = {}): FitnessView {
  return { records: RECORDS, plan: { ...EMPTY_PLAN }, goals: { week_text: '', month_text: '' }, ...over }
}

// null = 老服务端没有这一档(传 undefined 会撞上默认值,拿不到「缺席」)。
function paint(fitness: FitnessView | null = view()) {
  const calls: { url: string, body: Record<string, unknown> }[] = []
  const impl = (async (url: string, init?: RequestInit) => {
    calls.push({ url: String(url), body: JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown> })
    return { ok: true, status: 200, json: async () => ({ ok: true }) } as unknown as Response
  }) as unknown as typeof fetch
  render(<FitnessModule box={BOX} header={<h3 id="fit">魅力值</h3>} headingId="fit" baseUrl={BASE} fetchImpl={impl} fitness={fitness === null ? undefined : fitness} now={NOW} />)
  return calls
}

const sent = (calls: { url: string, body: Record<string, unknown> }[], path: string) => calls.find(call => call.url.endsWith(path))?.body

describe('a 连续打卡与提示那一行', () => {
  it('★ 连续打卡大数字(今天还没打卡,从昨天往前数:12-02、12-01 → 2 天)', () => {
    paint()
    expect(within(screen.getByRole('group', { name: FITNESS_COPY.streak })).getByText('2')).toBeInTheDocument()
  })

  it('★ 今天计划里排了部位:先说「今天该练」', () => {
    paint(view({ plan: { ...EMPTY_PLAN, thu: '肩' } }))
    expect(screen.getByText('今天该练：肩')).toBeInTheDocument()
  })

  it('★ 今天没排:说部位提醒(腿 11-26 之后没练,7 天)', () => {
    paint()
    expect(screen.getByText('腿已经 7 天没练了，建议今天安排')).toBeInTheDocument()
  })

  it('★ 一笔都没有:如实说「还没有训练记录」,连续 0 天', () => {
    paint(view({ records: [] }))
    expect(screen.getAllByText(FITNESS_COPY.empty).length).toBeGreaterThan(0)
    expect(within(screen.getByRole('group', { name: FITNESS_COPY.streak })).getByText('0')).toBeInTheDocument()
  })
})

describe('b 本周七格 / c 本周进度', () => {
  it('★ 七格:练过的那两天打勾,今天(周四)高亮', () => {
    paint()
    const days = within(screen.getByRole('list', { name: FITNESS_COPY.week })).getAllByRole('listitem')
    expect(days).toHaveLength(7)
    expect(days.map(one => one.getAttribute('data-done'))).toEqual(['false', 'true', 'true', 'false', 'false', 'false', 'false'])
    expect(days.map(one => one.getAttribute('data-today'))).toEqual(['false', 'false', 'false', 'true', 'false', 'false', 'false'])
  })

  it('★ 定了周目标:进度条 已练 2 / 目标 4 次', () => {
    paint(view({ goals: { week_count: 4, week_text: '', month_text: '' } }))
    const bar = screen.getByRole('progressbar', { name: FITNESS_COPY.progress })
    expect(bar).toHaveAttribute('aria-valuenow', '2')
    expect(bar).toHaveAttribute('aria-valuemax', '4')
    expect(screen.getByText('已练 2 / 目标 4 次')).toBeInTheDocument()
  })

  it('没定周目标次数:不画进度条,如实缺席(只说本周练了几次)', () => {
    paint()
    expect(screen.queryByRole('progressbar')).toBeNull()
    expect(screen.getByText('本周已练 2 次')).toBeInTheDocument()
  })
})

describe('d 打卡表单', () => {
  it('★ 部位七项,默认今天计划里的那个;日期默认今天;提交带部位 / 时长 / 备注 / 日期', async () => {
    const calls = paint(view({ plan: { ...EMPTY_PLAN, thu: '腿' } }))
    const part = screen.getByRole('combobox', { name: FITNESS_COPY.part })
    expect(within(part).getAllByRole('option').map(one => one.getAttribute('value'))).toEqual([...FITNESS_PARTS])
    expect(part).toHaveValue('腿')
    expect(screen.getByLabelText(FITNESS_COPY.at)).toHaveValue('2026-12-03')
    fireEvent.change(screen.getByRole('spinbutton', { name: FITNESS_COPY.minutes }), { target: { value: '40' } })
    fireEvent.change(screen.getByRole('textbox', { name: FITNESS_COPY.note }), { target: { value: '深蹲 5×5' } })
    fireEvent.click(screen.getByRole('button', { name: FITNESS_COPY.add }))
    await waitFor(() => expect(sent(calls, '/desk/fitness/add')).toBeDefined())
    expect(sent(calls, '/desk/fitness/add')).toEqual({ part: '腿', minutes: 40, note: '深蹲 5×5', at: '2026-12-03' })
  })

  it('时长、备注都不填也能打卡(只记部位与日期)', async () => {
    const calls = paint()
    fireEvent.click(screen.getByRole('button', { name: FITNESS_COPY.add }))
    await waitFor(() => expect(sent(calls, '/desk/fitness/add')).toBeDefined())
    expect(sent(calls, '/desk/fitness/add')).toEqual({ part: '胸', at: '2026-12-03' })
  })

  it('时长不是正整数:不发,说一句', () => {
    const calls = paint()
    fireEvent.change(screen.getByRole('spinbutton', { name: FITNESS_COPY.minutes }), { target: { value: '12.5' } })
    fireEvent.click(screen.getByRole('button', { name: FITNESS_COPY.add }))
    expect(screen.getByRole('alert')).toHaveTextContent(FITNESS_COPY.badMinutes)
    expect(calls).toHaveLength(0)
  })
})

describe('e 周计划 / f 目标三行', () => {
  it('★ 七天各一个下拉(部位 / 休息),改即存:只发改的那一天', async () => {
    const calls = paint()
    const thu = screen.getByRole('combobox', { name: '周四' })
    expect(within(thu).getAllByRole('option').map(one => one.textContent)).toEqual([FITNESS_COPY.rest, ...FITNESS_PARTS])
    fireEvent.change(thu, { target: { value: '腿' } })
    await waitFor(() => expect(sent(calls, '/desk/fitness/plan')).toBeDefined())
    expect(sent(calls, '/desk/fitness/plan')).toEqual({ thu: '腿' })
  })

  it('★ 周目标次数 + 周目标 + 月目标三行,离开输入框就存(只存改过的那一样)', async () => {
    const calls = paint(view({ goals: { week_count: 3, week_text: '练满 3 次', month_text: '' } }))
    const count = screen.getByRole('spinbutton', { name: FITNESS_COPY.weekCount })
    expect(count).toHaveValue(3)
    expect(screen.getByRole('textbox', { name: FITNESS_COPY.weekText })).toHaveValue('练满 3 次')
    fireEvent.change(count, { target: { value: '4' } })
    fireEvent.blur(count)
    await waitFor(() => expect(sent(calls, '/desk/fitness/goals')).toBeDefined())
    expect(sent(calls, '/desk/fitness/goals')).toEqual({ week_count: 4 })
    const month = screen.getByRole('textbox', { name: FITNESS_COPY.monthText })
    fireEvent.change(month, { target: { value: '体脂到 18%' } })
    fireEvent.blur(month)
    await waitFor(() => expect(calls.filter(call => call.url.endsWith('/desk/fitness/goals'))).toHaveLength(2))
    expect(calls.filter(call => call.url.endsWith('/desk/fitness/goals'))[1]?.body).toEqual({ month_text: '体脂到 18%' })
  })

  it('周目标次数清空 = 不定了(发 null)', async () => {
    const calls = paint(view({ goals: { week_count: 3, week_text: '', month_text: '' } }))
    const count = screen.getByRole('spinbutton', { name: FITNESS_COPY.weekCount })
    fireEvent.change(count, { target: { value: '' } })
    fireEvent.blur(count)
    await waitFor(() => expect(sent(calls, '/desk/fitness/goals')).toBeDefined())
    expect(sent(calls, '/desk/fitness/goals')).toEqual({ week_count: null })
  })
})

describe('g 流水', () => {
  it('★ 日期、部位、时长、备注;每笔删得掉', async () => {
    const calls = paint()
    const items = within(screen.getByRole('list', { name: FITNESS_COPY.records })).getAllByRole('listitem')
    expect(items).toHaveLength(3)
    expect(items[0]).toHaveTextContent('2026-12-02')
    expect(items[0]).toHaveTextContent('胸')
    expect(items[0]).toHaveTextContent('45 分钟')
    expect(items[0]).toHaveTextContent('卧推 4 组')
    fireEvent.click(screen.getByRole('button', { name: '删掉这一笔 背 2026-12-01' }))
    await waitFor(() => expect(sent(calls, '/desk/fitness/remove')).toBeDefined())
    expect(sent(calls, '/desk/fitness/remove')).toEqual({ id: 'f2' })
  })

  it('老服务端没有这一档(fitness 缺席):当空的画,不报错', () => {
    paint(null)
    expect(within(screen.getByRole('group', { name: FITNESS_COPY.streak })).getByText('0')).toBeInTheDocument()
  })
})
