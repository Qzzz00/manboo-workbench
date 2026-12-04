// @vitest-environment node
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { createOnboardingService } from '../src/server/onboarding.ts'
import { createAuthorizationService } from '../src/server/authorization.ts'
import { startWorkbenchServer, type WorkbenchServer } from '../src/server/http.ts'
import { createWorkbenchService } from '../src/server/service.ts'
const roots: string[] = [], servers: WorkbenchServer[] = []
afterEach(async () => { for (const s of servers.splice(0)) await s.close(); for (const r of roots.splice(0)) await rm(r, { force: true, recursive: true }) })
it('实际 HTTP：背景更正、授权拒绝、一次读取、撤销和体验选择分别生效', async () => {
 const root = await mkdtemp(join(tmpdir(), 'stage4-http-')); roots.push(root)
 const authorization = createAuthorizationService({ file: join(root, 'docs/记忆/授权.md') })
 let reads = 0
 const onboarding = createOnboardingService({ file: join(root, 'onboarding.json'), repoRoot: root, agentsFile: join(root, 'AGENTS.md'), authorization,
  memories: { importAll: async () => { reads++; return { written: [], index: [], line: '没有新增资料' } } } })
 await onboarding.load()
 const server = await startWorkbenchServer({ port: 0, service: createWorkbenchService(), onboarding, tickIntervalMs: 0, heartbeatMs: 0 }); servers.push(server)
 const base = `http://127.0.0.1:${server.port}`
 const post = (path: string, body: unknown, origin = true) => fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', ...(origin ? { origin: base } : {}) }, body: JSON.stringify(body) })
 expect((await post('/onboarding/acquaintance', {})).status).toBe(200)
 expect((await post('/onboarding/acquaintance/consent', { kind: 'once', allowed: true }, false)).status).toBe(403)
 expect(reads).toBe(0)
 expect((await post('/onboarding/answer', { stage: 'opening', key: 'background', value: { task: '写原型说明', goal: '初稿', ready: true } })).status).toBe(200)
 expect((await post('/onboarding/correct', { stage: 'opening', key: 'background', value: { goal: '完整说明' } })).status).toBe(200)
 await post('/onboarding/acquaintance/consent', { kind: 'once', allowed: false }); expect(reads).toBe(0)
 await post('/onboarding/acquaintance/consent', { kind: 'once', allowed: true }); expect(reads).toBe(1)
 await post('/onboarding/acquaintance/consent', { kind: 'continuous', allowed: true })
 await post('/onboarding/acquaintance/consent', { kind: 'continuous', allowed: false })
 expect((await authorization.get()).collect_client_memories.status).toBe('不可以')
 expect((await authorization.get()).read_session_content.status).toBe('要问')
 expect((await post('/onboarding/acquaintance/experience', { path: 'delegate' })).status).toBe(200)
 expect(onboarding.detail().acquaintance?.background.goal).toBe('完整说明')
})

it('第一次交代实际建卡并派发最新背景，双击和再次进入不重复建卡', async () => {
 const { createTasksService } = await import('../src/server/tasks.ts')
 const { createFirstUseService } = await import('../src/server/firstUse.ts')
 const { createBehaviorLog } = await import('../src/server/behaviorLog.ts')
 const { engineHarness } = await import('./helpers/engineHarness.ts')
 const root = await mkdtemp(join(tmpdir(), 'stage4-dispatch-')); roots.push(root)
 const authorization = createAuthorizationService({ file: join(root, 'docs/记忆/授权.md') })
 const onboarding = createOnboardingService({ file: join(root, 'onboarding.json'), repoRoot: root, agentsFile: join(root, 'AGENTS.md'), authorization })
 await onboarding.load(); await onboarding.beginAcquaintance!()
 await onboarding.answer({ stage: 'opening', key: 'background', value: { task: '整理反馈', work: '做产品', project: '设计师反馈工具', goal: '试用版', ready: true, recommendation: 'morning' } })
 await onboarding.correct({ stage: 'opening', key: 'background', value: { goal: '交互原型' } })
 await onboarding.finishAcquaintance!('delegate')
 const tasks = createTasksService({ file: join(root, 'tasks.json') })
 const firstUse = createFirstUseService({ file: join(root, 'first-use.json'), behaviorLog: createBehaviorLog({ dir: join(root, 'behavior') }) })
 let runs = 0
 const engine = engineHarness({ installed: () => undefined, cli: {
  resolveCli: family => ({ found: true, family, bin: '/fixture/ai', source: 'path' }),
  runCli: () => { runs++; return { pid: 999999999, exited: new Promise(() => {}) } },
  resultDir: root, now: () => new Date(),
 } })
 const server = await startWorkbenchServer({ port: 0, service: createWorkbenchService(), onboarding, authorization, tasks, firstUse,
  engine: engine.engine, engineRegistry: engine.registry,
  installedAgents: { pump: () => {}, view: () => ({ agents: [{ family: 'claude', id: 'claude', name: 'Claude', bundle_id: 'fixture.claude', installed: true }], line: '' }), installedIds: () => new Set(['claude']) } as never,
  tickIntervalMs: 0, heartbeatMs: 0,
  dispatchRun: { alive: () => true, readFile: async () => undefined, resultDir: root, pollMs: 60000 }, appInstalled: () => false })
 servers.push(server)
 const post = () => fetch(server.url + '/first-use/try', { method: 'POST', headers: { 'content-type': 'application/json', origin: server.url }, body: JSON.stringify({ path: 'delegate', text: '整理反馈，优先汇总试用用户的意见' }) }).then(r => r.json())
 const [a, b] = await Promise.all([post(), post()])
 expect(a.ok, JSON.stringify(a)).toBe(true); expect(b.id).toBe(a.id)
 expect((await tasks.list()).tasks).toHaveLength(1)
 const card = (await tasks.list()).tasks[0]!
 expect(card.desc).toContain('交互原型'); expect(card.desc).not.toContain('试用版')
 expect(card.desc).toContain('设计师反馈工具'); expect(card.desc).toContain('优先汇总试用用户的意见')
 expect(card.desc).not.toContain('revision')
 const sent = engine.requests.filter(one => one.op === 'send_text')
 expect(JSON.stringify(sent)).toContain('交互原型')
 expect(JSON.stringify(sent)).not.toContain('试用版')
 await post()
 expect((await tasks.list()).tasks).toHaveLength(1)
 expect(engine.requests.filter(one => one.op === 'send_text')).toHaveLength(1)
 expect(runs).toBe(0)
 expect(onboarding.detail().first_task_id).toBe(card.id)
})
it('宿主重启后发送前重新订阅已有会话，背景保留且不重发启动问句', async () => {
 const {createOnboardingTurns}=await import('../src/server/onboardingTurns.ts')
 const root=await mkdtemp(join(tmpdir(),'stage4-restart-'));roots.push(root)
 const authorization=createAuthorizationService({file:join(root,'auth.md')})
 const options={file:join(root,'onboarding.json'),repoRoot:root,agentsFile:join(root,'AGENTS.md'),authorization}
 const before=createOnboardingService(options);await before.load();await before.beginAcquaintance!()
 await before.answer({stage:'opening',key:'background',value:{work:'反馈工具',goal:'交互原型'}})
 await before.openSession({open:async()=> 'persisted-session'},'http://fixture')
 const onboarding=createOnboardingService(options);await onboarding.load()
 const turns=createOnboardingTurns();const sent:string[]=[];const instructions:string[]=[];let bound:string|undefined
 const server=await startWorkbenchServer({port:0,service:createWorkbenchService(),onboarding,onboardingTurns:turns,
  butlerSession:{open:async()=>{throw Error('不应重发启动问句')},say:async(_id,text,_reject,opts)=>{bound=turns.status().session_id;sent.push(text);instructions.push(opts?.systemPrompt??'');return true}},tickIntervalMs:0,heartbeatMs:0});servers.push(server)
 expect(sent).toHaveLength(0)
 const response=await fetch(server.url+'/onboarding/say',{method:'POST',headers:{origin:server.url,'content-type':'application/json'},body:JSON.stringify({text:'这周只做交互原型'})})
 expect(response.status).toBe(200);expect(sent).toHaveLength(1)
 expect(instructions[0]).toContain('memory_helpful')
 expect(instructions[0]).toContain('暂时不回应')
 expect(sent[0]).toBe('这周只做交互原型')
 await fetch(server.url+'/onboarding/say',{method:'POST',headers:{origin:server.url,'content-type':'application/json'},body:JSON.stringify({text:'接着聊'})})
 expect(sent).toHaveLength(2);expect(sent[1]).toBe('接着聊')
 expect(bound).toBe('persisted-session');expect(onboarding.detail().acquaintance?.background.goal).toBe('交互原型')
})
it('直接进入由用户触发，保留原会话、权限；重复提交与重新加载不执行任务',async()=>{
 const root=await mkdtemp(join(tmpdir(),'acq-exit-http-'));roots.push(root)
 const options={file:join(root,'onboarding.json'),repoRoot:root,agentsFile:join(root,'AGENTS.md'),authorization:createAuthorizationService({file:join(root,'auth.md')})}
 const onboarding=createOnboardingService(options);await onboarding.load();await onboarding.beginAcquaintance!()
 await onboarding.openSession({open:async()=> 'same-session'},'http://fixture')
 const server=await startWorkbenchServer({port:0,service:createWorkbenchService(),onboarding,tickIntervalMs:0,heartbeatMs:0});servers.push(server)
 const post=(origin:boolean)=>fetch(server.url+'/onboarding/acquaintance/finish',{method:'POST',headers:origin?{origin:server.url}:{}})
 expect((await post(false)).status).toBe(403)
 const a=await (await post(true)).json();const b=await (await post(true)).json()
 expect(a.session_id).toBe('same-session');expect(b.done_at).toBe(a.done_at)
 const reload=createOnboardingService(options);await reload.load()
 expect(reload.detail().done).toBe(true);expect(reload.detail().acquaintance?.once).toBeUndefined()
 expect(reload.detail().acquaintance?.workspace_entered_at).toBe(a.done_at)
})

it('早报沿用当前聊天，工作台接收用户明确的最新方向，首次认识不生成早报', async () => {
 const { createFeedService } = await import('../src/server/feed.ts')
 const { createFirstUseService } = await import('../src/server/firstUse.ts')
 const { createRoutinesService } = await import('../src/server/routines.ts')
 const root = await mkdtemp(join(tmpdir(), 'stage4-morning-')); roots.push(root)
 const feedOptions = { file: join(root, 'feed.json'), configFile: join(root, 'feed-config.json'), projects: async () => [{ id: 'design', name: '反馈工具' }] }
 const feed = createFeedService(feedOptions)
 await feed.setConfig({ interests: [{ project_id: 'design', project_name: '反馈工具', keywords: ['已有偏好'] }] })
 const onboarding = createOnboardingService({ file: join(root, 'onboarding.json'), repoRoot: root, agentsFile: join(root, 'AGENTS.md'),
   authorization: createAuthorizationService({ file: join(root, 'auth.md') }), saveNewsFocus: feed.saveFocus })
 await onboarding.load(); await onboarding.beginAcquaintance!()
 const patch = (value: unknown) => ({ stage: 'opening', key: 'background', value })
 await onboarding.answer(patch({ project: '反馈工具', work: '做产品', goal: '整理首版需求', news_focus: ['网站案例'] }))
 await onboarding.openSession({ open: async () => 'morning-chat' }, 'http://fixture')
 const sent: { text: string, prompt: string | undefined }[] = []
 let reports = 0
 const routines = createRoutinesService({ configFile: join(root, 'routines.json'), stateFile: join(root, 'routines-state.json'),
   morningAllowed: () => onboarding.detail().acquaintance?.workspace_entered_at !== undefined,
   beforeMorning: async () => { reports++; return '' } })
 const firstUse = createFirstUseService({ file: join(root, 'first-use.json') })
 const server = await startWorkbenchServer({ port: 0, service: createWorkbenchService(), onboarding, feed, firstUse, routines,
   butlerSession: { open: async () => 'morning-chat', say: async (_id, text, _reject, opts) => {
     sent.push({ text, prompt: opts?.systemPrompt })
     return true
   } }, tickIntervalMs: 0, heartbeatMs: 0 }); servers.push(server)
 const post = (path: string, body: unknown, ui = true) => fetch(server.url + path, {
  method: 'POST', headers: { 'content-type': 'application/json', ...(ui ? { origin: server.url } : {}) }, body: JSON.stringify(body),
 })
 expect((await post('/onboarding/acquaintance/experience', { path: 'morning' }, false)).status).toBe(403)
 expect((await post('/onboarding/acquaintance/experience', { path: 'morning' })).status).toBe(200)
 expect(onboarding.detail()).toMatchObject({ done: false, acquaintance: { experience: 'morning' } })
 expect((await post('/onboarding/say', { text: '告诉我你想关注什么' })).status).toBe(200)
 expect(sent[0]?.text).toBe('告诉我你想关注什么')
 expect(sent[0]?.prompt).toContain('网站案例')
 expect(sent[0]?.prompt).toContain('不要再问关注什么')
 expect(sent[0]?.prompt).toContain('禁止运行早报')
 expect((await post('/first-use/try', { path: 'morning' })).status).toBe(409)
 expect((await post('/routine/run', { name: 'morning' })).status).toBe(409)
 expect((await post('/feed/run', {})).status).toBe(409)
 expect(await routines.run('morning', 'sighting')).toMatchObject({ ok: false })
 expect(reports).toBe(0)
 expect(firstUse.view({ readiness: { model: true, worker: 'unknown' }, phonePaired: false }).paths.find(path => path.path === 'morning')?.state).toBe('todo')
 expect((await post('/onboarding/correct', patch({ news_focus: [] }))).status).toBe(200)
 expect(onboarding.detail()).toMatchObject({ acquaintance: { background: { news_focus: [] } }, done: false })
 expect((await post('/onboarding/correct', patch({ news_focus: ['产品案例', '设计趋势'] }))).status).toBe(200)
 expect(feed.config().interests[0]?.keywords).toEqual(['已有偏好'])
 const revision = onboarding.detail().acquaintance!.revision
 const save = { revision, selected: ['设计趋势'], save: true }
 expect((await post('/onboarding/acquaintance/news', save, false)).status).toBe(403)
 expect((await post('/onboarding/acquaintance/news', { ...save, revision: revision - 1 })).status).toBe(409)
 expect((await post('/onboarding/acquaintance/news', save)).status).toBe(200)
 expect((await post('/onboarding/correct', patch({ news_focus: ['尚未确认'] }))).status).toBe(200)
 const finish = () => post('/onboarding/acquaintance/finish', {})
 expect((await (await finish()).json()).session_id).toBe('morning-chat')
 expect((await finish()).status).toBe(200)
 const restored = createFeedService(feedOptions)
 await restored.load()
 expect(restored.config().interests[0]?.keywords).toEqual(['设计趋势'])
 expect((await post('/onboarding/correct', patch({ news_focus: ['迟到的信息'] }))).status).toBe(409)
 expect(await routines.run('morning', 'manual')).toMatchObject({ ok: true })
 expect(reports).toBe(1)
})
it('保留已生成的工作汇报，同时单独返回日报、项目搜索和播客状态', async () => {
 const { createFeedService } = await import('../src/server/feed.ts')
 const { createFirstUseService } = await import('../src/server/firstUse.ts')
 const { createRoutinesService } = await import('../src/server/routines.ts')
 const root = await mkdtemp(join(tmpdir(), 'stage4-source-status-')); roots.push(root)
 const feed = createFeedService({ file: join(root, 'feed.json'), configFile: join(root, 'feed-config.json'), projects: async () => [],
   aihotDaily: async () => { throw new Error('日报服务异常') } })
 await feed.setConfig({ podcast: false })
 const routines = createRoutinesService({ configFile: join(root, 'routines.json'), stateFile: join(root, 'routines-state.json'),
   session: { open: async () => 'fixture-report-session' }, feedBeforeMorning: async () => {
     await feed.run()
     return { groups: [] }
   } })
 const firstUse = createFirstUseService({ file: join(root, 'first-use.json') })
 const server = await startWorkbenchServer({ port: 0, service: createWorkbenchService(), firstUse, routines, feed, tickIntervalMs: 0, heartbeatMs: 0 })
 servers.push(server)
 await routines.run('morning', 'manual')
 const { view } = await (await fetch(server.url + '/first-use')).json()
 expect(view.readiness.morning).toBe('ready')
 expect(view.readiness.morning_parts).toMatchObject({ report: 'success', aihot: 'failed', projects: 'unconfigured', podcast: 'disabled' })
})

it('明确更新后的草稿随原会话进工作台，未点执行不建卡或派发', async () => {
 const { createTasksService } = await import('../src/server/tasks.ts')
 const { createFirstUseService } = await import('../src/server/firstUse.ts')
 const root = await mkdtemp(join(tmpdir(), 'stage4-draft-')); roots.push(root)
 const onboarding = createOnboardingService({ file: join(root, 'onboarding.json'), repoRoot: root, agentsFile: join(root, 'AGENTS.md'),
   authorization: createAuthorizationService({ file: join(root, 'auth.md') }) })
 await onboarding.load(); await onboarding.beginAcquaintance!()
 await onboarding.openSession({ open: async () => 'draft-chat' }, 'http://fixture')
 const tasks = createTasksService({ file: join(root, 'tasks.json') })
 const firstUse = createFirstUseService({ file: join(root, 'first-use.json') })
 let handoff = ''
 const server = await startWorkbenchServer({ port: 0, service: createWorkbenchService(), onboarding, firstUse, tasks,
   butlerSession: { open: async () => 'draft-chat', setSystemPrompt: (_id, prompt) => { handoff = prompt; return true } },
   tickIntervalMs: 0, heartbeatMs: 0 }); servers.push(server)
 const post = (path: string, body: unknown, ui = true) => fetch(server.url + path, { method: 'POST',
   headers: { 'content-type': 'application/json', ...(ui ? { origin: server.url } : {}) }, body: JSON.stringify(body) })
 const record = (value: unknown) => ({ stage: 'opening', key: 'background', value })
 expect((await post('/onboarding/answer', record({ intent: 'fresh', project: '设计师反馈工具' }))).status).toBe(200)
 expect(onboarding.detail().acquaintance?.ready).toBe(true)
 await onboarding.finishAcquaintance!('delegate')
 expect(onboarding.detail().done).toBe(true)
 expect((await post('/onboarding/acquaintance', { resume_review: true }, false)).status).toBe(409)
 expect((await post('/onboarding/acquaintance', { resume_review: true })).status).toBe(200)
 expect(onboarding.detail()).toMatchObject({ done: false, session_id: 'draft-chat', acquaintance: { background: { project: '设计师反馈工具' } } })
 expect(onboarding.detail().acquaintance?.background.goal).toBeUndefined()
 expect(onboarding.detail().acquaintance?.experience).toBeUndefined()
 expect((await post('/onboarding/correct', record({ goal: '本周试用' }))).status).toBe(200)
 expect((await post('/first-use/try', { path: 'delegate' })).status).toBe(403)
 expect((await post('/onboarding/acquaintance/experience', { path: 'delegate', discuss: true })).status).toBe(200)
 expect((await post('/onboarding/answer', record({ task_draft: '稿上批注、分享与汇总' }))).status).toBe(200)
 expect((await post('/onboarding/correct', record({ task_draft: '只做稿上批注。用一张试稿验证可定位、可保存。' }))).status).toBe(200)
 expect((await post('/first-use/try', { path: 'delegate', family: 'codex', confirm_execution: true }, false)).status).toBe(403)
 expect(await (await post('/onboarding/acquaintance/finish', {})).json()).toMatchObject({ ok: true, session_id: 'draft-chat' })
 expect(handoff).toContain('只做稿上批注。用一张试稿验证可定位、可保存。')
 expect(handoff).not.toMatch(/分享|汇总/)
 expect(handoff).toContain('本周试用')
 expect((await tasks.list()).tasks).toHaveLength(0)
})
