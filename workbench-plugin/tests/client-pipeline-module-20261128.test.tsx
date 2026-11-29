/**
 * 「内容流水线」那一格(2026-11-28,自媒体布局重建)。
 *
 * 维护者拍板:自媒体模板按她的生产流程重建,主区是一条流水线 —— 四态四列(构思 / 制作 / 发布 / 复盘),
 * 一张卡就是一条选题;**点卡直接打开指挥台**(现有的 TopicDeck,经 TodoModule 的嵌入形态复用,
 * 不重写一份)。重建前指挥台要「展开选题池 → 点卡 → 浮层」三层才点得到。
 *
 * 2026-11-29 第二回合:**每张卡必须标账号**(回响实验室 / 一地金毛 / Manboo 三个号共一台);
 * 按钮与输入框换成做产品那一套组件(`wb-ui-btn` / `wb-ui-field`),悬停、按压与做产品一致。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { TaskView } from '../src/protocol.ts'
import { TOPIC_PHASES } from '../src/protocol.ts'
import { PipelineModule } from '../src/client/PipelineModule.tsx'
import { PIPELINE_COPY } from '../src/client/pipelineModel.ts'

afterEach(cleanup)

const BASE = 'http://127.0.0.1:8791'

const BOX = {
  id: 'pipeline',
  title: '内容流水线',
  basisPct: 70,
  dragging: false,
  onResizeStart: () => {},
  onResizeMove: () => {},
  onResizeEnd: () => {},
}

function task(over: Partial<TaskView> & { id: string, title: string }): TaskView {
  return {
    status: 'todo',
    source: { kind: 'manual' },
    created_at: '2026-11-20T02:00:00.000Z',
    updated_at: '2026-11-20T02:00:00.000Z',
    kind: 'topic',
    ...over,
  } as TaskView
}

/** 普通事项(不是选题):整个不带 kind。 */
function plain(over: Partial<TaskView> & { id: string, title: string }): TaskView {
  const { kind: _kind, ...rest } = task(over)
  return rest as TaskView
}

function fakeFetch(updateOk = true) {
  const calls: { url: string, body: unknown }[] = []
  const impl = (async (url: string, init?: RequestInit) => {
    calls.push({ url: String(url), body: init?.body === undefined ? undefined : JSON.parse(String(init.body)) })
    const ok = updateOk || !String(url).endsWith('/task/update')
    return { ok, status: ok ? 200 : 500, json: async () => (ok ? { ok: true } : { error: '写不进去' }) } as unknown as Response
  }) as unknown as typeof fetch
  return { calls, impl }
}

/** 三个号共一台(维护者那台机器上的真实情形)。 */
const ACCOUNTS = [
  { id: 'p-1', name: '回响实验室' },
  { id: 'p-2', name: '一地金毛' },
  { id: 'p-3', name: 'Manboo' },
]

const TASKS: TaskView[] = [
  task({ id: 't1', title: '手搓 DeepSeek 第三期', stage: '灵感', project_id: 'p-1' }),
  task({ id: 't2', title: 'AI 做内容要在多个平台吗', stage: '初稿' }),
  task({ id: 't3', title: '金毛的一天', stage: '发布', planned_at: '2026-11-28' }),
  task({ id: 't4', title: '上周那条的复盘', stage: '复盘', planned_at: '2026-11-20', published_at: '2026-11-20' }),
  plain({ id: 't5', title: '排查 Clash 上不了网' }),
]

function paint(over: { tasks?: TaskView[], now?: string, projects?: { id: string, name: string }[], updateOk?: boolean } = {}) {
  const { calls, impl } = fakeFetch(over.updateOk ?? true)
  render(
    <PipelineModule
      box={BOX}
      header={<h3 id="pl">内容流水线</h3>}
      headingId="pl"
      baseUrl={BASE}
      fetchImpl={impl}
      tasks={over.tasks ?? TASKS}
      projects={over.projects ?? ACCOUNTS}
      lanes={[]}
      collectReady={false}
      {...(over.now === undefined ? { now: '2026-11-28T10:00:00+08:00' } : { now: over.now })}
    />,
  )
  return calls
}

function columns(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('.ben-wb__pipeline-col')]
}

describe('四态四列', () => {
  it('四列,顺序与名字就是 TOPIC_PHASES;每列标着条数', () => {
    paint()
    expect(columns().map(col => col.dataset.phase)).toEqual([...TOPIC_PHASES])
    expect(columns().map(col => col.querySelector('.ben-wb__pipeline-count')?.textContent)).toEqual(['1', '1', '1', '1'])
  })

  it('一张卡一条选题,落在它那一态;普通事项不进来(它归协作区)', () => {
    paint()
    const [idea, make, publish, review] = columns() as [HTMLElement, HTMLElement, HTMLElement, HTMLElement]
    expect(within(idea).getByText('手搓 DeepSeek 第三期')).toBeInTheDocument()
    expect(within(make).getByText('AI 做内容要在多个平台吗')).toBeInTheDocument()
    expect(within(publish).getByText('金毛的一天')).toBeInTheDocument()
    expect(within(review).getByText('上周那条的复盘')).toBeInTheDocument()
    expect(screen.queryByText('排查 Clash 上不了网')).toBeNull()
  })

  it('卡上写账号名与六段里的那一段', () => {
    paint()
    const card = screen.getByRole('button', { name: /手搓 DeepSeek 第三期/ })
    expect(card).toHaveTextContent('回响实验室')
    expect(card).toHaveTextContent('灵感')
  })

  it('事务官接手后(状态挪到 doing)卡面不变:还在原来那一列,账号 / 段照写', () => {
    paint({ tasks: [task({ id: 'd', title: '接手了的那条', stage: '初稿', status: 'doing', project_id: 'p-2' })] })
    const make = columns()[1] as HTMLElement
    const card = within(make).getByRole('button', { name: /接手了的那条/ })
    expect(card).toHaveTextContent('一地金毛')
    expect(card).toHaveTextContent('初稿')
  })

  it('一条选题都没有:说一句怎么开始,四列照样在', () => {
    paint({ tasks: [] })
    expect(screen.getByText(PIPELINE_COPY.empty)).toBeInTheDocument()
    expect(columns()).toHaveLength(4)
  })
})

describe('顶上那一行「今天」', () => {
  it('计划今天发的、逾期的各几条(只看看板里的日期)', () => {
    paint({
      tasks: [...TASKS, task({ id: 't6', title: '拖了的那条', stage: '发布', planned_at: '2026-11-25' })],
    })
    expect(screen.getByText('今天要发 1 · 逾期 1')).toBeInTheDocument()
  })

  it('今天没有要发的:照实说', () => {
    paint({ tasks: [task({ id: 'x', title: '只是个想法', stage: '灵感' })] })
    expect(screen.getByText(PIPELINE_COPY.todayNone)).toBeInTheDocument()
  })

  it('不知道今天是哪天(now 缺席)就整行不画', () => {
    paint({ now: '' })
    expect(screen.queryByText(PIPELINE_COPY.todayNone)).toBeNull()
    expect(screen.queryByText(/今天要发/)).toBeNull()
  })
})

describe('点卡 = 直接打开指挥台', () => {
  it('点一张卡:弹层标题是这条选题,里面就是指挥台(「让事务官推进这一步」那颗键在)', async () => {
    paint()
    fireEvent.click(screen.getByRole('button', { name: /金毛的一天/ }))
    const dialog = await screen.findByRole('dialog', { name: '金毛的一天' })
    expect(within(dialog).getByRole('button', { name: '让事务官推进这一步' })).toBeInTheDocument()
  })

  it('弹层里「推进一步」打的还是 /task/advance,只带 id(指挥台原样复用,不另写一份)', async () => {
    const calls = paint()
    fireEvent.click(screen.getByRole('button', { name: /AI 做内容要在多个平台吗/ }))
    const dialog = await screen.findByRole('dialog', { name: 'AI 做内容要在多个平台吗' })
    fireEvent.click(within(dialog).getByRole('button', { name: /推进一步/ }))
    await waitFor(() => expect(calls.some(call => call.url === `${BASE}/task/advance`)).toBe(true))
    expect(calls.find(call => call.url === `${BASE}/task/advance`)?.body).toEqual({ id: 't2' })
  })

  it('Esc 关掉弹层', async () => {
    paint()
    fireEvent.click(screen.getByRole('button', { name: /金毛的一天/ }))
    await screen.findByRole('dialog', { name: '金毛的一天' })
    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '金毛的一天' })).toBeNull())
  })
})

describe('新选题', () => {
  it('「＋ 新选题」→ 填标题 → 建一条灵感段的选题(kind topic,status todo,默认图文,默认第一个账号)', async () => {
    const calls = paint()
    fireEvent.click(screen.getByRole('button', { name: PIPELINE_COPY.newTopic }))
    fireEvent.change(screen.getByRole('textbox', { name: PIPELINE_COPY.newTopicTitle }), { target: { value: '新的一期' } })
    fireEvent.click(screen.getByRole('button', { name: PIPELINE_COPY.newTopicSubmit }))
    await waitFor(() => expect(calls.some(call => call.url === `${BASE}/task/create`)).toBe(true))
    expect(calls.find(call => call.url === `${BASE}/task/create`)?.body).toEqual({
      title: '新的一期', status: 'todo', kind: 'topic', stage: '灵感', content_type: '图文', project_id: 'p-1',
    })
  })

  it('换了账号就带换后的 project_id;标题空着不发', async () => {
    const calls = paint()
    fireEvent.click(screen.getByRole('button', { name: PIPELINE_COPY.newTopic }))
    fireEvent.click(screen.getByRole('button', { name: PIPELINE_COPY.newTopicSubmit }))
    expect(calls.some(call => call.url === `${BASE}/task/create`)).toBe(false)
    fireEvent.change(screen.getByRole('textbox', { name: PIPELINE_COPY.newTopicTitle }), { target: { value: '带账号的' } })
    fireEvent.change(screen.getByRole('combobox', { name: PIPELINE_COPY.newTopicAccount }), { target: { value: 'p-2' } })
    fireEvent.click(screen.getByRole('button', { name: PIPELINE_COPY.newTopicSubmit }))
    await waitFor(() => expect(calls.some(call => call.url === `${BASE}/task/create`)).toBe(true))
    expect(calls.find(call => call.url === `${BASE}/task/create`)?.body).toMatchObject({ title: '带账号的', project_id: 'p-2' })
  })
})

describe('账号标注(回响实验室 / 一地金毛 / Manboo 三个号共一台)', () => {
  it('每张卡都标账号:归了号写号名,没归的写「未选账号」,不留白', () => {
    paint()
    expect(screen.getByRole('button', { name: /手搓 DeepSeek 第三期/ })).toHaveTextContent('回响实验室')
    expect(screen.getByRole('button', { name: /AI 做内容要在多个平台吗/ })).toHaveTextContent(PIPELINE_COPY.accountNone)
    const cards = [...document.querySelectorAll('.ben-wb__pipeline-card')]
    expect(cards).toHaveLength(4)
    for (const card of cards) expect(card.querySelectorAll('[data-kind="account"]')).toHaveLength(1)
  })

  it('账号文件夹已经不在了(认不出的 project_id):同样写「未选账号」,好让人重新归一下', () => {
    paint({ tasks: [task({ id: 'g', title: '旧号的选题', stage: '灵感', project_id: 'p-gone' })] })
    expect(screen.getByRole('button', { name: /旧号的选题/ })).toHaveTextContent(PIPELINE_COPY.accountNone)
  })

  it('新选题默认记在第一个号上;有号就必须挑一个(不给「稍后选择」)', () => {
    paint()
    fireEvent.click(screen.getByRole('button', { name: PIPELINE_COPY.newTopic }))
    const account = screen.getByRole('combobox', { name: PIPELINE_COPY.newTopicAccount }) as HTMLSelectElement
    expect(account.value).toBe('p-1')
    expect([...account.options].map(one => one.textContent)).toEqual(['回响实验室', '一地金毛', 'Manboo'])
  })

  it('上一条建在哪个号,下一条默认还是它(连着给同一个号排几条不用每次改)', async () => {
    const calls = paint()
    fireEvent.click(screen.getByRole('button', { name: PIPELINE_COPY.newTopic }))
    fireEvent.change(screen.getByRole('textbox', { name: PIPELINE_COPY.newTopicTitle }), { target: { value: '金毛第一条' } })
    fireEvent.change(screen.getByRole('combobox', { name: PIPELINE_COPY.newTopicAccount }), { target: { value: 'p-2' } })
    fireEvent.click(screen.getByRole('button', { name: PIPELINE_COPY.newTopicSubmit }))
    await waitFor(() => expect(calls.filter(call => call.url === `${BASE}/task/create`)).toHaveLength(1))
    fireEvent.click(screen.getByRole('button', { name: PIPELINE_COPY.newTopic }))
    expect((screen.getByRole('combobox', { name: PIPELINE_COPY.newTopicAccount }) as HTMLSelectElement).value).toBe('p-2')
  })

  it('一个号都还没有:账号那一栏照实说,建出来的选题不带 project_id', async () => {
    const calls = paint({ projects: [] })
    fireEvent.click(screen.getByRole('button', { name: PIPELINE_COPY.newTopic }))
    const account = screen.getByRole('combobox', { name: PIPELINE_COPY.newTopicAccount })
    expect(account).toBeDisabled()
    expect(account).toHaveTextContent(PIPELINE_COPY.noAccounts)
    fireEvent.change(screen.getByRole('textbox', { name: PIPELINE_COPY.newTopicTitle }), { target: { value: '先记下' } })
    fireEvent.click(screen.getByRole('button', { name: PIPELINE_COPY.newTopicSubmit }))
    await waitFor(() => expect(calls.some(call => call.url === `${BASE}/task/create`)).toBe(true))
    expect(calls.find(call => call.url === `${BASE}/task/create`)?.body).not.toHaveProperty('project_id')
  })

  it('点开一条:弹层顶上就能改账号 —— 走 /task/update {id, project_id};关掉弹层,卡上已经是新号', async () => {
    const calls = paint()
    fireEvent.click(screen.getByRole('button', { name: /AI 做内容要在多个平台吗/ }))
    const dialog = await screen.findByRole('dialog', { name: 'AI 做内容要在多个平台吗' })
    const pick = within(dialog).getByRole('combobox', { name: PIPELINE_COPY.accountPick }) as HTMLSelectElement
    expect(pick.value).toBe('')
    fireEvent.change(pick, { target: { value: 'p-2' } })
    await waitFor(() => expect(calls.some(call => call.url === `${BASE}/task/update`)).toBe(true))
    expect(calls.find(call => call.url === `${BASE}/task/update`)?.body).toEqual({ id: 't2', project_id: 'p-2' })
    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(screen.getByRole('button', { name: /AI 做内容要在多个平台吗/ })).toHaveTextContent('一地金毛')
  })

  it('改账号没存上:退回原来那个号,弹层里说一句(不假装改好了)', async () => {
    paint({ updateOk: false })
    fireEvent.click(screen.getByRole('button', { name: /手搓 DeepSeek 第三期/ }))
    const dialog = await screen.findByRole('dialog', { name: '手搓 DeepSeek 第三期' })
    fireEvent.change(within(dialog).getByRole('combobox', { name: PIPELINE_COPY.accountPick }), { target: { value: 'p-3' } })
    expect(await within(dialog).findByText(PIPELINE_COPY.accountFailed)).toBeInTheDocument()
    expect((within(dialog).getByRole('combobox', { name: PIPELINE_COPY.accountPick }) as HTMLSelectElement).value).toBe('p-1')
  })
})

describe('交互照做产品那一套(同一份按钮 / 输入框组件)', () => {
  it('「＋ 新选题」与表单里的按钮是做产品那颗 wb-ui-btn;输入框、下拉是 wb-ui-field', () => {
    paint()
    const add = screen.getByRole('button', { name: PIPELINE_COPY.newTopic })
    expect(add).toHaveClass('wb-ui-btn')
    fireEvent.click(add)
    expect(screen.getByRole('button', { name: PIPELINE_COPY.newTopicSubmit })).toHaveClass('wb-ui-btn')
    expect(screen.getByRole('button', { name: PIPELINE_COPY.newTopicCancel })).toHaveClass('wb-ui-btn')
    expect(screen.getByRole('textbox', { name: PIPELINE_COPY.newTopicTitle })).toHaveClass('wb-ui-field')
    expect(screen.getByRole('combobox', { name: PIPELINE_COPY.newTopicAccount })).toHaveClass('wb-ui-field')
  })
})
