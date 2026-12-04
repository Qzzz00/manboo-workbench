// @vitest-environment node
import { expect, it, vi } from 'vitest'
import { sayOnboarding } from '../src/client/firstrun/firstRunApi.ts'
const response = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
it('明确未接收时重建会话并只补发一次', async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(response(409, { code: 'onboarding_session_missing', accepted: false, error: '断线' }))
    .mockResolvedValueOnce(response(200, { session_id: 'new' }))
    .mockResolvedValueOnce(response(200, { ok: true }))
  await sayOnboarding('http://local', '产品研发', fetcher)
  expect(fetcher.mock.calls.map(call => call[0])).toEqual(['http://local/onboarding/say', 'http://local/onboarding/session', 'http://local/onboarding/say'])
})
it('网络超时不自动重发', async () => {
  const fetcher = vi.fn().mockRejectedValue(new TypeError('network'))
  await expect(sayOnboarding('http://local', '产品研发', fetcher)).rejects.toThrow()
  expect(fetcher).toHaveBeenCalledTimes(1)
})
it('恢复失败保留错误且不补发用户消息', async () => {
  const fetcher = vi.fn().mockResolvedValueOnce(response(409, { code: 'onboarding_session_missing', accepted: false }))
    .mockResolvedValueOnce(response(503, { error: '服务暂不可用' }))
  await expect(sayOnboarding('http://local', '产品研发', fetcher)).rejects.toThrow('服务暂不可用')
  expect(fetcher).toHaveBeenCalledTimes(2)
})
it('普通409和模型错误不触发重连重发', async () => {
  const fetcher = vi.fn().mockResolvedValue(response(409, { code: 'model_alignment_failed', error: '模型未接通' }))
  await expect(sayOnboarding('http://local', '产品研发', fetcher)).rejects.toThrow('模型未接通')
  expect(fetcher).toHaveBeenCalledTimes(1)
})
it('补发再失败时不陷入恢复循环', async () => {
  const missing = () => response(409, { code: 'onboarding_session_missing', accepted: false, error: '连接中断' })
  const fetcher = vi.fn().mockResolvedValueOnce(missing()).mockResolvedValueOnce(response(200, { session_id: 'new' })).mockResolvedValueOnce(missing())
  await expect(sayOnboarding('http://local', '产品研发', fetcher)).rejects.toThrow('连接中断')
  expect(fetcher).toHaveBeenCalledTimes(3)
})
