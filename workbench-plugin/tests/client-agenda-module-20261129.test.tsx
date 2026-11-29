/**
 * 「今日待办 · 目标」那一格(2026-11-29 自媒体布局第三回合)。
 *
 * 维护者原话整理:待办能加一条;打勾 = 划线且依然可见,不删;三档 —— 昨日待办 / 今日待办 / 延迟到明天;
 * 可上下拖动排序,操作要顺滑不卡;旁边一栏「目标」记周目标、月目标;数据继续供手机事项页 / 早报 / 日结
 * (那一份是服务端 today_todos,见 server-today-todos-20261012;这一格只读写看板事项与小账本)。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { DeskView, TaskView } from '../src/protocol.ts'
import { AgendaModule } from '../src/client/AgendaModule.tsx'
import { AGENDA_COPY, agendaOrder, agendaSections, moveInList, shiftDay } from '../src/client/agendaModel.ts'

afterEach(cleanup)

const BASE = 'http://127.0.0.1:8791'
/** 本机日历上的 2026-11-29 中午(不管跑用例的机器在哪个时区,都落在这一天)。 */
const NOW = new Date(2026, 10, 29, 12).toISOString()
const TODAY = '2026-11-29'
const BOX = { id: 'today', title: '今日待办 · 目标', basisPct: 30, dragging: false, onResizeStart: () => {}, onResizeMove: () => {}, onResizeEnd: () => {} }

function task(over: Partial<TaskView> & { id: string, title: string }): TaskView {
  return { status: 'todo', source: { kind: 'manual' }, created_at: '2026-11-20T02:00:00.000Z', updated_at: '2026-11-20T02:00:00.000Z', ...over } as TaskView
}

const TASKS: TaskView[] = [
  task({ id: 'y1', title: '回昨天的评论', due: '2026-11-28', status: 'done' }),
  task({ id: 'y2', title: '昨天没剪完的片头', due: '2026-11-28' }),
  task({ id: 't1', title: '写第三期脚本', due: TODAY, created_at: '2026-11-21T00:00:00.000Z' }),
  task({ id: 't2', title: '约摄影', due: TODAY, created_at: '2026-11-22T00:00:00.000Z' }),
  task({ id: 't3', title: '交周报', due: TODAY, status: 'done', created_at: '2026-11-23T00:00:00.000Z' }),
  task({ id: 'old', title: '上周就该交的', due: '2026-11-20', status: 'backlog' }),
  task({ id: 'm1', title: '明天去拍外景', due: '2026-11-30' }),
  task({ id: 'topic', title: '一条选题', due: TODAY, kind: 'topic' } as Partial<TaskView> & { id: string, title: string }),
  task({ id: 'gone', title: '取消了的', due: TODAY, status: 'canceled' }),
]

const DESK: DeskView = { goals: { week: '本周发 3 条', month: '' }, cost: [], today_order: [] }

function fakeFetch(failPaths: readonly string[] = []) {
  const calls: { url: string, body: Record<string, unknown> }[] = []
  const impl = (async (url: string, init?: RequestInit) => {
    calls.push({ url: String(url), body: init?.body === undefined ? {} : JSON.parse(String(init.body)) as Record<string, unknown> })
    const ok = !failPaths.some(path => String(url).endsWith(path))
    return { ok, status: ok ? 200 : 500, json: async () => ({ ok }) } as unknown as Response
  }) as unknown as typeof fetch
  return { calls, impl }
}

function paint(over: { tasks?: TaskView[], desk?: DeskView, fail?: string[] } = {}) {
  const { calls, impl } = fakeFetch(over.fail)
  render(
    <AgendaModule
      box={BOX}
      header={<h3 id="ag">今日待办 · 目标</h3>}
      headingId="ag"
      baseUrl={BASE}
      fetchImpl={impl}
      tasks={over.tasks ?? TASKS}
      desk={over.desk ?? DESK}
      now={NOW}
    />,
  )
  return calls
}

function titlesIn(section: string): string[] {
  const box = screen.getByRole('region', { name: section })
  return [...box.querySelectorAll('.ben-wb__agenda-title')].map(node => node.textContent ?? '')
}

describe('算法', () => {
  it('三档按 due 切:昨天 / 今天(含比昨天还早没办完的,标逾期)/ 明天;选题、取消的、没有 due 的不进', () => {
    const out = agendaSections(TASKS, TODAY, [])
    expect(out.yesterday.map(one => one.id)).toEqual(['y1', 'y2'])
    expect(out.today.map(one => one.id)).toEqual(['old', 't1', 't2', 't3'])
    expect(out.today.find(one => one.id === 'old')?.overdue).toBe(true)
    expect(out.tomorrow.map(one => one.id)).toEqual(['m1'])
  })

  it('手排顺序说了算,排不进去的按建卡先后接在后面', () => {
    expect(agendaSections(TASKS, TODAY, ['t2', 't1']).today.map(one => one.id)).toEqual(['t2', 't1', 'old', 't3'])
  })

  it('挪位与存进小账本的整串', () => {
    expect(moveInList(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b'])
    const sections = agendaSections(TASKS, TODAY, [])
    expect(agendaOrder(sections, 'today', ['t2', 'old', 't1', 't3'])).toEqual(['y1', 'y2', 't2', 'old', 't1', 't3', 'm1'])
    expect(shiftDay('2026-12-31', 1)).toBe('2027-01-01')
  })
})

describe('三档与打勾', () => {
  it('★ 三档按 昨日待办 / 今日待办 / 延迟到明天 排着', () => {
    paint()
    expect([...document.querySelectorAll('.ben-wb__agenda-sec')].map(node => node.getAttribute('aria-label')))
      .toEqual([AGENDA_COPY.sections.yesterday, AGENDA_COPY.sections.today, AGENDA_COPY.sections.tomorrow])
    expect(titlesIn(AGENDA_COPY.sections.today)).toEqual(['上周就该交的', '写第三期脚本', '约摄影', '交周报'])
    expect(titlesIn(AGENDA_COPY.sections.tomorrow)).toEqual(['明天去拍外景'])
  })

  it('★ 办完的划线、照样留在眼前(不删)', () => {
    paint()
    const row = screen.getByText('交周报').closest('li') as HTMLElement
    expect(row).toHaveAttribute('data-done', 'true')
    expect(within(row).getByRole('checkbox')).toBeChecked()
  })

  it('★ 打勾照七态表一格一格走到完成(待排的也走得到),界面当场划线', async () => {
    const calls = paint()
    fireEvent.click(screen.getByRole('checkbox', { name: '完成 上周就该交的' }))
    expect(screen.getByText('上周就该交的').closest('li')).toHaveAttribute('data-done', 'true')
    await waitFor(() => expect(calls.filter(call => call.url.endsWith('/task/move'))).toHaveLength(3))
    expect(calls.filter(call => call.url.endsWith('/task/move')).map(call => call.body.status)).toEqual(['todo', 'doing', 'done'])
  })

  it('取消勾选:一格一格回待办', async () => {
    const calls = paint()
    fireEvent.click(screen.getByRole('checkbox', { name: '完成 交周报' }))
    await waitFor(() => expect(calls.filter(call => call.url.endsWith('/task/move'))).toHaveLength(2))
    expect(calls.filter(call => call.url.endsWith('/task/move')).map(call => call.body.status)).toEqual(['doing', 'todo'])
  })

  it('没勾上:退回原样并说一句', async () => {
    paint({ fail: ['/task/move'] })
    fireEvent.click(screen.getByRole('checkbox', { name: '完成 写第三期脚本' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('没勾上')
    expect(screen.getByText('写第三期脚本').closest('li')).toHaveAttribute('data-done', 'false')
  })

  it('加一条:建一件今天到期的待办(status todo,不落「待排」)', async () => {
    const calls = paint()
    fireEvent.change(screen.getByRole('textbox', { name: AGENDA_COPY.addLabel }), { target: { value: '买收音麦' } })
    fireEvent.click(screen.getByRole('button', { name: AGENDA_COPY.addSubmit }))
    await waitFor(() => expect(calls.some(call => call.url.endsWith('/task/create'))).toBe(true))
    expect(calls.find(call => call.url.endsWith('/task/create'))?.body).toEqual({ title: '买收音麦', status: 'todo', due: TODAY })
  })

  it('推到明天:改 due 为明天', async () => {
    const calls = paint()
    fireEvent.click(screen.getByRole('button', { name: `${AGENDA_COPY.defer} 约摄影` }))
    await waitFor(() => expect(calls.some(call => call.url.endsWith('/task/update'))).toBe(true))
    expect(calls.find(call => call.url.endsWith('/task/update'))?.body).toEqual({ id: 't2', due: '2026-11-30' })
  })
})

describe('拖动排序', () => {
  it('★ 拖柄上按 ↑:当场换位,存进小账本的是三档接起来的整串', async () => {
    const calls = paint()
    fireEvent.keyDown(screen.getByRole('button', { name: '拖动排序 约摄影' }), { key: 'ArrowUp' })
    expect(titlesIn(AGENDA_COPY.sections.today)).toEqual(['上周就该交的', '约摄影', '写第三期脚本', '交周报'])
    await waitFor(() => expect(calls.some(call => call.url.endsWith('/desk/order'))).toBe(true))
    expect(calls.find(call => call.url.endsWith('/desk/order'))?.body).toEqual({ ids: ['y1', 'y2', 'old', 't2', 't1', 't3', 'm1'] })
  })

  it('★ 指针拖:越过下一行的中线就换位,松手才存一次', async () => {
    const calls = paint()
    const rows = [...screen.getByRole('region', { name: AGENDA_COPY.sections.today }).querySelectorAll('li')]
    rows.forEach((row, index) => { row.getBoundingClientRect = () => ({ top: index * 30, height: 30, bottom: index * 30 + 30, left: 0, right: 100, width: 100, x: 0, y: index * 30, toJSON: () => ({}) }) as DOMRect })
    const grip = screen.getByRole('button', { name: '拖动排序 上周就该交的' })
    fireEvent.pointerDown(grip, { button: 0, pointerId: 1, clientY: 10 })
    fireEvent.pointerMove(grip, { pointerId: 1, clientY: 50 })
    expect(titlesIn(AGENDA_COPY.sections.today)).toEqual(['写第三期脚本', '上周就该交的', '约摄影', '交周报'])
    expect(calls.some(call => call.url.endsWith('/desk/order'))).toBe(false)
    fireEvent.pointerUp(grip, { pointerId: 1, clientY: 50 })
    await waitFor(() => expect(calls.filter(call => call.url.endsWith('/desk/order'))).toHaveLength(1))
  })

  it('小账本里存的顺序照着摆', () => {
    paint({ desk: { ...DESK, today_order: ['t3', 't2'] } })
    expect(titlesIn(AGENDA_COPY.sections.today).slice(0, 2)).toEqual(['交周报', '约摄影'])
  })
})

describe('目标', () => {
  it('★ 周目标 / 月目标各一栏;改完离开就存那一样', async () => {
    const calls = paint()
    const week = screen.getByRole('textbox', { name: AGENDA_COPY.week })
    expect(week).toHaveValue('本周发 3 条')
    fireEvent.change(screen.getByRole('textbox', { name: AGENDA_COPY.month }), { target: { value: '涨粉 500' } })
    fireEvent.blur(screen.getByRole('textbox', { name: AGENDA_COPY.month }))
    await waitFor(() => expect(calls.some(call => call.url.endsWith('/desk/goals'))).toBe(true))
    expect(calls.find(call => call.url.endsWith('/desk/goals'))?.body).toEqual({ month: '涨粉 500' })
    expect(await screen.findByText(AGENDA_COPY.saved)).toBeInTheDocument()
  })

  it('没改就不存', () => {
    const calls = paint()
    fireEvent.blur(screen.getByRole('textbox', { name: AGENDA_COPY.week }))
    expect(calls.some(call => call.url.endsWith('/desk/goals'))).toBe(false)
  })
})
