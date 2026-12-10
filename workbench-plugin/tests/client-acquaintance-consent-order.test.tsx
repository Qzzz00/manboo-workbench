import '@testing-library/jest-dom/vitest'
import {render,screen,cleanup,fireEvent,waitFor,within} from '@testing-library/react'
import {afterEach,it,expect,vi} from 'vitest'
import {AcquaintanceActions} from '../src/client/firstrun/AcquaintanceActions.tsx'
import type {Acquaintance} from '../src/firstAcquaintance.ts'
afterEach(cleanup)
const value: Acquaintance={background:{intent:'existing',work:'虚构产品',goal:'试用',recommendation:'delegate',memory_helpful:true,asking_work:false},ready:true,memory_offer_revision:1,revision:1,updated_at:'',user_file:'',memory_check:'ready',memory_sources:[{family:'claude',label:'Claude',count:1}]}
function show(v: Acquaintance){const fetcher=vi.fn().mockResolvedValue({ok:true,status:200,json:async()=>({ok:true})});render(<AcquaintanceActions value={v} baseUrl="" fetchImpl={fetcher} onRefresh={async()=>{}} onChosen={()=>{}}/>);return fetcher}
it('授权未处理不出现体验推荐按钮；拒绝后通知模型继续',async()=>{
 const fetcher=show(value)
 expect(screen.queryByRole('button',{name:'交代一件事'})).not.toBeInTheDocument()
 fireEvent.click(screen.getByRole('button',{name:'暂时不用'}))
 await waitFor(()=>expect(fetcher.mock.calls.some(([path])=>path==='/onboarding/say')).toBe(true))
})
it('一次读取后先体验价值，不立即询问持续更新',()=>{
 show({...value,once:'imported'})
 expect(screen.getByRole('button',{name:'交代一件事'})).toBeInTheDocument()
 expect(screen.queryByText('以后也帮我跟进资料更新')).not.toBeInTheDocument()
})
it('资料检测失败不询问授权',()=>{
 show({...value,memory_sources:[],memory_check:'failed'})
 expect(screen.queryByRole('button',{name:'暂时不用'})).not.toBeInTheDocument()
})
it.each([
 {...value,background:{...value.background,goal:''}},
 {...value,background:{...value.background,memory_helpful:false}},
 {...value,background:{...value.background,asking_work:true}},
 {...value,revision:2},
 {...value,memory_sources:[]},
])('不满足条件或已忽略的授权不再次插入 %#',v=>{
 show(v);expect(screen.queryByRole('button',{name:'可以，看看吧'})).not.toBeInTheDocument()
})
it('明确拒绝或无可读资料后允许选择体验',()=>{
 show({...value,once:'declined'})
 expect(screen.getByRole('button',{name:'交代一件事'})).toBeInTheDocument()
})
it('用导入资料提供帮助后才单独展示持续更新，忽略后不重复',()=>{
 const v={...value,once:'imported' as const,continuous_offer_revision:1,background:{...value.background,memory_value_used:true}}
 show(v)
 expect(screen.getByText('以后也帮我跟进资料更新')).toBeInTheDocument()
 cleanup();show({...v,revision:2})
 expect(screen.queryByText('以后也帮我跟进资料更新')).not.toBeInTheDocument()
})
it('同意本次读取后继续交流，不强迫先授权持续更新',async()=>{
 const fetcher=show(value)
 fireEvent.click(screen.getByRole('button',{name:'可以，看看吧'}))
 await waitFor(()=>expect(fetcher.mock.calls.some(([path])=>path==='/onboarding/say')).toBe(true))
})

it('告诉我你想关注什么沿用聊天，既不打开关注词表单，也不跳到首次体验页', async () => {
 const onMorning = vi.fn()
 const onChosen = vi.fn()
 const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ ok: true }))) as typeof fetch
 render(<AcquaintanceActions value={{ background: {}, ready: true, revision: 2, user_file: '', updated_at: '' }}
   baseUrl="" fetchImpl={fetchImpl} onChosen={onChosen} onMorning={onMorning} onRefresh={async () => {}} />)
 fireEvent.click(screen.getByRole('button', { name: '告诉我你想关注什么' }))
 await waitFor(() => expect(onMorning).toHaveBeenCalledOnce())
 expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
 expect(onChosen).not.toHaveBeenCalled()
 expect(fetchImpl).toHaveBeenCalledOnce()
 expect(fetchImpl).toHaveBeenCalledWith('/onboarding/acquaintance/experience', expect.objectContaining({ body: '{"path":"morning","discuss":true}' }))
})

it('正在聊早报时不重复展示推荐，也不要求确认关注词', () => {
 render(<AcquaintanceActions value={{ background: { news_focus: ['创作案例'] }, experience: 'morning',
   ready: true, revision: 2, user_file: '', updated_at: '' }}
   baseUrl="" fetchImpl={vi.fn()} onChosen={vi.fn()} onMorning={vi.fn()} onRefresh={async () => {}} />)
 expect(screen.queryByRole('button', { name: '告诉我你想关注什么' })).not.toBeInTheDocument()
 expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
})

const choices = (background: Acquaintance['background']) => {
 render(<AcquaintanceActions value={{ background, ready: true, revision: 2, user_file: '', updated_at: '' }}
   baseUrl="" fetchImpl={vi.fn()} onChosen={vi.fn()} onMorning={vi.fn()} onRefresh={async () => {}} />)
 return screen.queryByRole('group', { name: '选择首次体验' })
}

it.each([
 [{ project: '设计师反馈工具', goal: '本周做试用版', intent: 'existing', recommendation: 'morning' }, ['交代一件事', '告诉我你想关注什么']],
 [{ project: '设计师反馈工具', goal: '本周做试用版', next_intent: 'news', recommendation: 'delegate' }, ['告诉我你想关注什么', '交代一件事']],
 [{ project: '一个新点子', intent: 'fresh', exploring: true }, ['交代一件事', '告诉我你想关注什么']],
] satisfies [Acquaintance['background'], string[]][])('根据保存的背景排列同一组选项 %#', (background, order) => {
 const group = choices(background)
 expect(group).toBeVisible()
 expect(within(group!).getAllByRole('button').map(button => button.textContent)).toEqual(order)
 expect(group).toHaveTextContent('告诉我你感兴趣的方向，我会帮你留意值得关注的资讯。')
 expect(group).toHaveTextContent('把你正在做的事情交给我，我们一起往前推进。')
})

it('正在帮用户理清下一步时先沿用聊天，不抢先推荐', () => {
 expect(choices({ project: 'AI 产品', asking_work: true, recommendation: 'morning' })).not.toBeInTheDocument()
})

it('用户可以选择推荐之外的入口', async () => {
 const onChosen = vi.fn()
 const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ ok: true }))) as typeof fetch
 render(<AcquaintanceActions value={{ background: { next_intent: 'news', news_focus: ['AI 行业动态'] }, ready: true,
    revision: 2, user_file: '', updated_at: '' }} baseUrl="" fetchImpl={fetchImpl} onChosen={onChosen}
    onMorning={vi.fn()} onRefresh={async () => {}} />)
 fireEvent.click(screen.getByRole('button', { name: '交代一件事' }))
 await waitFor(() => expect(onChosen).toHaveBeenCalledOnce())
 expect(fetchImpl).toHaveBeenCalledWith('/onboarding/acquaintance/experience', expect.objectContaining({ body: '{"path":"delegate","discuss":true}' }))
})
