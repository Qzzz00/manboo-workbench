// @vitest-environment node
import {it,expect} from 'vitest'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createOnboardingTurns} from '../src/server/onboardingTurns.ts'
it('旧版混合消息恢复真实用户文字，内部角色和工具记录不进入对话；重开保留正常历史',()=>{
 const root=mkdtempSync(join(tmpdir(),'guide-history-'));const file=join(root,'turns.json')
 try {
 const s=createOnboardingTurns({file});s.bind('guide','')
 const event=(text:string)=>({type:'user/message',data:{source:{kind:'user'},content:[{type:'text',text}]}})
 s.handleEvent('guide',event('[应用规则更新：替换旧的首次认识规则，保留已有背景和对话，不重问已知内容。]\n你正在与用户第一次认识。\n内部接口 /onboarding/answer\n[用户本次输入]\n我想整理反馈'))
 s.handleEvent('guide',{type:'system/message',data:{message:{content:[{type:'text',text:'内部规则'}]}}})
 s.handleEvent('guide',{type:'tool/call',data:{command:'curl http://internal'}})
 s.handleEvent('guide',event('我在文档里写了 /onboarding/answer'))
 s.handleEvent('guide',{type:'assistant/message',data:{message:{content:[{type:'text',text:'先整理最影响使用的反馈。'}]}}})
 expect(s.list(0).map(t=>t.text)).toEqual(['我想整理反馈','我在文档里写了 /onboarding/answer','先整理最影响使用的反馈。'])
 const reopened=createOnboardingTurns({file})
 expect(reopened.list(0)).toEqual(s.list(0))
 expect(reopened.status().session_id).toBe('guide')
 }finally{rmSync(root,{recursive:true,force:true})}
})
