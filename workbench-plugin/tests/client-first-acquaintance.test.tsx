import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { FirstRunFlow } from '../src/client/firstrun/FirstRunFlow.tsx'
afterEach(cleanup)
function fixture(fail = false) {
 const calls: { path: string, body: unknown }[] = []
 const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
  const path = url.split('?')[0]!
  const body = init?.body ? JSON.parse(String(init.body)) : undefined
  calls.push({ path, body })
  let data: unknown = {}
  if (path === '/model') data = { mode: 'own', ready: true }
  if (path === '/onboarding/acquaintance') data = { stage: 'opening', done: false, acquaintance: { background: {}, ready: false, revision: 0 } }
  if (path === '/onboarding/session') data = { session_id: 'test', stage: 'opening' }
  if (path === '/onboarding/turns') data = { turns: [], stage: 'opening', busy: false, ended: false }
  if (path === '/onboarding/say' && fail) return { ok: false, status: 503, json: async () => ({ error: '稍后重试' }) } as Response
  return { ok: true, status: 200, json: async () => data } as Response
 }) as unknown as typeof fetch
 render(<FirstRunFlow baseUrl="" fetchImpl={fetchImpl} state={{ agents: [], sessions: [], quota: {}, now: '', stale: false }} turnsPollMs={0} onDone={() => {}} />)
 return calls
}
it('第一屏同时显示原输入框和三个选项，不要求称呼或体验选择', async () => {
 fixture()
 expect(await screen.findByPlaceholderText('说说你最近在做的事…')).toBeInTheDocument()
 for (const name of ['已经有在做的事', '有一个新点子', '先看看你能做什么']) expect(screen.getByRole('button', { name })).toBeInTheDocument()
 expect(screen.queryByLabelText('称呼')).not.toBeInTheDocument()
 expect(screen.queryByRole('button', { name: '早报' })).not.toBeInTheDocument()
})
it('自由输入直接开既有会话并发送，失败保留原文', async () => {
 const calls = fixture(true)
 const input = await screen.findByPlaceholderText('说说你最近在做的事…')
 fireEvent.change(input, { target: { value: '叫我小林，我在做产品，想先画原型' } })
 fireEvent.click(screen.getByRole('button', { name: '发送' }))
 await waitFor(() => expect(calls.some(c => c.path === '/onboarding/say')).toBe(true))
 expect(screen.getByDisplayValue('叫我小林，我在做产品，想先画原型')).toBeInTheDocument()
 expect(calls.some(c => c.path === '/onboarding/answer')).toBe(false)
})
it('宿主重建会话后重新读取新回合，不沿用旧会话序号', async () => {
 let restarted = false
 const fetchImpl = (async (url: string) => {
  const path=url.split('?')[0];let data: unknown={}
  if(path==='/model') data={mode:'own',ready:true}
  if(path==='/onboarding/turns') {
   const after=Number(new URL(url,'http://fixture').searchParams.get('after')??0)
   data={session_id:restarted?'new':'old',stage:'opening',busy:false,ended:false,turns:restarted?(after===0?[{seq:1,role:'assistant',text:'这周先做交互原型。'}]:[]):(after===0?[{seq:10,role:'assistant',text:'上一段会话的回复。'}]:[])}
  }
  return {ok:true,status:200,json:async()=>data} as Response
 }) as typeof fetch
 render(<FirstRunFlow baseUrl="" fetchImpl={fetchImpl} state={{agents:[],sessions:[],quota:{},now:'',stale:false}} turnsPollMs={30} initialStep="chat" onDone={()=>{}} />)
 expect(await screen.findByText('上一段会话的回复。')).toBeInTheDocument()
 restarted=true
 expect(await screen.findByText('这周先做交互原型。')).toBeInTheDocument()
 expect(screen.queryByText('上一段会话的回复。')).not.toBeInTheDocument()
})
it('模型正常时认识首屏收起配置入口', async () => {
 fixture(); await screen.findByPlaceholderText('说说你最近在做的事…')
 expect(screen.queryByRole('button',{name:'配置模型与 AI 来源'})).not.toBeInTheDocument()
})
it('思考中也能直接进入；连续点击只保存一次，失败可重试', async()=>{
 let finish=0;let settle:(v:Response)=>void=()=>{};const done=vi.fn()
 const fetchImpl=(async(url:string)=>{
  const path=url.split('?')[0]
  if(path==='/onboarding/acquaintance/finish'){finish++;return await new Promise<Response>(r=>{settle=r})}
  const data=path==='/model'?{mode:'own',ready:true}:path==='/onboarding/turns'?{turns:[],busy:true,stage:'opening',done:false}:{}
  return {ok:true,status:200,json:async()=>data} as Response
 }) as typeof fetch
 render(<FirstRunFlow baseUrl="" fetchImpl={fetchImpl} state={{agents:[],sessions:[],quota:{},now:'',stale:false}} initialStep="chat" turnsPollMs={0} onDone={done}/> )
 const button=await screen.findByRole('button',{name:'直接进入工作台'})
 fireEvent.click(button);fireEvent.click(button);expect(finish).toBe(1)
 settle({ok:false,status:500,json:async()=>({error:'暂时无法保存'})} as Response)
 await waitFor(()=>expect(button).not.toBeDisabled());expect(done).not.toHaveBeenCalled()
 fireEvent.click(button);settle({ok:true,status:200,json:async()=>({ok:true,session_id:'same'})} as Response)
 await waitFor(()=>expect(done).toHaveBeenCalledTimes(1));expect(finish).toBe(2)
})

it('任务在原聊天更新草稿，显式打开执行指引，交接不派发', async () => {
 const calls: string[] = []
 let revision = 1
 let experience: 'delegate' | undefined
 let taskDraft = ''
 let reply = '我们可以接着整理试用范围。'
 const onDone = vi.fn()
 const fetchImpl = (async (url: string, init?: RequestInit) => {
   const path = url.split('?')[0]!
   const body = init?.body ? JSON.parse(String(init.body)) : undefined
   calls.push(path)
   if (path.endsWith('/experience')) { experience = body.path; revision++ }
   if (path.endsWith('/say')) {
     taskDraft = body.text === '交代一件事' ? '批注、分享和汇总' : '只做稿上批注。用同一张稿试写和保存批注。'
     revision++
     reply = '已经整理了当前试用范围。'
   }
   const data = path === '/model' ? { mode: 'own', ready: true }
     : path === '/onboarding/turns' ? {
       turns: [{ seq: revision, role: 'assistant', text: reply }], busy: false, ended: false, stage: 'opening', done: false,
       acquaintance: { experience, background: { project: '设计师反馈工具', goal: '本周试用', task_draft: taskDraft,
         task_example: '现在，理清试用版的功能。', news_example: '以后，留意同类工具更新。' },
       ready: true, revision, user_file: '', updated_at: '' },
     } : path.endsWith('/finish') ? { ok: true, session_id: 'original-chat' }
     : path === '/agents/caps/check' ? { line: '', agents: [] } : { ok: true }
   return new Response(JSON.stringify(data))
 }) as typeof fetch
 render(<FirstRunFlow baseUrl="" fetchImpl={fetchImpl} initialStep="chat" turnsPollMs={0} onDone={onDone}
   state={{ agents: [], sessions: [], quota: {}, now: '', stale: false }} />)
 const option = await screen.findByRole('button', { name: '交代一件事' })
 expect(option).toHaveAccessibleDescription('现在，理清试用版的功能。')
 expect(screen.getByRole('button', { name: '告诉我你想关注什么' })).toHaveAccessibleDescription('以后，留意同类工具更新。')
 fireEvent.click(option)
 expect(await screen.findByLabelText('当前任务草稿')).toHaveTextContent('分享')
 expect(screen.queryByText('如何连接 Codex')).not.toBeInTheDocument()
 const input = screen.getByRole('textbox', { name: '说一句' })
 fireEvent.change(input, { target: { value: '第一版只做稿上批注' } })
 fireEvent.click(screen.getByRole('button', { name: '发送' }))
 await waitFor(() => expect(screen.getByLabelText('当前任务草稿')).toHaveTextContent('试写和保存批注'))
 expect(screen.getByLabelText('当前任务草稿')).not.toHaveTextContent('分享')
 fireEvent.click(screen.getByRole('button', { name: '交给执行工具' }))
 expect(screen.queryByText('如何连接 Codex')).not.toBeInTheDocument()
 fireEvent.click(await screen.findByRole('button', { name: 'Codex' }))
 fireEvent.click(screen.getByRole('button', { name: '重新检测 Codex' }))
 await waitFor(() => expect(calls).toContain('/agents/caps/check'))
 expect(screen.queryByRole('button', { name: '交给 Codex' })).not.toBeInTheDocument()
 expect(screen.queryByText('如何连接 Claude')).not.toBeInTheDocument()
 fireEvent.click(screen.getByRole('button', { name: '继续整理草稿' }))
 expect(screen.queryByRole('button', { name: '重新检测 Codex' })).not.toBeInTheDocument()
 expect(screen.getByLabelText('当前任务草稿')).toHaveTextContent('试写和保存批注')
 fireEvent.click(screen.getByRole('button', { name: '带着这份草稿进工作台' }))
 await waitFor(() => expect(onDone).toHaveBeenCalledWith('original-chat'))
 expect(calls).not.toContain('/first-use/try')
})

it('读取到旧收尾标记时恢复同一个点子的对话，再显示并列入口', async () => {
 let resumed = false
 const idea = '我想做个帮设计师整理反馈的工具，但还没开始'
 const acquaintance = { background: { intent: 'fresh', project: '帮设计师整理反馈的工具', asking_work: true }, ready: true, revision: 2 }
 const fetchImpl = (async (url: string, init?: RequestInit) => {
   const path = url.split('?')[0]
   if (path === '/onboarding/acquaintance' && init?.body && JSON.parse(init.body as string).resume_review) resumed = true
   const detail = { acquaintance, session_id: 'existing-idea', stage: resumed ? 'opening' : 'done', done: !resumed }
   const data = path === '/model' ? { mode: 'own', ready: true }
     : path === '/onboarding/turns' ? { ...detail, turns: [
       { seq: 1, role: 'user', text: idea },
       { seq: 2, role: 'assistant', text: '我们可以先把点子理一理。' },
     ], busy: false, ended: false }
     : detail
   return new Response(JSON.stringify(data))
 }) as typeof fetch
 render(<FirstRunFlow baseUrl="" fetchImpl={fetchImpl} turnsPollMs={0} onDone={vi.fn()} state={{
   agents: [], sessions: [], quota: {}, now: '', stale: false, onboarding: { stage: 'done', done: true },
   first_use: { day0: '2026-12-01', call_mode: 'desk', order: [], paths: [] },
 }} />)
 await screen.findByRole('button', { name: '交代一件事' })
 expect(screen.getByRole('button', { name: '告诉我你想关注什么' })).toBeVisible()
 expect(screen.getByText(idea)).toBeVisible()
 expect(screen.queryByRole('region', { name: '扩展能力' })).not.toBeInTheDocument()
 expect(resumed).toBe(true)
})
