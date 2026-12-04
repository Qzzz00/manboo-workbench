import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { FirstUseStep } from '../src/client/firstrun/FirstUseStep.tsx'

afterEach(cleanup)

it('shows separate current capability and experience states, and lets users enter without trying anything', () => {
  const onFinish = vi.fn()
  const fetchImpl = vi.fn()
  render(<FirstUseStep desktopOnly accountMode="local" baseUrl="" fetchImpl={fetchImpl} onFinish={onFinish}
    view={{ day0: '2026-11-30', order: ['morning'], call_mode: 'desk',
      readiness: { model: 'ready', morning: 'ready', voice: 'missing' },
      paths: [{ path: 'morning', title: '早报', state: 'todo', say: '', oks: 0, fails: 0 }] }} />)
  expect(screen.getByRole('heading', { name: '我们可以开始了' })).toBeVisible()
  expect(screen.getByRole('region', { name: '文字早报' })).toHaveTextContent('已就绪')
  expect(screen.getByRole('region', { name: '语音播客' })).toHaveTextContent('待配置')
  fireEvent.click(screen.getByRole('button', { name: '进入工作台' }))
  expect(onFinish).toHaveBeenCalledOnce()
  expect(fetchImpl).not.toHaveBeenCalled()
})

it('keeps historic success separate from current errors and explains isolated login', () => {
  render(<FirstUseStep desktopOnly baseUrl="" fetchImpl={vi.fn()} onFinish={vi.fn()}
    caps={{ line: '', agents: [], cli_checks: { codex: { found: true, executable: true, login: 'no' }, claude: { found: false, login: 'unknown' } } }}
    view={{ day0: '2026-11-30', order: ['morning'], call_mode: 'desk',
      readiness: { model: 'unknown', morning: 'error', voice: 'missing', text_experienced: true, login_unavailable: '当前是独立验收环境，无法打开外部登录窗口。' },
      paths: [{ path: 'morning', title: '早报', state: 'ok', say: '', oks: 1, fails: 1 }] }} />)
  const text = screen.getByRole('region', { name: '文字早报' })
  expect(text).toHaveTextContent('当前连接异常')
  expect(text).toHaveTextContent('曾体验成功')
  expect(screen.getByRole('region', { name: '扩展任务执行' })).toHaveTextContent('等待登录')
  expect(screen.getByText('已找到后台工具。当前独立验收环境无法打开外部登录窗口。')).toBeVisible()
  expect(screen.queryByRole('button', { name: '连接 Codex' })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: '进入工作台' })).toBeEnabled()
})

it('keeps entry outside the scrollable capability list and gives retry and recheck separate actions', async () => {
  const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async () => new Response(JSON.stringify({ ok: true })))
  render(<FirstUseStep desktopOnly accountMode="local" baseUrl="" fetchImpl={fetchImpl} onFinish={vi.fn()}
    view={{ day0: '2026-11-30', order: ['morning'], call_mode: 'desk',
      readiness: { model: 'ready', morning: 'error', voice: 'missing', login_unavailable: '当前无法打开外部登录窗口。' },
      paths: [{ path: 'morning', title: '早报', state: 'todo', say: '', oks: 0, fails: 0 }] }} />)

  const list = screen.getByRole('region', { name: '当前能力' })
  expect(list).not.toContainElement(screen.getByRole('button', { name: '进入工作台' }))
  expect(screen.getByRole('region', { name: '扩展能力' })).toContainElement(screen.getByRole('region', { name: '文字早报' }))
  expect(screen.getByText(/当前验收环境无法直接打开语音配置/)).not.toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: '重新检测' }))
  await screen.findByText('检测已更新。')
  fireEvent.click(screen.getByRole('button', { name: '重试文字早报' }))
  expect(fetchImpl.mock.calls.map(([url]) => url)).toEqual(['/agents/caps/check', '/first-use/try'])
  await screen.findByRole('button', { name: '重试文字早报' })
})

it('separates the working report, AI daily, project search and podcast for a partial morning report', () => {
 render(<FirstUseStep desktopOnly baseUrl="" fetchImpl={vi.fn()} onFinish={vi.fn()}
   view={{ day0: '2026-11-30', order: ['morning'], call_mode: 'desk', paths: [], readiness: {
     model: 'ready', morning: 'error', voice: 'missing',
     morning_parts: { report: 'success', aihot: 'failed', projects: 'partial', podcast: 'disabled' },
   } }} />)
 expect(screen.getByRole('region', { name: '文字早报' })).toHaveTextContent('工作汇报已生成')
 expect(screen.getByRole('region', { name: '文字早报' })).toHaveTextContent('通用 AI 资讯获取失败')
 expect(screen.getByRole('region', { name: '文字早报' })).toHaveTextContent('项目相关资讯部分成功')
 expect(screen.getByRole('region', { name: '语音播客' })).toHaveTextContent('未开启')
 expect(screen.queryByText('当前连接异常')).toBeNull()
})

it('首次认识后的能力检查只介绍早报，已有资讯失败也不展示', () => {
 const fetchImpl = vi.fn()
 render(<FirstUseStep desktopOnly duringAcquaintance baseUrl="" fetchImpl={fetchImpl} onFinish={vi.fn()}
   view={{ day0: '2026-11-30', order: ['morning'], call_mode: 'desk', paths: [], readiness: {
     model: 'ready', morning: 'error', voice: 'missing', podcast_issue: 'synthesis', podcast_available: true,
     morning_parts: { report: 'success', aihot: 'failed', projects: 'partial', podcast: 'failed' },
   } }} />)
 expect(screen.getByRole('region', { name: '文字早报' })).toHaveTextContent('进入工作台后')
 expect(screen.queryByText(/获取失败|部分成功|汇报已生成|合成未成功/)).not.toBeInTheDocument()
 expect(screen.queryByRole('button', { name: /出一份早报|重试文字早报/ })).not.toBeInTheDocument()
 expect(screen.queryByLabelText('已有的播客')).not.toBeInTheDocument()
 expect(fetchImpl).not.toHaveBeenCalled()
})
