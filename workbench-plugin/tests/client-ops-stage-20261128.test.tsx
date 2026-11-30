/**
 * 重建后的自媒体模板(起步层 `user-layer/起步/布局/ops.json`,2026-11-28)在横屏上真的这样铺:
 *
 *   左栏应用 │ 中间大区 = 内容流水线(上面一排切换:内容流水线 | 窗口槽) │ 右侧栏 = 数据复盘
 *   底部一排 = 素材管理;协作区、消耗数据、余额 默认收起(工具条里找得到)。
 *   (2026-11-29 第二回合:发布计划、今天的待办、随手记从默认排布撤掉 —— 不是收起,工具条上也没有它们。)
 *   (2026-11-29 第四回合:协作区那一格收编成「项目时间带」,右侧栏顶上、默认展开;旧协作区收进「展开完整协作区」,
 *    见 client-timeline-workbench-20261129。下面几条跟着改口。)
 *
 * 维护者拍板的三条在这里各有用例:
 * ① 窗口槽按需出现 —— 流水线露着时窗口槽按「收起」处理(壳里撤窗、清矩形),点左栏应用先切回窗口槽再切窗;
 * ② 协作区收起,从悬浮窗「在协作区查看」照样打开(全屏那一层不挂在项目区那格上);
 * ③ 做产品模板一个像素不变 —— 见 client-product-guard-20261128 与 layout-stage-region-20261128。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { act } from 'react'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { WorkbenchOverlay, type MinimalWebSocket, type WorkbenchOverlayProps } from '../src/client/Workbench.tsx'
import { createWorkbenchStore } from '../src/client/store.ts'
import { STAGE_SWITCH_LABEL } from '../src/client/pipelineModel.ts'
import type { TaskView, TemplateStateView, WorkbenchState } from '../src/protocol.ts'
import { templateStateView } from '../src/server/templateStore.ts'
import { loadStarterLayoutTemplate } from './helpers/starterLayer.ts'
import { UNUSED_STANDARD_PROPS } from './helpers/standardProps.ts'

const OPS = await loadStarterLayoutTemplate()

configure({ asyncUtilTimeout: 5_000 })

const REAL_WIDTH = window.innerWidth
const REAL_HEIGHT = window.innerHeight

function setViewport(width: number, height: number): void {
  Object.defineProperty(window, 'innerWidth', { value: width, configurable: true, writable: true })
  Object.defineProperty(window, 'innerHeight', { value: height, configurable: true, writable: true })
  act(() => { window.dispatchEvent(new Event('resize')) })
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  setViewport(REAL_WIDTH, REAL_HEIGHT)
  window.history.replaceState(null, '', '/')
})

function fakeWebSocket(): (url: string) => MinimalWebSocket {
  return () => ({ onmessage: null, onclose: null, close: () => {} })
}

const AT = '2026-11-28T10:00:00.000Z'

function topic(id: string, title: string, over: Partial<TaskView> = {}): TaskView {
  return {
    id, title, status: 'todo', kind: 'topic', source: { kind: 'manual' }, created_at: AT, updated_at: AT, ...over,
  } as TaskView
}

function opsState(over: Partial<WorkbenchState> = {}): WorkbenchState {
  const template: TemplateStateView = templateStateView(OPS, { butlerCwd: '/Users/example/运营', hasBackup: true })
  return {
    agents: [{ id: 'dsh', online: true, connected: true, waiting: 0, running: 0 }],
    sessions: [],
    quota: {},
    now: '2026-11-28T10:00:00+08:00',
    stale: false,
    dock: { stack: [{ key: 'codex', label: 'ChatGPT', running: true, current: true }] },
    template,
    tasks: {
      tasks: [
        topic('t1', '手搓 DeepSeek 第三期', { stage: '灵感' }),
        topic('t2', '金毛的一天', { stage: '发布', planned_at: '2026-11-28' }),
      ],
      sprints: [], modules: [], project_meta: [],
    },
    layout: {
      modules: OPS.portrait.map(m => ({ ...m })),
      butler: { corner: 'br', min: true },
      landscape: { modules: OPS.landscape.map(m => ({ ...m })) },
    },
    ...over,
  } as WorkbenchState
}

type Call = { url: string, body: unknown }

function props(state: WorkbenchState, calls: Call[] = []): WorkbenchOverlayProps {
  const instance = createWorkbenchStore().create()
  const workspaceState = {
    items: [], phase: 'ready', archivedSessionIds: [], state: 'idle', error: null,
    baselinesReady: true, recentWorkspaceId: undefined,
  }
  const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      calls.push({ url: String(url), body: init.body === undefined ? undefined : JSON.parse(String(init.body)) })
      return { ok: true, json: async () => ({ ok: true }) }
    }
    if (String(url).endsWith('/state')) return { ok: true, json: async () => state }
    return { ok: true, json: async () => ({}) }
  }) as unknown as typeof fetch
  return {
    useStore: selector => selector(instance.getSnapshot()),
    actions: instance.actions,
    useWorkspaces: selector => selector(workspaceState as never),
    useSessions: selector => selector({} as never),
    ...UNUSED_STANDARD_PROPS,
    openWorkspace: async () => {},
    openSession: () => {},
    serviceFetch: fetchImpl,
    servicePollMs: 0,
    serviceWebSocket: fakeWebSocket(),
  }
}

async function renderLandscape(state: WorkbenchState, calls: Call[] = []): Promise<void> {
  setViewport(2560, 1440)
  render(<WorkbenchOverlay {...props(state, calls)} />)
  await screen.findByRole('heading', { name: '工作台' })
  await waitFor(() => expect(document.querySelector('.ben-wb__land-stage')).not.toBeNull())
}

function regionTitles(selector: string): string[] {
  const region = document.querySelector(selector)
  if (region === null) return []
  return [...region.querySelectorAll('.ben-wb__ttl')].map(node => node.textContent ?? '')
}

function stage(): HTMLElement {
  return document.querySelector('.ben-wb__land-stage') as HTMLElement
}

describe('新起步层 · 自媒体横屏', () => {
  it('中间大区默认是内容流水线;上面一排切换:内容流水线 | 窗口槽', async () => {
    await renderLandscape(opsState())
    expect(stage().dataset.stageOwner).toBe('pipeline')
    expect(stage().querySelector('.ben-wb__pipeline')).not.toBeNull()
    const tabs = within(screen.getByRole('tablist', { name: STAGE_SWITCH_LABEL })).getAllByRole('tab')
    expect(tabs.map(tab => tab.textContent)).toEqual(['内容流水线', '窗口槽'])
    expect(tabs[0]).toHaveAttribute('aria-selected', 'true')
    expect(regionTitles('.ben-wb__land-stage')).toEqual(['内容流水线'])
  })

  it('流水线露着时窗口槽不挂(原生窗不会盖在流水线上)', async () => {
    await renderLandscape(opsState())
    expect(screen.queryByRole('heading', { name: '窗口槽' })).toBeNull()
  })

  it('切到「窗口槽」:槽回来、流水线让开;切回来又是流水线', async () => {
    await renderLandscape(opsState())
    fireEvent.click(screen.getByRole('tab', { name: '窗口槽' }))
    await waitFor(() => expect(screen.getByRole('heading', { name: '窗口槽' })).toBeInTheDocument())
    expect(stage().querySelector('.ben-wb__pipeline')).toBeNull()
    fireEvent.click(screen.getByRole('tab', { name: '内容流水线' }))
    await waitFor(() => expect(stage().querySelector('.ben-wb__pipeline')).not.toBeNull())
    expect(screen.queryByRole('heading', { name: '窗口槽' })).toBeNull()
  })

  it('流水线里就是看板上的选题,按四态落列', async () => {
    await renderLandscape(opsState())
    const cols = [...stage().querySelectorAll<HTMLElement>('.ben-wb__pipeline-col')]
    expect(within(cols[0]!).getByText('手搓 DeepSeek 第三期')).toBeInTheDocument()
    expect(within(cols[2]!).getByText('金毛的一天')).toBeInTheDocument()
  })

  it('右侧栏 项目时间带(第四回合) / 今日待办 · 目标 / 数据复盘;底部一排 素材管理 / 账户余额(第三回合)/ 魅力值(第七回合)', async () => {
    await renderLandscape(opsState())
    expect(regionTitles('.ben-wb__land-side')).toEqual(['项目时间带', '今日待办 · 目标', '数据复盘'])
    // 第六回合(2026-11-30):「AI 工具成本」改叫「账户余额」(id、格子不动)。
    // 第七回合(2026-11-30):底部一排多一格「魅力值」。
    expect(regionTitles('.ben-wb__land-deck')).toEqual(['素材管理', '账户余额', '魅力值'])
  })

  it('收起的正好是 消耗数据 / 余额(工具条里点得回来,不是删掉;协作区第四回合起收编成项目时间带,不再收起)', async () => {
    await renderLandscape(opsState())
    const bar = screen.getByRole('group', { name: '已收起的模块' })
    const chips = within(bar).getAllByRole('button').map(one => one.getAttribute('aria-label') ?? '')
    expect(chips.sort()).toEqual(['消耗数据 展开', '余额 / 额度 展开'].sort())
  })

  it('发布计划 / 随手记 整格不在;今天的待办那一格换成了「今日待办 · 目标」', async () => {
    await renderLandscape(opsState())
    const titles = [...document.querySelectorAll('.ben-wb__ttl')].map(node => node.textContent ?? '')
    expect(titles).toContain('今日待办 · 目标')
    expect(document.querySelector('.ben-wb__agenda')).not.toBeNull()
    for (const title of ['发布计划', '今天的待办', '随手记']) {
      expect(titles, title).not.toContain(title)
      expect(screen.queryByRole('button', { name: `${title} 展开` }), title).toBeNull()
    }
  })

  it('左栏应用栏还在(窗口槽这一格没收起,只是不常驻中间)', async () => {
    await renderLandscape(opsState())
    expect(document.querySelector('.ben-wb__land-rail')).not.toBeNull()
  })
})

describe('壳里:流水线露着 = 窗口槽让位(同收起)', () => {
  function stubRect(): void {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
      x: 200, y: 80, width: 1500, height: 900, top: 80, left: 200, right: 1700, bottom: 980, toJSON() {},
    } as DOMRect)
  }

  it('一打开就撤窗、清矩形(同窗口槽被收起那条路)', async () => {
    window.history.replaceState(null, '', '/?ben-workbench=app')
    stubRect()
    const calls: Call[] = []
    await renderLandscape(opsState(), calls)
    await waitFor(() => expect(calls.some(c => c.url.endsWith('/unsnap'))).toBe(true))
    await waitFor(() => expect(calls.some(c => c.url.endsWith('/slot/rect')
      && JSON.stringify(c.body) === JSON.stringify({ rect: null, source: 'app' }))).toBe(true))
  })

  it('在左栏点一个应用:先切到窗口槽、报矩形,再 /dock/switch(顺序不能反)', async () => {
    window.history.replaceState(null, '', '/?ben-workbench=app')
    stubRect()
    const calls: Call[] = []
    await renderLandscape(opsState(), calls)
    const tabButton = document.querySelector('.ben-wb__land-rail .ben-wb__dock-tab button') as HTMLButtonElement
    fireEvent.click(tabButton)
    await waitFor(() => expect(screen.getByRole('heading', { name: '窗口槽' })).toBeInTheDocument())
    await waitFor(() => expect(calls.some(c => c.url.endsWith('/dock/switch'))).toBe(true))
    const switchAt = calls.findIndex(c => c.url.endsWith('/dock/switch'))
    const rectAt = calls.findIndex(c => c.url.endsWith('/slot/rect') && (c.body as { rect?: unknown }).rect !== null)
    expect(rectAt).toBeGreaterThanOrEqual(0)
    expect(rectAt).toBeLessThan(switchAt)
    expect(calls[switchAt]?.body).toEqual({ app: 'codex' })
  })

  it('已经在窗口槽:点应用直接 /dock/switch(不绕路)', async () => {
    window.history.replaceState(null, '', '/?ben-workbench=app')
    stubRect()
    const calls: Call[] = []
    await renderLandscape(opsState(), calls)
    fireEvent.click(screen.getByRole('tab', { name: '窗口槽' }))
    await waitFor(() => expect(screen.getByRole('heading', { name: '窗口槽' })).toBeInTheDocument())
    // 切回窗口槽那一下自己会把当前那扇窗切回来(第三回合),等它落地再数。
    await waitFor(() => expect(calls.some(c => c.url.endsWith('/dock/switch'))).toBe(true))
    const before = calls.length
    fireEvent.click(document.querySelector('.ben-wb__land-rail .ben-wb__dock-tab button') as HTMLButtonElement)
    await waitFor(() => expect(calls.slice(before).some(c => c.url.endsWith('/dock/switch'))).toBe(true))
    expect(calls.slice(before).some(c => c.url.endsWith('/slot/rect'))).toBe(false)
  })

  /**
   * 2026-11-29 第三回合(维护者原话整理):窗口槽置顶着 Kimi 时点「内容流水线」,主区仍被 Kimi 挡住,
   * 要再点一次小窗才看得到流水线。改成**点了谁就显示谁,不要第二下**。
   */
  it('★ 点「内容流水线」:当场把槽里那扇窗藏起来(/dock/hide),主区就是流水线', async () => {
    window.history.replaceState(null, '', '/?ben-workbench=app')
    stubRect()
    const calls: Call[] = []
    await renderLandscape(opsState(), calls)
    fireEvent.click(screen.getByRole('tab', { name: '窗口槽' }))
    await waitFor(() => expect(screen.getByRole('heading', { name: '窗口槽' })).toBeInTheDocument())
    const before = calls.length
    fireEvent.click(screen.getByRole('tab', { name: '内容流水线' }))
    await waitFor(() => expect(calls.slice(before).some(c => c.url.endsWith('/dock/hide'))).toBe(true))
    expect(stage().querySelector('.ben-wb__pipeline')).not.toBeNull()
  })

  it('★ 已经在流水线上再点一次「内容流水线」也藏窗(别的路把窗弄出来盖住时,一下就让开)', async () => {
    window.history.replaceState(null, '', '/?ben-workbench=app')
    stubRect()
    const calls: Call[] = []
    await renderLandscape(opsState(), calls)
    const before = calls.length
    fireEvent.click(screen.getByRole('tab', { name: '内容流水线' }))
    await waitFor(() => expect(calls.slice(before).some(c => c.url.endsWith('/dock/hide'))).toBe(true))
  })

  it('★ 点「窗口槽」:报完矩形就把当前那扇窗切回来(/dock/switch 当前那一家),不用再去点小窗', async () => {
    window.history.replaceState(null, '', '/?ben-workbench=app')
    stubRect()
    const calls: Call[] = []
    await renderLandscape(opsState(), calls)
    fireEvent.click(screen.getByRole('tab', { name: '窗口槽' }))
    await waitFor(() => expect(calls.some(c => c.url.endsWith('/dock/switch'))).toBe(true))
    const switchAt = calls.findIndex(c => c.url.endsWith('/dock/switch'))
    const rectAt = calls.findIndex(c => c.url.endsWith('/slot/rect') && (c.body as { rect?: unknown }).rect !== null)
    expect(rectAt).toBeGreaterThanOrEqual(0)
    expect(rectAt).toBeLessThan(switchAt)
    expect(calls[switchAt]?.body).toEqual({ app: 'codex' })
  })

  it('槽里一扇窗都没有(叠是空的):切窗口槽只报矩形,不瞎切;切流水线也不藏', async () => {
    window.history.replaceState(null, '', '/?ben-workbench=app')
    stubRect()
    const calls: Call[] = []
    await renderLandscape(opsState({ dock: { stack: [] } } as Partial<WorkbenchState>), calls)
    fireEvent.click(screen.getByRole('tab', { name: '窗口槽' }))
    await waitFor(() => expect(calls.some(c => c.url.endsWith('/slot/rect') && (c.body as { rect?: unknown }).rect !== null)).toBe(true))
    fireEvent.click(screen.getByRole('tab', { name: '内容流水线' }))
    await waitFor(() => expect(stage().querySelector('.ben-wb__pipeline')).not.toBeNull())
    expect(calls.some(c => c.url.endsWith('/dock/switch') || c.url.endsWith('/dock/hide'))).toBe(false)
  })
})

describe('协作区收编后(第四回合),悬浮窗「在协作区查看」照样打开', () => {
  // jsdom 没有 ResizeObserver;协作区量宽度要用它(同 client-collab-66-structure 那份的桩)。
  const realResizeObserver = globalThis.ResizeObserver
  beforeAll(() => { globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never })
  afterAll(() => { globalThis.ResizeObserver = realResizeObserver })

  it('点「在协作区查看」→ 协作区全屏那一层出来(它不挂在项目区那格上)', async () => {
    const state = opsState({
      collab_enabled: true,
      running: {
        scope: 'classified_business_tasks', count: 1, observed_count: 1,
        items: [{ key: 'task:a', agent: 'codex', task_id: 'a', text: '接续原会话', role: 'business' }], excluded: [],
      },
      tasks: {
        tasks: [{ id: 'a', title: '接续原会话', status: 'doing', assignee: 'codex', source: { kind: 'manual' }, created_at: AT, updated_at: AT }],
        sprints: [], modules: [], project_meta: [],
      },
      layout: {
        modules: OPS.portrait.map(m => ({ ...m })),
        butler: { corner: 'br', min: false },
        landscape: { modules: OPS.landscape.map(m => ({ ...m })) },
      },
    } as Partial<WorkbenchState>)
    await renderLandscape(state)
    // 第四回合:那一格是项目时间带(不再收起),旧协作区不挂在里面 —— 全屏那一层照样单独打开。
    expect(OPS.landscape.find(m => m.id === 'projects')?.hidden).not.toBe(true)
    expect(document.querySelector('.ben-wb__projects')).toBeNull()
    fireEvent.click(await screen.findByRole('button', { name: '在协作区查看 接续原会话' }))
    expect(await screen.findByRole('dialog', { name: '协作区全屏' })).toBeInTheDocument()
  })
})
