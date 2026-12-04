import { describe, it, expect, vi } from 'vitest'
import { startOnboardingSession, sayOnboarding } from '../src/client/firstrun/firstRunApi.ts'
describe('首次认识的可理解错误提示', () => {
 it('网络断开不显示浏览器原文，也不重发', async () => {
  const fetcher = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'))
  await expect(sayOnboarding('http://local', '虚构任务', fetcher)).rejects.toMatchObject({ message: '暂时连不上工作台。请确认应用仍在运行，连接恢复后再继续。', retryable: false })
  expect(fetcher).toHaveBeenCalledTimes(1)
 })
 it('预算锁停不引导反复重连', async () => {
  const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({error:'本次验收已暂停，请查看验收入口的说明。',code:'budget_locked'}),{status:403}))
  await expect(startOnboardingSession('http://local', fetcher)).rejects.toMatchObject({retryable:false,code:'budget_locked'})
  expect(fetcher).toHaveBeenCalledTimes(1)
 })
})
import { modelSourceLine } from '../src/client/model.ts'
it('本机模拟来源明确标注零API费用，不把外部同名模型称为模拟', () => {
 const base = {mode:'own' as const, ready:true, own_model:'stage4-simulation', own_base_url:'http://127.0.0.1:19964/v1'}
 expect(modelSourceLine(base as Parameters<typeof modelSourceLine>[0])).toContain('资料均为虚构测试文件')
 expect(modelSourceLine({...base,own_base_url:'https://example.com'} as Parameters<typeof modelSourceLine>[0])).not.toContain('不产生 API 费用')
})
import {fetchModelStatus} from '../src/client/model.ts'
it('独立真实宿主的虚构资料标记通过状态转换保留',async()=>{
 const status=await fetchModelStatus('',(async()=>Response.json({mode:'own',ready:true,own_model:'deepseek-flash',own_base_url:'http://127.0.0.1:19944/v1',acceptance_fixture:true})) as typeof fetch)
 expect(modelSourceLine(status)).toContain('资料均为虚构测试文件')
})
