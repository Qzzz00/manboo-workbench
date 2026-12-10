import '@testing-library/jest-dom/vitest'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { FirstUseStep } from '../src/client/firstrun/FirstUseStep.tsx'
import type { FirstUseView } from '../src/mainPaths.ts'
import type { AgentCapsView, AgentDesktopCheck, AgentCliCheck, ButlerView } from '../src/protocol.ts'

afterEach(cleanup)

const view: FirstUseView = {
  day0: '2026-11-30', call_mode: 'desk', order: ['delegate', 'morning'], paths: [],
  readiness: { model: 'ready', voice: 'missing', morning: 'ready' },
}
const basic = { desktopOnly: true, accountMode: 'local' as const, baseUrl: '', onFinish: vi.fn() }
const absent = { found: false, login: 'unknown' } as const
const logged = { found: true, executable: true, login: 'yes' } as const
const signedOut = { found: true, executable: true, login: 'no' } as const
function capsFor(family: 'codex' | 'claude', desktop: AgentDesktopCheck, cli: AgentCliCheck, edit = false): AgentCapsView {
  return {
    line: '', desktop_checks: { [family]: desktop }, cli_checks: { [family]: cli },
    agents: [{ family, title: family, line: '', cells: {
      chat: { state: 'ok', note: '', via: 'window' }, collect: { state: 'ok', note: '' },
      edit: edit ? { state: 'ok', note: '', via: 'cli' } : { state: 'no', note: '' },
    } }],
  }
}

function openGuide(name: string) {
  const summary = screen.getByText(name, { selector: 'summary', exact: true })
  const details = summary.closest('details')!
  expect(details).not.toHaveAttribute('open')
  fireEvent.click(summary)
  expect(details).toHaveAttribute('open')
  return within(details)
}

it.each([
  ['codex', 'missing', absent, false, '待连接', '如何连接 Codex', /下载 Codex/],
  ['codex', 'no_input', absent, false, '需要完成连接', '如何连接 Codex', /没有找到可用的对话输入框/],
  ['codex', 'ready', absent, false, '桌面连接已就绪', '了解后台执行', /Codex CLI 官方安装说明/],
  ['codex', 'missing', signedOut, false, '等待登录', '如何连接 Codex', /Codex 官方登录说明/],
  ['codex', 'missing', logged, true, '后台执行已就绪', '查看 Codex 可用能力', /可以交代后台任务/],
  ['codex', 'ready', logged, true, '已就绪', '查看 Codex 可用能力', /可以交代后台任务/],
  ['claude', 'missing', absent, false, '待连接', '如何连接 Claude', /下载 Claude/],
  ['claude', 'permission', absent, false, '需要检查连接', '如何连接 Claude', /查看辅助功能权限说明/],
  ['claude', 'ready', absent, false, '桌面连接已就绪', '了解后台执行', /Claude Code 官方安装说明/],
  ['claude', 'missing', signedOut, false, '等待登录', '如何连接 Claude', /Claude 官方登录说明/],
  ['claude', 'missing', { ...logged, issue: 'proxy' }, false, '需要检查执行条件', '如何连接 Claude', /配置的中转服务暂时连不上/],
  ['claude', 'ready', logged, true, '已就绪', '查看 Claude 可用能力', /可以交代后台任务/],
] as const)('%s %s: %s %s → %s', (family, desktop, cli, edit, label, title, body) => {
  render(<FirstUseStep {...basic} caps={capsFor(family, { status: desktop }, cli, edit)} view={view} fetchImpl={vi.fn()} />)
  const name = family === 'codex' ? 'Codex' : 'Claude'
  expect(within(screen.getByRole('region', { name: '扩展任务执行' })).getByText(label, { selector: '.ben-wb__firstuse-status', exact: true })).toBeVisible()
  const guide = openGuide(title)
  expect(guide.getByText(body)).toBeVisible()
  expect(guide.getByRole('button', { name: '重新检测 ' + name })).toBeVisible()
  if (label === '已就绪' || label === '后台执行已就绪' || label === '等待登录') {
    expect(guide.queryByRole('link', { name: /安装|下载/ })).toBeNull()
  }
})

it('distinguishes isolated login and uses the existing login action where supported', async () => {
  const caps = capsFor('codex', { status: 'unavailable' }, signedOut)
  const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ ok: true, note: '登录窗口已打开' })))
  const { rerender } = render(<FirstUseStep {...basic} caps={caps} view={{ ...view,
    readiness: { ...view.readiness!, login_unavailable: '当前是独立验收环境，无法打开外部登录窗口。' },
  }} fetchImpl={fetchImpl} />)
  expect(screen.getByText(/独立验收环境.*无法打开外部登录窗口/)).toBeVisible()
  expect(screen.queryByRole('button', { name: '连接 Codex' })).toBeNull()
  rerender(<FirstUseStep {...basic} caps={caps} view={view} fetchImpl={fetchImpl} />)
  fireEvent.click(screen.getByRole('button', { name: '连接 Codex' }))
  await screen.findByText('登录窗口已打开')
  expect(fetchImpl).toHaveBeenCalledWith('/agents/login', expect.objectContaining({ method: 'POST' }))
})

it('rechecks the actual desktop and background connection, preserves other status and closes resolved setup', async () => {
  let finish!: (res: Response) => void
  const fetchImpl = vi.fn<typeof fetch>().mockImplementation(() => new Promise(resolve => { finish = resolve }))
  const caps = { ...capsFor('codex', { status: 'no_input' }, absent) }
  const other = capsFor('claude', { status: 'permission' }, absent)
  const combine = (one: AgentCapsView): AgentCapsView => ({ ...one, agents: [...one.agents, ...other.agents],
    desktop_checks: { ...one.desktop_checks, ...other.desktop_checks }, cli_checks: { ...one.cli_checks, ...other.cli_checks } })
  render(<FirstUseStep {...basic} caps={combine(caps)} view={view} fetchImpl={fetchImpl} />)
  const guide = openGuide('如何连接 Codex')
  fireEvent.click(guide.getByRole('button', { name: '重新检测 Codex' }))
  expect(screen.getByText('正在检测')).toBeVisible()
  expect(screen.getByText('需要检查连接')).toBeVisible()
  expect(fetchImpl).toHaveBeenCalledWith('/agents/caps/check', expect.objectContaining({
    method: 'POST', body: JSON.stringify({ families: ['codex'], window: true, capabilities_only: true }),
  }))
  await act(async () => finish(new Response(JSON.stringify(combine(capsFor('codex', { status: 'ready' }, logged, true))))))
  expect(screen.getByText('查看 Codex 可用能力').closest('details')).not.toHaveAttribute('open')
  expect(screen.getByText('需要检查连接')).toBeVisible()
})

it('keeps the last known result and explains a failed recheck', async () => {
  const fetchImpl = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('Failed to fetch'))
  render(<FirstUseStep {...basic} caps={capsFor('codex', { status: 'open' }, absent)} view={view} fetchImpl={fetchImpl} />)
  fireEvent.click(openGuide('如何连接 Codex').getByRole('button', { name: '重新检测 Codex' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('暂时连不上工作台')
  expect(screen.queryByText(/Failed to fetch/)).toBeNull()
  expect(screen.getByText('需要完成连接')).toBeVisible()
})

const voice = (ready: boolean): ButlerView => ({ running: true, port: 8792, tts: { source: ready ? 'settings' : 'none', ready } })

it.each([
  ['local', false, {}, '待配置', /本机账号也可以配置/],
  ['local', true, {}, '已配置', /实际出一份早报/],
  ['cloud', false, {}, '待配置', /设备已连接中转/],
  ['local', true, { podcast_issue: 'synthesis' }, '合成未成功', /上次语音合成未成功/],
  ['local', true, { podcast_enabled: false }, '播客未开启', /做成一段可听的播客/],
  ['local', true, { podcast_available: true }, '已有音频', /已有一期音频/],
] as const)('voice %s/%s %s → %s', (accountMode, ready, extra, label, reason) => {
  render(<FirstUseStep {...basic} accountMode={accountMode} butler={voice(ready)}
    view={{ ...view, readiness: { ...view.readiness!, ...extra } }} fetchImpl={vi.fn()} />)
  expect(screen.getByRole('region', { name: '语音播客' })).toHaveTextContent(label)
  expect(openGuide(ready ? '查看语音播客设置' : '如何开启语音播客').getByText(reason)).toBeVisible()
  if ('podcast_available' in extra) expect(screen.getByLabelText('已有的播客')).toHaveAttribute('src', '/feed/podcast')
})

it('hides unsupported voice controls in the isolated host and rechecks without generating audio', async () => {
  const fetchImpl = vi.fn<typeof fetch>().mockImplementation(async input => new Response(JSON.stringify(input === '/butler/status'
    ? { ...voice(true), tts: { source: 'server', ready: true } } : { view })))
  render(<FirstUseStep {...basic} butler={voice(false)} view={{ ...view, readiness: { ...view.readiness!, login_unavailable: '隔离' } }} fetchImpl={fetchImpl} />)
  const guide = openGuide('如何开启语音播客')
  expect(guide.getByText(/当前验收环境无法直接打开语音配置/)).toBeVisible()
  expect(guide.queryByRole('button', { name: /打开配置/ })).toBeNull()
  fireEvent.click(guide.getByRole('button', { name: '重新检测语音播客' }))
  await screen.findByText('语音状态已更新。')
  expect(fetchImpl.mock.calls.map(([url]) => url)).toEqual(['/butler/status', '/first-use'])
  expect(screen.getByRole('region', { name: '语音播客' })).toHaveTextContent('已配置')
})
