/**
 * 做产品模板的渲染结果不变(2026-11-28,自媒体布局重建的硬要求)。
 *
 * 自媒体那一套要在共用的渲染文件(Workbench.tsx / layout.ts / DockTabBar.tsx)里加「中间大区归一格模块」
 * 的分支。维护者拍板:PRODUCT_TEMPLATE 一字不改、做产品模板的渲染结果不变,对照用例必须钉住 —— 就是这一份。
 *
 * **快照是在改实现之前生成的**(只提交了测试的那一笔上跑一次,生成 `__snapshots__/` 再提交),
 * 之后实现怎么改,这两张骨架都必须逐字相同。骨架只记会影响排布的东西:标签、类名、`data-*`、
 * role / aria-label、行内样式(flex 占比)、模块标题;不记 id(useId)与会随时间变的文字。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, configure, render, screen, waitFor } from '@testing-library/react'
import { act } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { WorkbenchOverlay, type MinimalWebSocket, type WorkbenchOverlayProps } from '../src/client/Workbench.tsx'
import { createWorkbenchStore } from '../src/client/store.ts'
import type { WorkbenchState } from '../src/protocol.ts'
import { PRODUCT_TEMPLATE } from '../src/templates.ts'
import { templateStateView } from '../src/server/templateStore.ts'
import { UNUSED_STANDARD_PROPS } from './helpers/standardProps.ts'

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
  setViewport(REAL_WIDTH, REAL_HEIGHT)
  window.history.replaceState(null, '', '/')
})

function fakeWebSocket(): (url: string) => MinimalWebSocket {
  return () => ({ onmessage: null, onclose: null, close: () => {} })
}

function productState(): WorkbenchState {
  return {
    agents: [{ id: 'dsh', online: true, connected: true, waiting: 0, running: 0 }],
    sessions: [],
    quota: {},
    now: '2026-11-28T10:00:00+08:00',
    stale: false,
    dock: { stack: [{ key: 'claude', label: 'Claude', running: true, current: true }] },
    template: templateStateView(PRODUCT_TEMPLATE, { hasBackup: false }),
    layout: {
      modules: PRODUCT_TEMPLATE.portrait.map(m => ({ ...m })),
      butler: { corner: 'br', min: true },
      landscape: { modules: PRODUCT_TEMPLATE.landscape.map(m => ({ ...m })) },
    },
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

const KEPT_ATTRS = ['class', 'role', 'aria-label', 'aria-selected', 'aria-hidden', 'style', 'hidden', 'draggable', 'type']

/** 一棵 DOM 的排布骨架:一行一个元素,缩进表示层级。只记会影响排布的属性;文字只记模块标题。 */
function skeleton(root: Element, depth = 0, out: string[] = []): string[] {
  const tag = root.tagName.toLowerCase()
  if (tag === 'style' || tag === 'script') return out
  const attrs: string[] = []
  for (const name of KEPT_ATTRS) {
    const value = root.getAttribute(name)
    if (value !== null) attrs.push(`${name}="${value}"`)
  }
  for (const attr of [...root.attributes].filter(one => one.name.startsWith('data-')).sort((a, b) => a.name.localeCompare(b.name))) {
    attrs.push(`${attr.name}="${attr.value}"`)
  }
  const title = root.classList.contains('ben-wb__ttl') ? ` «${root.textContent ?? ''}»` : ''
  out.push(`${'  '.repeat(depth)}<${tag}${attrs.length === 0 ? '' : ` ${attrs.join(' ')}`}>${title}`)
  if (tag === 'svg') return out
  for (const child of [...root.children]) skeleton(child, depth + 1, out)
  return out
}

/** 等异步取数都落地再拍骨架(假 fetch 立即回,一两拍就静了):拍早了会把「还在读」的那一帧拍进去。 */
async function settle(): Promise<void> {
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 300)) })
}

function bodySkeleton(): string {
  const parts: string[] = []
  for (const selector of ['.ben-wb__layoutbar', '.ben-wb__body']) {
    const node = document.querySelector(selector)
    parts.push(`== ${selector}`, ...(node === null ? ['(不在)'] : skeleton(node)))
  }
  return parts.join('\n')
}

describe('做产品模板:渲染结果与改动前逐字相同', () => {
  it('横屏(2560×1440)骨架', async () => {
    setViewport(2560, 1440)
    render(<WorkbenchOverlay {...props(productState())} />)
    await screen.findByRole('heading', { name: '工作台' })
    await waitFor(() => expect(document.querySelector('.ben-wb__land-deck')).not.toBeNull())
    await settle()
    expect(document.querySelector('.ben-wb__land-stage[data-stage-owner]')).toBeNull()
    expect(bodySkeleton()).toMatchSnapshot()
  })

  it('竖屏(1200×1900)骨架', async () => {
    setViewport(1200, 1900)
    render(<WorkbenchOverlay {...props(productState())} />)
    await screen.findByRole('heading', { name: '工作台' })
    await waitFor(() => expect(document.querySelector('.ben-wb__body[data-orientation="portrait"]')).not.toBeNull())
    await settle()
    expect(bodySkeleton()).toMatchSnapshot()
  })
})
