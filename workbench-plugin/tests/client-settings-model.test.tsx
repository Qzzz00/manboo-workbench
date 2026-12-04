import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ModelPanel } from '../src/client/ModelPanel.tsx'
import { connectionLabel, formatTokens, usagePercent } from '../src/client/model.ts'
afterEach(cleanup)
const own = { mode: 'own', relay_configured: false, ready: false, own_key_configured: false, own_base_url: 'https://api.deepseek.com/v1', own_model: 'deepseek-v4-flash' }
function api(initial = own, verifyOK = true) {
  return vi.fn(async (url: RequestInfo | URL) => {
    if (String(url).endsWith('/verify')) return Response.json(verifyOK ? { ok: true, ticket: 'test-ticket' } : { ok: false, message: '密钥未通过验证，请重新复制。' })
    if (String(url).endsWith('/activate')) return Response.json({ status: { ...own, ready: true, own_key_configured: true, own_connection: 'verified' }, hints: [] })
    return Response.json(initial)
  })
}
it('无 Manboo 服务时直接显示 DeepSeek；地址和模型名默认隐藏', async () => {
  const fetchImpl = api(); render(<ModelPanel baseUrl="http://test" fetchImpl={fetchImpl} />)
  await screen.findByLabelText('模型服务的密钥')
  expect(screen.queryByText('使用 Manboo 提供的服务')).toBeNull()
  expect(screen.queryByLabelText('模型服务的地址')).toBeNull()
  expect(screen.getByRole('link', { name: /开放平台/ })).toHaveAttribute('href', 'https://platform.deepseek.com/api_keys')
  expect(screen.getByRole('button', { name: '连接并验证' })).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: /高级配置/ }))
  fireEvent.change(screen.getByLabelText('模型服务的地址'), { target: { value: 'https://custom.test/v1' } })
  fireEvent.blur(screen.getByLabelText('模型服务的地址'))
  expect(fetchImpl).toHaveBeenCalledTimes(1)
})
it('连接先验证再启用，成功通知首次流程并清空输入', async () => {
  const fetchImpl = api(), connected = vi.fn(); render(<ModelPanel baseUrl="http://test" fetchImpl={fetchImpl} onConnected={connected} />)
  fireEvent.change(await screen.findByLabelText('模型服务的密钥'), { target: { value: 'test-draft-key' } })
  fireEvent.click(screen.getByRole('button', { name: '连接并验证' }))
  await waitFor(() => expect(connected).toHaveBeenCalledOnce())
  expect(fetchImpl.mock.calls.map(c => String(c[0]))).toEqual(['http://test/model', 'http://test/model/verify', 'http://test/model/activate'])
  expect(screen.getByLabelText('模型服务的密钥')).toHaveValue('')
})
it('失败保留输入，允许重试且不调用启用接口', async () => {
  const fetchImpl = api(own, false); render(<ModelPanel baseUrl="http://test" fetchImpl={fetchImpl} />)
  fireEvent.change(await screen.findByLabelText('模型服务的密钥'), { target: { value: 'test-draft-key' } })
  fireEvent.click(screen.getByRole('button', { name: '连接并验证' }))
  await screen.findByText(/密钥未通过验证/)
  expect(screen.getByLabelText('模型服务的密钥')).toHaveValue('test-draft-key')
  expect(fetchImpl.mock.calls.some(c => String(c[0]).endsWith('/activate'))).toBe(false)
})
it('取消后不启用；保留输入与原有服务', async () => {
  const fetchImpl = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    if (String(url).endsWith('/verify')) return new Promise<Response>((_, reject) => init!.signal!.addEventListener('abort', () => reject(new DOMException('取消', 'AbortError'))))
    return Response.json(own)
  })
  render(<ModelPanel baseUrl="http://test" fetchImpl={fetchImpl} />)
  fireEvent.change(await screen.findByLabelText('模型服务的密钥'), { target: { value: 'test-draft-key' } })
  fireEvent.click(screen.getByRole('button', { name: '连接并验证' }))
  fireEvent.click(await screen.findByRole('button', { name: '取消验证' }))
  await screen.findByText(/已取消验证/)
  expect(fetchImpl).toHaveBeenCalledTimes(2)
})
it('旧用户的有效选择保持不变；查看页面不发送模型请求', async () => {
  const fetchImpl = api({ ...own, ready: true, own_key_configured: true })
  render(<ModelPanel baseUrl="http://test" fetchImpl={fetchImpl} />)
  await screen.findByText(/当前正在使用/)
  expect(fetchImpl).toHaveBeenCalledTimes(1)
})
it('状态与真实分母明确区分', () => {
  expect(connectionLabel({ ...own, mode: 'relay', relay_url: '', relay_token_configured: true, own_key_configured: true, own_connection: 'verified' }, 'own')).toBe('已验证，未启用')
  expect(formatTokens(12000)).toBe('1.2 万')
  expect(usagePercent({ day: '', used_tokens: 200, daily_token_limit: 100, remaining_tokens: 0 })).toBe(100)
})
it('保留已有 DeepSeek 剪贴板引导，只提示检测结果，不回显密钥', async () => {
  render(<ModelPanel baseUrl="http://test" fetchImpl={api()} readClipboard={async () => 'sk-demo-not-a-real-key'} />)
  fireEvent.click(await screen.findByRole('button', { name: '检测到 API Key，填入' }))
  expect(screen.getByLabelText('模型服务的密钥')).toHaveValue('sk-demo-not-a-real-key')
  expect(document.body.textContent).not.toContain('sk-demo-not-a-real-key')
})
it('读取剪贴板失败可继续手动粘贴，不中断配置', async () => {
  render(<ModelPanel baseUrl="http://test" fetchImpl={api()} readClipboard={async () => { throw new Error('denied') }} />)
  fireEvent.click(await screen.findByRole('button', { name: '粘贴' }))
  expect(await screen.findByText(/使用粘贴快捷键/)).toBeInTheDocument()
  expect(screen.getByLabelText('模型服务的密钥')).toBeEnabled()
})
it('选择 Manboo 不立即切换，验证失败仍保留自有服务', async () => {
  const fetchImpl = api({ ...own, mode: 'own', relay_configured: true, ready: true, own_key_configured: true }, false)
  render(<ModelPanel baseUrl="http://test" fetchImpl={fetchImpl} />)
  fireEvent.click(await screen.findByRole('checkbox', { name: '使用 Manboo 提供的服务' }))
  expect(fetchImpl).toHaveBeenCalledTimes(1)
  fireEvent.click(screen.getByRole('button', { name: '连接并验证' }))
  await screen.findByText(/密钥未通过验证/)
  expect(fetchImpl.mock.calls.some(c => String(c[0]).endsWith('/activate'))).toBe(false)
  expect(screen.getByText(/当前使用：deepseek/)).toBeInTheDocument()
})
