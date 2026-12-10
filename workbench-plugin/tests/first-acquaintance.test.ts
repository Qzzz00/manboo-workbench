// @vitest-environment node
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { createOnboardingService } from '../src/server/onboarding.ts'
import { createAuthorizationService } from '../src/server/authorization.ts'
const roots: string[] = []
afterEach(async () => { await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true }))) })
async function fixture() {
 const root = await mkdtemp(join(tmpdir(), 'acquaintance-')); roots.push(root)
 const authorization = createAuthorizationService({ file: join(root, 'docs/记忆/授权.md') })
 let imports = 0
 const options = { file: join(root, 'onboarding.json'), repoRoot: root, agentsFile: join(root, 'AGENTS.md'), authorization,
  memories: { probeAll: async () => [{ family: 'claude', label: 'Claude', count: 1, left: [] }], importAll: async () => { imports++; return { written: ['docs/记忆/来自-Claude/test.md'], index: ['测试资料'], line: '已读取一份资料' } } } }
 const service = createOnboardingService(options); await service.load()
 return { root, service, authorization, imports: () => imports, reopen: async () => { const s = createOnboardingService(options); await s.load(); return s } }
}
it('无需称呼保存多个背景，恢复后保留；纠正替换目标', async () => {
 const f = await fixture(); await f.service.beginAcquaintance!()
 expect((await f.service.answer({ stage: 'opening', key: 'background', value: { work: '做反馈工具', project: '设计师反馈', goal: '试用版', work_type: 'product', ready: true } })).ok).toBe(true)
 expect(f.service.detail().acquaintance?.background.goal).toBe('试用版')
 const reopened = await f.reopen()
 expect(reopened.detail().nickname).toBeUndefined()
 expect((await reopened.correct({ stage: 'opening', key: 'background', value: { goal: '交互原型' } })).ok).toBe(true)
 expect(reopened.detail().acquaintance?.background.goal).toBe('交互原型')
 expect(await readFile(join(f.root, 'docs/记忆/用户.md'), 'utf8')).toContain('交互原型')
})
it('探索和直接任务均可就绪，不必造项目', async () => {
 for (const background of [{ exploring: true, ready: true }, { task: '整理这段反馈', ready: true }]) {
  const f = await fixture(); await f.service.beginAcquaintance!()
  await f.service.answer({ stage: 'opening', key: 'background', value: background })
  expect(f.service.detail().acquaintance?.ready).toBe(true)
  expect(f.service.detail().acquaintance?.background.project).toBeUndefined()
 }
})
it('初步认识不要求完整信息，仍不能伪造授权', async () => {
 const f = await fixture(); await f.service.beginAcquaintance!()
 expect((await f.service.answer({ stage: 'opening', key: 'background', value: { ready: true, work: '设计师' } })).ok).toBe(true)
 expect(f.service.detail().acquaintance?.ready).toBe(true)
 expect(f.service.detail().done).toBe(false)
 expect((await f.service.answer({ stage: 'opening', key: 'background', value: { read_session_content: true } })).ok).toBe(false)
})
it('一次读取独立于历史正文和持续许可，重试不重复导入，拒绝不读', async () => {
 const f = await fixture(); await f.service.beginAcquaintance!()
 await f.service.acquaintanceConsent!('once', false)
 expect(f.imports()).toBe(0)
 await f.service.acquaintanceConsent!('once', true)
 await f.service.acquaintanceConsent!('once', true)
 expect(f.imports()).toBe(1)
 const auth = await f.authorization.get()
 expect(auth.read_client_files.status).toBe('要问')
 expect(auth.read_session_content.status).toBe('要问')
 expect(auth.collect_client_memories.status).toBe('未答')
 await f.service.acquaintanceConsent!('continuous', true)
 expect((await f.authorization.get()).collect_client_memories.status).toBe('可以')
 await f.service.acquaintanceConsent!('continuous', false)
 expect((await f.authorization.get()).collect_client_memories.status).toBe('不可以')
})
it('后补和更改称呼沿用同一份记忆，不丢背景', async () => {
 const f = await fixture(); await f.service.beginAcquaintance!()
 await f.service.answer({ stage: 'opening', key: 'background', value: { work: '写文章', goal: '完成初稿' } })
 await f.service.correct({ stage: 'opening', key: 'background', value: { nickname: '小林' } })
 await f.service.correct({ stage: 'opening', key: 'nickname', value: '阿林' })
 const reopened = await f.reopen()
 expect(reopened.detail().nickname).toBe('阿林')
 expect(reopened.detail().acquaintance?.user_file).toBe('docs/记忆/用户.md')
 const body = await readFile(join(f.root, 'docs/记忆/用户.md'), 'utf8')
 expect(body).toContain('完成初稿'); expect(body).toContain('# 用户:阿林')
})
it('没有就绪不能结束；选择体验后持久保存最新版本', async () => {
 const f = await fixture(); await f.service.beginAcquaintance!()
 expect((await f.service.finishAcquaintance!('delegate')).ok).toBe(false)
 await f.service.answer({ stage: 'opening', key: 'background', value: { task: '整理反馈', goal: '旧目标', ready: true } })
 await f.service.correct({ stage: 'opening', key: 'background', value: { goal: '交互原型' } })
 await f.service.finishAcquaintance!('delegate')
 const reopened = await f.reopen()
 expect(reopened.detail().done).toBe(true)
 expect(reopened.detail().acquaintance?.experience).toBe('delegate')
 expect(reopened.detail().acquaintance?.background.goal).toBe('交互原型')
})
it('旧的未完成引导保留已经回答的项目和目标，不重新收集', async () => {
 const f = await fixture()
 const { writeFile } = await import('node:fs/promises')
 await writeFile(join(f.root, 'onboarding.json'), JSON.stringify({ version: 1, stage: 'authorization', plan: ['opening','branch','template','projects','authorization','done'], nickname: '小林', mode: 'existing', template: 'product', answers: { projects: { project: { 测试产品: { name: '测试产品', one_liner: '整理反馈', vision: '交互原型' } } } } }))
 const s = await f.reopen(); await s.beginAcquaintance!()
 expect(s.detail().acquaintance?.background).toMatchObject({ nickname: '小林', project: '测试产品', work: '整理反馈', goal: '交互原型' })
})
it('旧用户拒绝资料读取后不在新认识流程里重复询问', async () => {
 const f = await fixture()
 await f.authorization.set('read_client_files', '不可以', '2026-11-26')
 await f.service.beginAcquaintance!()
 expect(f.service.detail().acquaintance?.once).toBe('declined')
 expect((await f.authorization.get()).collect_client_memories.status).toBe('未答')
})
it('再次使用已有导入副本时，引用保留来源索引而不只看本次改写文件', async () => {
 const f = await fixture()
 const service = createOnboardingService({ file: join(f.root, 'again.json'), repoRoot: f.root, agentsFile: join(f.root, 'AGENTS.md'), authorization: f.authorization,
  memories: { importAll: async () => ({ written: [], index: [], line: '没有新的改动', copied: [{ dir: 'docs/记忆/来自-Claude' }] }) } })
 await service.load(); await service.beginAcquaintance!(); await service.acquaintanceConsent!('once', true)
 expect(service.detail().acquaintance?.references).toEqual(['docs/记忆/来自-Claude/来源.md'])
})
it('存在可用资料时先完成授权，再允许体验交接；拒绝不读取', async () => {
 const f=await fixture(); await f.service.beginAcquaintance!()
 await f.service.answer({stage:'opening',key:'background',value:{intent:'existing',work:'做产品',goal:'试用',ready:true,memory_helpful:true,asking_work:false}})
 expect(f.service.detail().acquaintance?.memory_sources).toEqual([{family:'claude',label:'Claude',count:1}])
 expect((await f.service.finishAcquaintance!('delegate')).ok).toBe(false)
 await f.service.acquaintanceConsent!('once',false)
 expect((await f.service.finishAcquaintance!('delegate')).ok).toBe(true)
 expect(f.imports()).toBe(0)
})

it('忽略授权继续交流后不重新询问，重开也保留询问记录', async()=>{
 const f=await fixture();await f.service.beginAcquaintance!()
 const value={intent:'existing',work:'做产品',goal:'试用',ready:true,memory_helpful:true,asking_work:false}
 await f.service.answer({stage:'opening',key:'background',value})
 const offered=f.service.detail().acquaintance!.memory_offer_revision
 expect(offered).toBe(1)
 await f.service.answer({stage:'opening',key:'background',value})
 const reopened=await f.reopen()
 expect(reopened.detail().acquaintance!.memory_offer_revision).toBe(offered)
 expect((await reopened.finishAcquaintance!('delegate')).ok).toBe(true)
})
it('用户继续说话即收起已询问授权，不依赖模型再次保存背景',async()=>{
 const f=await fixture();await f.service.beginAcquaintance!()
 await f.service.answer({stage:'opening',key:'background',value:{intent:'existing',work:'做产品',goal:'试用',ready:true,memory_helpful:true,asking_work:false}})
 await f.service.dismissAcquaintancePrompts!()
 const v=(await f.reopen()).detail().acquaintance!
 expect(v.memory_offer_revision).not.toBe(v.revision)
 expect(v.once).toBeUndefined()
 expect(f.imports()).toBe(0)
})
it.each([
 {intent:'existing',work:'做产品',ready:false,memory_helpful:true,asking_work:false},
 {intent:'existing',work:'做产品',goal:'试用',ready:true,memory_helpful:false,asking_work:false},
 {intent:'existing',work:'做产品',goal:'试用',ready:true,memory_helpful:true,asking_work:true},
 {intent:'fresh',work:'做产品',goal:'试用',ready:true,memory_helpful:true,asking_work:false},
])('条件不足时不检测资料、不记录授权询问 %#',async value=>{
 const f=await fixture();await f.service.beginAcquaintance!()
 await f.service.answer({stage:'opening',key:'background',value})
 const v=f.service.detail().acquaintance!
 expect(v.memory_sources).toBeUndefined()
 expect(v.memory_offer_revision).toBeUndefined()
})

it('根据真实任务、目标和当前意图返回推荐，纠正后可以改推荐', async () => {
 const { acquaintanceRecommendation } = await import('../src/firstAcquaintance.ts')
 const f = await fixture()
 await f.service.beginAcquaintance!()
 const reply = (value: unknown) => ({ stage: 'opening', key: 'background', value })
 const a = await f.service.answer(reply({ intent: 'existing', project: '设计师反馈工具', goal: '本周做试用版', recommendation: 'morning' }))
 expect(a).toMatchObject({ experience_recommendation: 'delegate' })
 expect(acquaintanceRecommendation(f.service.detail().acquaintance!.background)).toBe('delegate')
 const c = await f.service.correct(reply({ next_intent: 'news', news_focus: ['AI 行业动态'] }))
 expect(c).toMatchObject({ experience_recommendation: 'morning' })
 const b = await f.service.correct(reply({ next_intent: null, goal: null, asking_work: true }))
 expect(b).toMatchObject({ experience_recommendation: null })
})

it('任务草稿在原对话内完整替换，改选时保留草稿和资讯方向', async () => {
 const f = await fixture()
 await f.service.beginAcquaintance!()
 const record = (value: unknown) => ({ stage: 'opening', key: 'background', value })
 await f.service.answer(record({ project: '设计师反馈工具', goal: '本周试用', news_suggestions: ['同类工具更新'] }))
 await f.service.finishAcquaintance!('delegate', true)
 expect(f.service.detail().done).toBe(false)
 await f.service.answer(record({ task_draft: '批注、分享与汇总' }))
 await f.service.correct(record({ task_draft: '只做稿上批注。给试用者同一张稿，确认可定位并保存一条批注。' }))
 await f.service.finishAcquaintance!(undefined, true)
 await f.service.finishAcquaintance!('morning', true)
 expect(f.service.detail().acquaintance?.background.task_draft).not.toContain('分享')
 expect(f.service.detail().acquaintance?.background.news_suggestions).toEqual(['同类工具更新'])
})
