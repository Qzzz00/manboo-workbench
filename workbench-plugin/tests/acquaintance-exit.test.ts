// @vitest-environment node
import {it,expect} from 'vitest'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createOnboardingService} from '../src/server/onboarding.ts'
import {createAuthorizationService} from '../src/server/authorization.ts'
it('无需背景或授权退出；双击和重开保留完成，不增加任何权限',async()=>{
 const root=await mkdtemp(join(tmpdir(),'acq-exit-'));try{
 const authorization=createAuthorizationService({file:join(root,'auth.md')});const options={file:join(root,'onboarding.json'),repoRoot:root,agentsFile:join(root,'AGENTS.md'),authorization};const s=createOnboardingService(options);await s.load();await s.beginAcquaintance!();const before=await authorization.get()
 await Promise.all([s.enterWorkspace!(),s.enterWorkspace!()]);expect(s.detail().done).toBe(true);expect(s.detail().acquaintance?.workspace_entered_at).toBeTruthy()
 const reopened=createOnboardingService(options);await reopened.load();expect(reopened.detail().done).toBe(true);expect(await authorization.get()).toEqual(before)
 }finally{await rm(root,{recursive:true,force:true})}
})
it('继续聊不撤销初步认识，退出后允许正在进行的回合保存背景',async()=>{
 const root=await mkdtemp(join(tmpdir(),'acq-exit-'));try{
 const s=createOnboardingService({file:join(root,'onboarding.json'),repoRoot:root,agentsFile:join(root,'AGENTS.md'),authorization:createAuthorizationService({file:join(root,'auth.md')})});await s.load();await s.beginAcquaintance!()
 await s.answer({stage:'opening',key:'background',value:{work:'内容创作',goal:'选题',ready:true}});await s.answer({stage:'opening',key:'background',value:{ready:false}});expect(s.detail().acquaintance?.ready).toBe(true)
 await s.enterWorkspace!();await s.answer({stage:'opening',key:'background',value:{task:'分析内容方向'}});expect(s.detail().done).toBe(true);expect(s.detail().acquaintance?.background.task).toBe('分析内容方向')
 }finally{await rm(root,{recursive:true,force:true})}
})
