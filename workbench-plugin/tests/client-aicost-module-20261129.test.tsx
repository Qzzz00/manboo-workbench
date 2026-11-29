/**
 * 「AI 工具使用成本」看板(2026-11-29 自媒体布局第三回合)。
 *
 * 维护者原话整理:手动记账(Codex / Claude / Kimi,记充值时间 + 金额,简单加记录即可),可视化展示;
 * 偏好「3D 可动金字塔」(会更高级),图表也可以接受。这里两样都钉:金字塔(纯 CSS 3D,拖动 / ← → 转)
 * 与每家一行的横条图;记账走小账本(/desk/cost/add、/desk/cost/remove)。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { DeskCostRecord } from '../src/protocol.ts'
import { AiCostModule } from '../src/client/AiCostModule.tsx'
import { AI_COST_COPY, costSlices, costTotal, pyramidBands } from '../src/client/aiCostModel.ts'

afterEach(cleanup)

const BASE = 'http://127.0.0.1:8791'
const NOW = new Date(2026, 10, 29, 12).toISOString()
const BOX = { id: 'aicost', title: 'AI 工具成本', basisPct: 26, dragging: false, onResizeStart: () => {}, onResizeMove: () => {}, onResizeEnd: () => {} }

function rec(id: string, tool: DeskCostRecord['tool'], amount: number, at: string): DeskCostRecord {
  return { id, tool, amount, at, created_at: `${at}T00:00:00.000Z` }
}

const RECORDS: DeskCostRecord[] = [
  rec('c3', 'Kimi', 50, '2026-11-20'),
  rec('c2', 'Claude', 150, '2026-11-10'),
  rec('c1', 'Codex', 300, '2026-11-01'),
]

function paint(records: DeskCostRecord[] = RECORDS) {
  const calls: { url: string, body: Record<string, unknown> }[] = []
  const impl = (async (url: string, init?: RequestInit) => {
    calls.push({ url: String(url), body: JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown> })
    return { ok: true, status: 200, json: async () => ({ ok: true }) } as unknown as Response
  }) as unknown as typeof fetch
  render(<AiCostModule box={BOX} header={<h3 id="ac">AI 工具成本</h3>} headingId="ac" baseUrl={BASE} fetchImpl={impl} records={records} now={NOW} />)
  return calls
}

describe('算法', () => {
  it('每家合计与占比,花得多的在前;三家都在(没花的是 0)', () => {
    expect(costTotal(RECORDS)).toBe(500)
    expect(costSlices(RECORDS).map(one => [one.tool, one.amount, one.share])).toEqual([['Codex', 300, 0.6], ['Claude', 150, 0.3], ['Kimi', 50, 0.1]])
    expect(costSlices([]).every(one => one.amount === 0 && one.share === 0)).toBe(true)
  })

  it('★ 金字塔分层:花得最多的垫底;每层面积与那一份钱成正比(分界在累计份额的平方根处)', () => {
    const bands = pyramidBands(costSlices(RECORDS))
    expect(bands.map(one => one.tool)).toEqual(['Codex', 'Claude', 'Kimi'])
    // 塔尖那一层(Kimi 10%)从顶往下深 √0.1;再往下到 √0.4;最底下到 1。
    expect(bands[2]?.to).toBeCloseTo(1)
    expect(bands[2]?.from).toBeCloseTo(1 - Math.sqrt(0.1))
    expect(bands[1]?.from).toBeCloseTo(1 - Math.sqrt(0.4))
    expect(bands[0]?.from).toBeCloseTo(0)
    // 没花钱的不占层。
    expect(pyramidBands(costSlices([rec('x', 'Kimi', 10, '2026-11-01')])).map(one => one.tool)).toEqual(['Kimi'])
  })
})

describe('看板', () => {
  it('★ 一笔都没有:说一句怎么开始,不画一座空塔', () => {
    paint([])
    expect(screen.getByText(AI_COST_COPY.empty)).toBeInTheDocument()
    expect(document.querySelector('.ben-wb__aicost-pyramid')).toBeNull()
  })

  it('★ 3D 金字塔四个面、每面按份额分层;读屏念出每家占比', () => {
    paint()
    const stage = screen.getByRole('img')
    expect(stage.getAttribute('aria-label')).toContain('Codex 60%')
    expect(stage.querySelectorAll('.ben-wb__aicost-face')).toHaveLength(4)
    // 面上的渐变由 data-bands 那一串算出来(jsdom 不解 color-mix,读不回 style.background,所以对着这一串断言)。
    expect((stage.querySelector('.ben-wb__aicost-pyramid') as HTMLElement).dataset.bands).toBe('Codex:0.000-0.368 Claude:0.368-0.684 Kimi:0.684-1.000')
  })

  it('★ 按住拖动绕竖轴转;← → 也能转', () => {
    paint()
    const stage = screen.getByRole('img')
    const pyramid = stage.querySelector('.ben-wb__aicost-pyramid') as HTMLElement
    const before = Number(pyramid.dataset.angle)
    fireEvent.pointerDown(stage, { button: 0, pointerId: 1, clientX: 100 })
    fireEvent.pointerMove(stage, { pointerId: 1, clientX: 150 })
    fireEvent.pointerUp(stage, { pointerId: 1, clientX: 150 })
    expect(Number(pyramid.dataset.angle)).toBe(before + 30)
    fireEvent.keyDown(stage, { key: 'ArrowRight' })
    expect(Number(pyramid.dataset.angle)).toBe(before + 45)
  })

  it('图表:每家一行金额与占比,底下一行合计', () => {
    paint()
    const legend = screen.getByRole('list', { name: AI_COST_COPY.total })
    const codex = legend.querySelector('[data-tool="Codex"]') as HTMLElement
    expect(codex).toHaveTextContent('¥300')
    expect(codex).toHaveTextContent('60%')
    expect(within(legend).getByText('¥500')).toBeInTheDocument()
  })

  it('★ 记一笔:工具 / 金额 / 日期三样(日期缺省今天)', async () => {
    const calls = paint()
    fireEvent.change(screen.getByRole('combobox', { name: AI_COST_COPY.tool }), { target: { value: 'Kimi' } })
    fireEvent.change(screen.getByRole('spinbutton', { name: AI_COST_COPY.amount }), { target: { value: '49.9' } })
    fireEvent.click(screen.getByRole('button', { name: AI_COST_COPY.add }))
    await waitFor(() => expect(calls.some(call => call.url.endsWith('/desk/cost/add'))).toBe(true))
    expect(calls.find(call => call.url.endsWith('/desk/cost/add'))?.body).toEqual({ tool: 'Kimi', amount: 49.9, at: '2026-11-29' })
  })

  it('金额空着 / 不是正数:不发,说一句', () => {
    const calls = paint()
    fireEvent.click(screen.getByRole('button', { name: AI_COST_COPY.add }))
    expect(screen.getByRole('alert')).toHaveTextContent(AI_COST_COPY.badAmount)
    expect(calls).toHaveLength(0)
  })

  it('每笔都删得掉(记错了改得回来)', async () => {
    const calls = paint()
    fireEvent.click(screen.getByRole('button', { name: '删掉这一笔 Claude 2026-11-10' }))
    await waitFor(() => expect(calls.some(call => call.url.endsWith('/desk/cost/remove'))).toBe(true))
    expect(calls.find(call => call.url.endsWith('/desk/cost/remove'))?.body).toEqual({ id: 'c2' })
  })
})
