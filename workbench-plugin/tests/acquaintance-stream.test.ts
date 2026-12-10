import { it, expect } from 'vitest'
import { createOnboardingTurns } from '../src/server/onboardingTurns.ts'
it('仅显示当前会话文字流，去重分片，最终消息保留 Markdown', () => {
 const s=createOnboardingTurns({richText:()=>true});s.bind('a','')
 s.handleStream('a',{type:'start',attemptId:'x'})
 const chunk={type:'chunk',attemptId:'x',index:1,chunk:{type:'text-delta',text:'**你好**'}}
 s.handleStream('other',chunk);expect(s.status().streaming_text).toBe('')
 s.handleStream('a',chunk);s.handleStream('a',chunk)
 expect(s.status().streaming_text).toBe('**你好**');expect(s.list(0)).toHaveLength(0)
 s.handleEvent('a',{type:'assistant/message',data:{message:{content:[{type:'text',text:'**你好**\n```js\nconst a=1\n```'}]}}})
 expect(s.status().streaming_text).toBeUndefined();expect(s.list(0)[0]?.text).toContain('```js')
})
it('失败结束清除临时流，不展示思考或工具数据',()=>{
 const s=createOnboardingTurns({richText:()=>true});s.bind('a','');s.handleStream('a',{type:'start',attemptId:'x'})
 s.handleStream('a',{type:'chunk',attemptId:'x',index:1,chunk:{type:'reasoning-delta',text:'internal'}})
 expect(s.status().streaming_text).toBe('')
 s.handleEvent('a',{type:'turn/end',data:{reason:{kind:'error',error:{}}}})
 expect(s.status().streaming_text).toBeUndefined()
})
