// @vitest-environment node
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { createModelService } from '../src/server/modelService.ts'
import { saveCredential, loadCredentials } from '../src/server/credentials.ts'
import { saveModelConfig, loadModelConfig } from '../src/server/modelConfig.ts'
const dirs: string[] = []
afterEach(async () => { await Promise.all(dirs.splice(0).map(p => rm(p, { recursive: true, force: true }))) })
async function setup(code = 200) {
  const dir = await mkdtemp(join(tmpdir(), 'model-connect-')); dirs.push(dir)
  const modelFile = join(dir, 'model.json'), credentialFile = join(dir, 'credentials.json')
  await saveModelConfig(modelFile, { mode: 'relay', relay_url: 'https://relay.test', relay_token: 'test-token', device_id: 'test-device' })
  await saveCredential(credentialFile, 'deepseek', 'test-old-key')
  const fetchImpl: typeof fetch = async url => String(url).endsWith('/usage')
    ? Response.json({ day: 'today', used_tokens: 1, daily_token_limit: 100, remaining_tokens: 99 })
    : Response.json({ choices: [{ message: { content: '在。' } }] }, { status: code })
  return { modelFile, credentialFile, service: createModelService({ modelFile, credentialFile, fetchImpl }) }
}
it('验证候选不改当前来源或已保存密钥；确认后才启用', async () => {
  const s = await setup()
  const before = await readFile(s.modelFile, 'utf8')
  const result = await s.service.verify({ mode: 'own', key: 'test-new-key' })
  expect(result.ok).toBe(true)
  expect(await readFile(s.modelFile, 'utf8')).toBe(before)
  expect((await loadCredentials(s.credentialFile)).deepseek).toBe('test-old-key')
  const applied = await s.service.activate(result.ticket!)
  expect(applied.ok).toBe(true)
  expect((await loadModelConfig(s.modelFile)).mode).toBe('own')
  expect((await loadCredentials(s.credentialFile)).deepseek).toBe('test-new-key')
  expect((await s.service.status()).own_connection).toBe('verified')
  expect((await s.service.activate(result.ticket!)).ok).toBe(false)
})
it.each([401, 402, 403, 429, 500])('验证失败 %s 保留原服务和密钥', async code => {
  const s = await setup(code)
  const result = await s.service.verify({ mode: 'own', key: 'test-invalid' })
  expect(result.ok).toBe(false)
  expect(result.ticket).toBeUndefined()
  expect((await loadModelConfig(s.modelFile)).mode).toBe('relay')
  expect((await loadCredentials(s.credentialFile)).deepseek).toBe('test-old-key')
})
it('验证后配置被其他入口修改，不应用过期候选', async () => {
  const s = await setup()
  const result = await s.service.verify({ mode: 'own', key: 'test-new-key' })
  await saveCredential(s.credentialFile, 'deepseek', 'test-concurrent-key')
  expect((await s.service.activate(result.ticket!)).ok).toBe(false)
  expect((await loadCredentials(s.credentialFile)).deepseek).toBe('test-concurrent-key')
})
it('取消验证不会生成可启用的候选', async () => {
  const s = await setup(); const controller = new AbortController(); controller.abort()
  const result = await s.service.verify({ mode: 'own', key: 'test-new-key' }, controller.signal)
  expect(result.ok).toBe(false)
  expect(result.ticket).toBeUndefined()
})
it('全新用户没有任何配置文件也能连接，且无需账号文件', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'model-fresh-')); dirs.push(dir)
  const service = createModelService({ modelFile: join(dir, 'model.json'), credentialFile: join(dir, 'credentials.json'), fetchImpl: async () => Response.json({ choices: [{ message: { content: '在。' } }] }) })
  const verified = await service.verify({ mode: 'own', key: 'test-first-key' })
  expect(verified.ok).toBe(true)
  expect((await service.activate(verified.ticket!)).ok).toBe(true)
  expect(await service.ready()).toBe(true)
})
it('同一配置验证失败会标注额度不足，不自动切到另一来源', async () => {
  const s = await setup(402)
  await s.service.verify({ mode: 'relay' })
  expect((await s.service.status()).relay_connection).toBe('quota')
  expect(await s.service.ready()).toBe(false)
  expect((await loadModelConfig(s.modelFile)).mode).toBe('relay')
})
it('网络异常与超时有可操作提示', async () => {
  const s = await setup()
  for (const name of ['TypeError', 'TimeoutError']) {
    const service = createModelService({ modelFile: s.modelFile, credentialFile: s.credentialFile, fetchImpl: async () => { const e = new Error(); e.name = name; throw e } })
    const result = await service.verify({ mode: 'own' })
    expect(result.ok).toBe(false)
    expect(result.message).toContain(name === 'TimeoutError' ? '超时' : '网络')
  }
})
