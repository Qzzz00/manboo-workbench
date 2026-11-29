/**
 * 协作区收编(2026-11-29 自媒体布局第四回合 E + 验收口径 4 / 6 / 9):工作台里那一格怎么换。
 *
 * - 自媒体模板:原「协作区」那一格(项目区 `projects`)就是新页面「项目时间带」,横屏在右侧栏顶上、默认展开;
 *   工具条里不再有「协作区」;窗口槽里那颗去协作区的键撤掉;旧协作区全部功能收在「展开完整协作区」那一层(不删,只折叠);
 * - 「现在」一行的红点点开 = 展开悬浮窗(「等你确认」那一堆在那里答,复用现有链路);
 * - 做产品模板:这一页不出现,项目区那一格、窗口槽里「打开协作区」逐字照旧(另有 client-product-guard-20261128 的骨架快照钉着)。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { act } from 'react'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { WorkbenchOverlay, type MinimalWebSocket, type WorkbenchOverlayProps } from '../src/client/Workbench.tsx'
import { createWorkbenchStore } from '../src/client/store.ts'
import { TIMELINE_COPY } from '../src/client/timelineModel.ts'
import type { SessionView, TemplateStateView, WorkbenchState } from '../src/protocol.ts'
import { PRODUCT_TEMPLATE } from '../src/templates.ts'
import { templateStateView } from '../src/server/templateStore.ts'
import { loadLegacyOpsLayoutTemplate, loadStarterLayoutTemplate } from './helpers/starterLayer.ts'
import { UNUSED_STANDARD_PROPS } from './helpers/standardProps.ts'

const OPS = await loadStarterLayoutTemplate()
/** 重建前那一份运营排布(冻结的夹具,id 也是 ops,没写 projects_cell)。 */
const LEGACY_OPS = await loadLegacyOpsLayoutTemplate()

configure({ asyncUtilTimeout: 5_000 })

const REAL_WIDTH = window.innerWidth
const REAL_HEIGHT = window.innerHeight
// jsdom 没有 ResizeObserver;协作区量宽度要用它(同 client-ops-stage-20261128 那份的桩)。
const realResizeObserver = globalThis.ResizeObserver
beforeAll(() => { globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never })
afterAll(() => { globalThis.ResizeObserver = realResizeObserver })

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

const AT = new Date(2026, 10, 29, 18, 0).toISOString()
const TASKS = { tasks: [], sprints: [], modules: [], project_meta: [] }

function opsState(over: Partial<WorkbenchState> = {}): WorkbenchState {
  const template: TemplateStateView = templateStateView(OPS, { butlerCwd: '/Users/example/运营', hasBackup: true })
  return {
    agents: [{ id: 'dsh', online: true, connected: true, waiting: 0, running: 0 }],
    sessions: [],
    quota: {},
    now: AT,
    stale: false,
    dock: { stack: [{ key: 'codex', label: 'ChatGPT', running: true, current: true }] },
    template,
    collab_enabled: true,
    tasks: TASKS,
    layout: {
      modules: OPS.portrait.map(m => ({ ...m })),
      butler: { corner: 'br', min: true },
      landscape: { modules: OPS.landscape.map(m => ({ ...m })) },
    },
    ...over,
  } as WorkbenchState
}

function productState(over: Partial<WorkbenchState> = {}): WorkbenchState {
  return {
    agents: [{ id: 'dsh', online: true, connected: true, waiting: 0, running: 0 }],
    sessions: [],
    quota: {},
    now: AT,
    stale: false,
    dock: { stack: [{ key: 'claude', label: 'Claude', running: true, current: true }] },
    template: templateStateView(PRODUCT_TEMPLATE, { hasBackup: false }),
    collab_enabled: true,
    tasks: TASKS,
    layout: {
      modules: PRODUCT_TEMPLATE.portrait.map(m => ({ ...m })),
      butler: { corner: 'br', min: true },
      landscape: { modules: PRODUCT_TEMPLATE.landscape.map(m => ({ ...m })) },
    },
    ...over,
  } as WorkbenchState
}

function props(state: WorkbenchState): WorkbenchOverlayProps {
  const instance = createWorkbenchStore().create()
  const workspaceState = {
    items: [], phase: 'ready', archivedSessionIds: [], state: 'idle', error: null,
    baselinesReady: true, recentWorkspaceId: undefined,
  }
  const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') return { ok: true, json: async () => ({ ok: true }) }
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

async function renderLandscape(state: WorkbenchState): Promise<void> {
  setViewport(2560, 1440)
  render(<WorkbenchOverlay {...props(state)} />)
  await screen.findByRole('heading', { name: '工作台' })
  await waitFor(() => expect(document.querySelector('.ben-wb__land-stage')).not.toBeNull())
}

function regionTitles(selector: string): string[] {
  const region = document.querySelector(selector)
  if (region === null) return []
  return [...region.querySelectorAll('.ben-wb__ttl')].map(node => node.textContent ?? '')
}

/** 窗口槽里有一扇窗、但不在台前:槽体里是「这会儿没有应用窗在台前」那一句(去协作区的键就挂在这一句后面)。 */
const IDLE_DOCK = { stack: [{ key: 'codex', label: 'ChatGPT', running: true, current: false }] }

describe('自媒体模板:协作区那一格收编成「项目时间带」', () => {
  it('★ 新页面就在原协作区的位置(横屏右侧栏顶上)、默认展开;下面照旧 今日待办 · 目标 / 数据复盘', async () => {
    await renderLandscape(opsState())
    expect(regionTitles('.ben-wb__land-side')).toEqual(['项目时间带', '今日待办 · 目标', '数据复盘'])
    expect(document.querySelector('[data-module-box=projects] .ben-wb__tl')).not.toBeNull()
    // 旧协作区不挂在这一格里了(平时不出现)。
    expect(document.querySelector('.ben-wb__projects')).toBeNull()
  })

  it('★ 工具条里不再有「协作区」;收起的只剩消耗数据 / 余额', async () => {
    await renderLandscape(opsState())
    const bar = screen.getByRole('group', { name: '已收起的模块' })
    const chips = within(bar).getAllByRole('button').map(one => one.getAttribute('aria-label') ?? '')
    expect(chips.sort()).toEqual(['消耗数据 展开', '余额 / 额度 展开'].sort())
  })

  it('★ 窗口槽里那颗去协作区的键撤掉了', async () => {
    await renderLandscape(opsState({ dock: IDLE_DOCK } as Partial<WorkbenchState>))
    fireEvent.click(screen.getByRole('tab', { name: '窗口槽' }))
    expect(await screen.findByText(/这会儿没有应用窗在台前/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '打开协作区' })).toBeNull()
  })

  it('★「展开完整协作区」打开旧协作区全部功能(全屏那一层;不删,只折叠)', async () => {
    await renderLandscape(opsState())
    fireEvent.click(await screen.findByRole('button', { name: TIMELINE_COPY.fullCollab }))
    expect(await screen.findByRole('dialog', { name: '协作区全屏' })).toBeInTheDocument()
  })

  it('★「现在」一行有人在等你:红点点开 = 展开悬浮窗(等你确认那一堆在那里答)', async () => {
    const waiting = {
      agent: 'claude', session_id: 's-9', project: '回响实验室', status: 'waiting', elapsed_sec: 60, unread: false, updated_at: AT,
      ask: { kind: 'choose', question: '用哪一版封面?', since: AT, by: 'rules' },
    } as SessionView
    await renderLandscape(opsState({ sessions: [waiting] } as Partial<WorkbenchState>))
    expect(document.querySelector('.ben-wb__butler')).toHaveAttribute('data-min', 'true')
    fireEvent.click(await screen.findByRole('button', { name: 'Claude 在等你,点开回答' }))
    await waitFor(() => expect(document.querySelector('.ben-wb__butler')).toHaveAttribute('data-min', 'false'))
  })
})

describe('换不换只认模板里写的 projects_cell(不按 id、不按标题)', () => {
  it('重建前那一份运营排布(id 也是 ops,没写 projects_cell):项目区那一格照旧,没有时间带', async () => {
    const template = templateStateView(LEGACY_OPS, { butlerCwd: '/Users/example/运营', hasBackup: true })
    await renderLandscape(opsState({
      template,
      layout: {
        modules: LEGACY_OPS.portrait.map(m => ({ ...m })),
        butler: { corner: 'br', min: true },
        landscape: { modules: LEGACY_OPS.landscape.map(m => ({ ...m })) },
      },
    } as Partial<WorkbenchState>))
    expect(document.querySelector('.ben-wb__tl')).toBeNull()
    expect(document.querySelector('.ben-wb__projects')).not.toBeNull()
  })

  it('他把那一格改了名(标题盖在模板上):还是时间带', async () => {
    const template = templateStateView(OPS, { butlerCwd: '/Users/example/运营', hasBackup: true })
    await renderLandscape(opsState({ template: { ...template, module_titles: { ...template.module_titles, projects: '今天谁在干嘛' } } } as Partial<WorkbenchState>))
    expect(regionTitles('.ben-wb__land-side')[0]).toBe('今天谁在干嘛')
    expect(document.querySelector('[data-module-box=projects] .ben-wb__tl')).not.toBeNull()
  })
})

describe('做产品模板:这一页不出现,其余逐字照旧', () => {
  it('★ 项目区还是项目区那一格,没有时间带', async () => {
    await renderLandscape(productState())
    expect(document.querySelector('.ben-wb__tl')).toBeNull()
    expect(screen.queryByText(TIMELINE_COPY.title)).toBeNull()
    expect(document.querySelector('.ben-wb__projects')).not.toBeNull()
  })

  it('窗口槽里「打开协作区」照旧在(只在自媒体那一套撤掉)', async () => {
    await renderLandscape(productState({ dock: IDLE_DOCK } as Partial<WorkbenchState>))
    expect(await screen.findByRole('button', { name: '打开协作区' })).toBeInTheDocument()
  })
})
