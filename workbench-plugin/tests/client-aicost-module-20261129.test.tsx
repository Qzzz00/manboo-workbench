/**
 * 「账户余额」看板(2026-11-30 第六回合改造;原「AI 工具成本」,2026-11-29 第三回合。模块 id `aicost` 不动、布局格不动)。
 *
 * 维护者 13:46:「直接看到我当下的余额是多少、在 AI 上投入了多少,相当于成本管理;手机端和电脑端互通」。拍板三条:
 * 一个总钱袋(余额 = 累计充值 − 累计支出);充值、支出都手动记;看板 = 余额大数字 + 流水 ——
 * **不要 3D 金字塔了**,配色照旧黑白红 Mono。这里钉:
 *
 * - 余额大数字是这一格的视觉中心,下面本月充值、本月支出两个小数(按 `at` 的本月,电脑本机月份);
 * - 记账表单:类型(默认支出 —— 日常更多是记花销)、工具(四项,多了「其他」)、金额、日期;
 * - 流水:日期、类型徽标(充 / 支)、工具、金额、删除;充值支出分得开;
 * - 金字塔、横条图都不见了;一笔都没有时如实说「还没有记账」。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { DeskCostRecord } from '../src/protocol.ts'
import { DESK_COST_TOOLS } from '../src/protocol.ts'
import { AiCostModule } from '../src/client/AiCostModule.tsx'
import { AI_COST_COPY, deskBalance, deskMonthSpend, deskMonthTopup, formatYuan } from '../src/client/aiCostModel.ts'

afterEach(cleanup)

const BASE = 'http://127.0.0.1:8791'
const NOW = new Date(2026, 10, 29, 12).toISOString()
const BOX = { id: 'aicost', title: '账户余额', basisPct: 26, dragging: false, onResizeStart: () => {}, onResizeMove: () => {}, onResizeEnd: () => {} }

function rec(id: string, kind: DeskCostRecord['kind'], tool: DeskCostRecord['tool'], amount: number, at: string): DeskCostRecord {
  return { id, kind, tool, amount, at, created_at: `${at}T00:00:00.000Z` }
}

/** 余额 = 300 + 150 + 100 − 50 = 500;本月(11 月)充值 450、支出 50。 */
const RECORDS: DeskCostRecord[] = [
  rec('c4', 'spend', 'Kimi', 50, '2026-11-20'),
  rec('c3', 'topup', 'Claude', 150, '2026-11-10'),
  rec('c2', 'topup', 'Codex', 300, '2026-11-01'),
  rec('c1', 'topup', 'Kimi', 100, '2026-10-15'),
]

function paint(records: DeskCostRecord[] = RECORDS) {
  const calls: { url: string, body: Record<string, unknown> }[] = []
  const impl = (async (url: string, init?: RequestInit) => {
    calls.push({ url: String(url), body: JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown> })
    return { ok: true, status: 200, json: async () => ({ ok: true }) } as unknown as Response
  }) as unknown as typeof fetch
  render(<AiCostModule box={BOX} header={<h3 id="ac">账户余额</h3>} headingId="ac" baseUrl={BASE} fetchImpl={impl} records={records} now={NOW} />)
  return calls
}

const group = (name: string): HTMLElement => screen.getByRole('group', { name })

describe('算法:余额 / 本月充值 / 本月支出三个纯函数', () => {
  it('★ 余额 = 累计充值 − 累计支出(不分月份)', () => {
    expect(deskBalance(RECORDS)).toBe(500)
  })

  it('★ 本月按 at 的年月', () => {
    expect(deskMonthTopup(RECORDS, '2026-11')).toBe(450)
    expect(deskMonthSpend(RECORDS, '2026-11')).toBe(50)
    expect(deskMonthTopup(RECORDS, '2026-10')).toBe(100)
  })

  it('金额写法:¥ + 千分位;负数把负号写在前面', () => {
    expect(formatYuan(1065)).toBe('¥1,065')
    expect(formatYuan(49.9)).toBe('¥49.9')
    expect(formatYuan(-15)).toBe('-¥15')
  })
})

describe('看板', () => {
  it('★ 余额大数字是这一格的视觉中心;下面本月充值、本月支出两个小数', () => {
    paint()
    expect(within(group(AI_COST_COPY.balance)).getByText('¥500')).toBeInTheDocument()
    expect(group(AI_COST_COPY.balance)).toHaveClass('ben-wb__aicost-balance')
    expect(within(group(AI_COST_COPY.monthTopup)).getByText('¥450')).toBeInTheDocument()
    expect(within(group(AI_COST_COPY.monthSpend)).getByText('¥50')).toBeInTheDocument()
  })

  it('★ 金字塔与横条图都不见了', () => {
    paint()
    expect(document.querySelector('.ben-wb__aicost-pyramid')).toBeNull()
    expect(document.querySelector('.ben-wb__aicost-bar')).toBeNull()
    expect(screen.queryByRole('img')).toBeNull()
  })

  it('★ 一笔都没有:如实说「还没有记账」,余额写 ¥0', () => {
    paint([])
    expect(screen.getByText(AI_COST_COPY.empty)).toBeInTheDocument()
    expect(within(group(AI_COST_COPY.balance)).getByText('¥0')).toBeInTheDocument()
  })

  it('★ 流水:日期、类型徽标(充 / 支)、工具、金额;支出那一笔带支出记号,分得开', () => {
    paint()
    const items = within(screen.getByRole('list', { name: AI_COST_COPY.records })).getAllByRole('listitem')
    expect(items).toHaveLength(4)
    const [spend, topup] = items as [HTMLElement, HTMLElement]
    expect(spend).toHaveAttribute('data-kind', 'spend')
    expect(within(spend).getByText(AI_COST_COPY.badge.spend)).toBeInTheDocument()
    expect(spend).toHaveTextContent('2026-11-20')
    expect(spend).toHaveTextContent('Kimi')
    expect(spend).toHaveTextContent('-¥50')
    expect(topup).toHaveAttribute('data-kind', 'topup')
    expect(within(topup).getByText(AI_COST_COPY.badge.topup)).toBeInTheDocument()
    expect(topup).toHaveTextContent('+¥150')
  })
})

describe('记账', () => {
  it('★ 表单:类型默认支出,工具四项(多了「其他」)', () => {
    paint()
    expect(screen.getByRole('combobox', { name: AI_COST_COPY.kind })).toHaveValue('spend')
    const tools = within(screen.getByRole('combobox', { name: AI_COST_COPY.tool })).getAllByRole('option').map(one => one.getAttribute('value'))
    expect(tools).toEqual([...DESK_COST_TOOLS])
    expect(tools).toContain('其他')
  })

  it('★ 记一笔支出:类型 / 工具 / 金额 / 日期(日期缺省今天)', async () => {
    const calls = paint()
    fireEvent.change(screen.getByRole('combobox', { name: AI_COST_COPY.tool }), { target: { value: 'Kimi' } })
    fireEvent.change(screen.getByRole('spinbutton', { name: AI_COST_COPY.amount }), { target: { value: '49.9' } })
    fireEvent.click(screen.getByRole('button', { name: AI_COST_COPY.add }))
    await waitFor(() => expect(calls.some(call => call.url.endsWith('/desk/cost/add'))).toBe(true))
    expect(calls.find(call => call.url.endsWith('/desk/cost/add'))?.body).toEqual({ kind: 'spend', tool: 'Kimi', amount: 49.9, at: '2026-11-29' })
  })

  it('换成充值、工具「其他」照样记', async () => {
    const calls = paint()
    fireEvent.change(screen.getByRole('combobox', { name: AI_COST_COPY.kind }), { target: { value: 'topup' } })
    fireEvent.change(screen.getByRole('combobox', { name: AI_COST_COPY.tool }), { target: { value: '其他' } })
    fireEvent.change(screen.getByRole('spinbutton', { name: AI_COST_COPY.amount }), { target: { value: '200' } })
    fireEvent.click(screen.getByRole('button', { name: AI_COST_COPY.add }))
    await waitFor(() => expect(calls.some(call => call.url.endsWith('/desk/cost/add'))).toBe(true))
    expect(calls.find(call => call.url.endsWith('/desk/cost/add'))?.body).toEqual({ kind: 'topup', tool: '其他', amount: 200, at: '2026-11-29' })
  })

  it('金额空着 / 不是正数:不发,说一句', () => {
    const calls = paint()
    fireEvent.click(screen.getByRole('button', { name: AI_COST_COPY.add }))
    expect(screen.getByRole('alert')).toHaveTextContent(AI_COST_COPY.badAmount)
    expect(calls).toHaveLength(0)
  })

  it('每笔都删得掉(记错了改得回来)', async () => {
    const calls = paint()
    fireEvent.click(screen.getByRole('button', { name: '删掉这一笔 充值 Claude 2026-11-10' }))
    await waitFor(() => expect(calls.some(call => call.url.endsWith('/desk/cost/remove'))).toBe(true))
    expect(calls.find(call => call.url.endsWith('/desk/cost/remove'))?.body).toEqual({ id: 'c3' })
  })
})
