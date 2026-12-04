/**
 * 「项目时间带」那一格(2026-11-29 自媒体布局第四回合 B + C + D + F:协作区收编)。
 *
 * 需求规格(与维护者对齐完毕、已拍板):按项目分行;Claude 保留、Gemini 本期不接;ima 手动补一笔;默认只看今天,翻历史点日期。
 * 这一份钉那一格本身(验收口径 2 / 3 / 4 / 5 / 7 / 8 的界面部分):
 * - 一行一个项目,手动会话段与派活段同口径叠在一行,位置按时间轴、颜色各家固定、段上写在做的事(太窄由样式藏字只留色块);
 * - 行首在办任务与进度;点段看详情(哪条会话、起止、做了什么);
 * - 顶上「现在」一行:在等你给红点,点开 = 悬浮窗里那张「等你确认」(交给外面,带那一张的键);
 * - 补一笔:ima、缺省 30 分钟或填起止、一句话 → /activity/manual,记上就重读;画出来带「手动」;
 * - 日期:默认今天,前一天 / 选日期翻历史;没有记录的日子如实空着,不编一行;
 * - 「展开完整协作区」交给外面(旧协作区全部功能在那一层)。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RunSegment, SessionView, TaskView, WorkbenchState } from '../src/protocol.ts'
import { TimelineModule } from '../src/client/TimelineModule.tsx'
import { TIMELINE_STYLE } from '../src/client/timelineStyle.ts'
import { TIMELINE_COPY, TIMELINE_FAMILY, type LedgerSegment } from '../src/client/timelineModel.ts'

afterEach(cleanup)

const BASE = 'http://127.0.0.1:8791'
const BOX = { id: 'projects', title: '项目时间带', basisPct: 40, dragging: false, onResizeStart: () => {}, onResizeMove: () => {}, onResizeEnd: () => {} }
/** 本机日历上 2026-11-29 的 h:m(Unix 秒;不管跑用例的机器在哪个时区)。 */
const at = (h: number, m = 0, day = 29): number => Math.floor(new Date(2026, 10, day, h, m).getTime() / 1000)
const iso = (h: number, m = 0, day = 29): string => new Date(at(h, m, day) * 1000).toISOString()

function hexToRgb(hex: string): string {
  const n = Number.parseInt(hex.slice(1), 16)
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`
}

function ledger(over: Partial<LedgerSegment> & { source: string, project: string, start: number, end: number }): LedgerSegment {
  return { key: `${over.source}:${over.start}`, ongoing: false, ...over }
}

const TODAY: LedgerSegment[] = [
  ledger({ source: 'claude', session_id: 's-1', project: '回响实验室', start: at(10), end: at(10, 40), activity: '做第三期封面' }),
  ledger({ source: 'codex', session_id: 'c-1', project: '回响实验室', start: at(11), end: at(11, 30), activity: '跑数据' }),
  ledger({ source: 'kimi', session_id: 'k-1', project: '一地金毛', start: at(14), end: at(14, 12), activity: '做图' }),
  ledger({ source: 'ima', project: '一地金毛', start: at(15), end: at(15, 30), activity: '整理素材', manual: true }),
]

const RUNS: RunSegment[] = [
  { task_id: 't1', source: 'kimi', status: 'done', started_at: iso(16), execution_started_observed_at: iso(16), execution_finished_observed_at: iso(16, 30), finished_at: iso(16, 30) } as RunSegment,
]

function task(id: string, over: Partial<TaskView>): TaskView {
  return { id, title: id, status: 'doing', source: { kind: 'manual' }, created_at: iso(8), updated_at: iso(8), ...over } as TaskView
}

function session(agent: string, id: string, over: Partial<SessionView> = {}): SessionView {
  return { agent, session_id: id, project: '回响实验室', status: 'running', elapsed_sec: 0, unread: false, updated_at: iso(18), ...over } as SessionView
}

function workbenchState(over: Partial<WorkbenchState> = {}): WorkbenchState {
  return {
    agents: [], quota: {}, stale: false,
    now: iso(18),
    sessions: [
      session('kimi', 'k-1', { elapsed_sec: 12 * 60, activity: { line: '做图', at: iso(18) } }),
      session('codex', 'c-1', { elapsed_sec: 3 * 60 }),
      session('claude', 's-9', { status: 'waiting', ask: { kind: 'choose', question: '用哪一版封面?', since: iso(17, 50), by: 'rules' } }),
    ],
    projects: {
      projects: [{ id: 'p1', name: '回响实验室', stage: 'active' }, { id: 'p2', name: '一地金毛', stage: 'active' }],
      pending: [], scan_errors: [], scanned_at: iso(8),
    },
    tasks: {
      tasks: [
        task('t1', { title: '第三期', kind: 'topic', stage: '制作中', project_id: 'p1' }),
        task('t3', { title: '还在池子里', kind: 'topic', stage: '灵感', project_id: 'p1', status: 'backlog' }),
      ],
      sprints: [], modules: [], project_meta: [],
    },
    ...over,
  } as unknown as WorkbenchState
}

type Call = { url: string, method: string, body?: Record<string, unknown> }

function paint(opts: { days?: Record<string, LedgerSegment[]>, runs?: Record<string, RunSegment[]>, state?: WorkbenchState, full?: boolean, ongoing?: LedgerSegment[] } = {}) {
  const days = opts.days ?? { '2026-11-29': TODAY }
  const ongoing = opts.ongoing ?? []
  const runs = opts.runs ?? { '2026-11-29': RUNS }
  const calls: Call[] = []
  const impl = (async (url: string, init?: RequestInit) => {
    const u = String(url)
    calls.push({ url: u, method: init?.method ?? 'GET', ...(init?.body === undefined ? {} : { body: JSON.parse(String(init.body)) as Record<string, unknown> }) })
    const date = new URL(u).searchParams.get('date') ?? ''
    if (u.includes('/activity/day')) return { ok: true, status: 200, json: async () => ({ date, segments: days[date] ?? [], days: Object.keys(days), ongoing }) } as unknown as Response
    if (u.includes('/collab/runs')) return { ok: true, status: 200, json: async () => ({ runs: runs[date] ?? [] }) } as unknown as Response
    return { ok: true, status: 200, json: async () => ({ ok: true }) } as unknown as Response
  }) as unknown as typeof fetch
  const onOpenWaiting = vi.fn()
  const onOpenFullCollab = vi.fn()
  render(
    <TimelineModule
      box={BOX}
      header={<h2 id="tl">项目时间带</h2>}
      headingId="tl"
      baseUrl={BASE}
      fetchImpl={impl}
      state={opts.state ?? workbenchState()}
      onOpenWaiting={onOpenWaiting}
      {...(opts.full === false ? {} : { onOpenFullCollab })}
    />,
  )
  return { calls, onOpenWaiting, onOpenFullCollab }
}

async function rows(count: number): Promise<HTMLElement[]> {
  return waitFor(() => {
    const found = [...document.querySelectorAll<HTMLElement>('.ben-wb__tl-row')]
    expect(found).toHaveLength(count)
    return found
  })
}

describe('时间带', () => {
  it('★ 默认今天:读这一天的台账与派活(/activity/day、/collab/runs 都带今天的日期)', async () => {
    const { calls } = paint()
    await rows(2)
    expect(calls.some(c => c.url === `${BASE}/activity/day?date=2026-11-29`)).toBe(true)
    expect(calls.some(c => c.url === `${BASE}/collab/runs?date=2026-11-29`)).toBe(true)
    expect(screen.getByLabelText(TIMELINE_COPY.pickDay)).toHaveValue('2026-11-29')
    expect(screen.getByText(TIMELINE_COPY.today)).toBeInTheDocument()
  })

  it('★ 一行一个项目;段的位置按时间轴(9:00–24:00),颜色各家固定,段上的人话与 activity 一致', async () => {
    paint()
    const [first, second] = await rows(2)
    expect([first?.dataset.project, second?.dataset.project]).toEqual(['回响实验室', '一地金毛'])
    const claude = within(first as HTMLElement).getByRole('button', { name: /^Claude 10:00–10:40/ })
    expect(Number.parseFloat(claude.style.left)).toBeCloseTo((1 / 15) * 100)
    expect(Number.parseFloat(claude.style.width)).toBeCloseTo((40 / 900) * 100)
    expect([TIMELINE_FAMILY.claude?.bg, hexToRgb(TIMELINE_FAMILY.claude?.bg ?? '#000000')]).toContain(claude.style.backgroundColor)
    expect(claude.querySelector('.ben-wb__tl-seg-text')?.textContent).toBe('做第三期封面')
    const codex = within(first as HTMLElement).getByRole('button', { name: /^Codex 11:00–11:30/ })
    expect([TIMELINE_FAMILY.codex?.bg, hexToRgb(TIMELINE_FAMILY.codex?.bg ?? '#000000')]).toContain(codex.style.backgroundColor)
    expect(codex.querySelector('.ben-wb__tl-seg-text')?.textContent).toBe('跑数据')
    expect(within(second as HTMLElement).getByRole('button', { name: /^Kimi 14:00–14:12/ })).toHaveAttribute('data-source', 'kimi')
  })

  it('太窄只画色块:字由样式按段宽藏(段自己是尺寸容器)', () => {
    expect(TIMELINE_STYLE).toContain('container-type: inline-size')
    expect(TIMELINE_STYLE).toMatch(/@container \(max-width: \d+px\) \{\s*\.ben-wb__tl-seg-text \{ display: none; \}/)
  })

  it('★ 派活段与手动会话段同一行、同一个样子(只在详情里说一句「派活」)', async () => {
    paint()
    const [first] = await rows(2)
    const run = within(first as HTMLElement).getByRole('button', { name: /^Kimi 16:00–16:30 第三期/ })
    expect(run).toHaveClass('ben-wb__tl-seg')
    expect(run).toHaveAttribute('data-dispatched', 'true')
    expect([TIMELINE_FAMILY.kimi?.bg, hexToRgb(TIMELINE_FAMILY.kimi?.bg ?? '#000000')]).toContain(run.style.backgroundColor)
    fireEvent.click(run)
    expect(within(screen.getByRole('dialog')).getByText(TIMELINE_COPY.dispatched)).toBeInTheDocument()
  })

  it('★ 在办任务与进度在自己项目那一行(读 stage);待排的不算;没有任务的行只画段', async () => {
    paint()
    const [first, second] = await rows(2)
    expect(within(first as HTMLElement).getByText('第三期 · 制作中')).toBeInTheDocument()
    expect(within(first as HTMLElement).queryByText(/还在池子里/)).toBeNull()
    expect((second as HTMLElement).querySelectorAll('.ben-wb__tl-task')).toHaveLength(0)
  })

  it('★ 点一段 → 详情:哪条会话、起止、做了什么', async () => {
    paint()
    const [first] = await rows(2)
    fireEvent.click(within(first as HTMLElement).getByRole('button', { name: /^Claude 10:00–10:40/ }))
    const dialog = screen.getByRole('dialog', { name: 'Claude · 10:00–10:40' })
    expect(within(dialog).getByText('项目:回响实验室')).toBeInTheDocument()
    expect(within(dialog).getByText('做了什么:做第三期封面')).toBeInTheDocument()
    expect(within(dialog).getByText('会话:s-1')).toBeInTheDocument()
  })

  it('★ 手动补的段带「手动」标记,与自动段分得开', async () => {
    paint()
    const [, second] = await rows(2)
    const ima = within(second as HTMLElement).getByRole('button', { name: /^ima 15:00–15:30 整理素材/ })
    expect(ima).toHaveAttribute('data-manual', 'true')
    fireEvent.click(ima)
    expect(within(screen.getByRole('dialog')).getByText(TIMELINE_COPY.manual)).toBeInTheDocument()
  })
})

describe('「现在」一行', () => {
  it('★ 每家一格,与 /state 的会话一致;ima 未接入', async () => {
    paint()
    await rows(2)
    const now = screen.getByRole('group', { name: TIMELINE_COPY.now })
    const cells = [...now.querySelectorAll('.ben-wb__tl-now-cell')].map(one => one.textContent)
    expect(cells).toEqual(['Kimi·做图 12分钟', 'Codex·在跑 3分钟', 'Claude·在等你选', 'Gemini·空闲', 'ima·未接入'])
  })

  it('★ 在等你给红点(只有它一个);点开 = 悬浮窗里那张「等你确认」(带那一张的键)', async () => {
    const { onOpenWaiting } = paint()
    await rows(2)
    const dots = document.querySelectorAll('.ben-wb__tl-dot')
    expect(dots).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Claude 在等你,点开回答' }))
    expect(onOpenWaiting).toHaveBeenCalledWith('session:claude/s-9')
  })

  /**
   * 第四回合 v7 真机首验(2026-11-30):`/state.sessions` 空、`agents` 里 kimi `running: 2`,「现在」一行全写空闲。
   * 改成看 agents 的数 + 台账里还开着的段(/activity/day 回包的 `ongoing`,不分哪一天开的)。
   */
  it('★ 会话列表看不见、agents 里数在:写台账里还开着的那段;从没读到的那家写「读不到」', async () => {
    const agents = [
      { id: 'kimi', connected: true, online: true, running: 2, waiting: 0 },
      { id: 'codex', connected: false, online: false, running: 0, waiting: 0 },
      { id: 'claude', connected: false, online: false, running: 0, waiting: 0 },
    ]
    const ongoing = [
      ledger({ source: 'kimi', session_id: 'k-7', project: '工作台修复', start: at(17, 20), end: at(18), ongoing: true, activity: '跑整包' }),
      ledger({ source: 'kimi', session_id: 'k-8', project: '工作台修复', start: at(17, 48), end: at(18), ongoing: true, activity: '修时间带' }),
    ]
    paint({ state: workbenchState({ sessions: [], agents } as unknown as Partial<WorkbenchState>), ongoing })
    await waitFor(() => {
      const cells = [...document.querySelectorAll('.ben-wb__tl-now-cell')].map(one => one.textContent)
      expect(cells).toEqual(['Kimi·修时间带 12分钟 · 共2条', 'Codex·读不到', 'Claude·读不到', 'Gemini·读不到', 'ima·未接入'])
    })
  })

  /** 第五回合(2026-11-30):Claude 自报在等你 —— 红点点开只看它报的那句,不给答的入口(单向自报,答不了)。 */
  it('★ Claude 自报在等你:红点点开是它报的那句与如实说明,没有答的入口,也不去「等你确认」', async () => {
    const { onOpenWaiting } = paint({
      state: workbenchState({
        sessions: [],
        activity_external: [{ source: 'claude', state: 'waiting', activity: '要不要放开局域网免令牌', at: at(17, 59), since: at(17, 59), stale: false }],
      } as unknown as Partial<WorkbenchState>),
    })
    await rows(2)
    fireEvent.click(screen.getByRole('button', { name: 'Claude 在等你,点开看它报的那句' }))
    const dialog = screen.getByRole('dialog', { name: 'Claude 在等你' })
    expect(within(dialog).getByText('要不要放开局域网免令牌')).toBeInTheDocument()
    expect(within(dialog).getByText(TIMELINE_COPY.reportNote)).toBeInTheDocument()
    expect(within(dialog).queryByRole('textbox')).toBeNull()
    expect(onOpenWaiting).not.toHaveBeenCalled()
  })

  it('★ 外部自报的段与手动补的、自动观察的分得开(data-external + 详情里「外部自报」)', async () => {
    paint({ days: { '2026-11-29': [...TODAY, ledger({ source: 'claude', project: '回响实验室', start: at(12), end: at(12, 50), activity: '写第五回合', external: true } as Partial<LedgerSegment> & { source: string, project: string, start: number, end: number })] } })
    const [first] = await rows(2)
    const seg = within(first as HTMLElement).getByRole('button', { name: /^Claude 12:00–12:50/ })
    expect(seg).toHaveAttribute('data-external', 'true')
    expect(seg).toHaveAttribute('data-manual', 'false')
    fireEvent.click(seg)
    expect(within(screen.getByRole('dialog')).getByText(TIMELINE_COPY.externalTag)).toBeInTheDocument()
  })

  it('答完(会话不再等你):红点消', async () => {
    paint({ state: workbenchState({ sessions: [session('claude', 's-9', { elapsed_sec: 30 })] } as Partial<WorkbenchState>) })
    await rows(2)
    expect(document.querySelectorAll('.ben-wb__tl-dot')).toHaveLength(0)
  })
})

describe('补一笔(ima)', () => {
  it('★ 缺省 30 分钟:填一句话 → /activity/manual(source=ima、那一刻、30 分钟),记上就重读这一天', async () => {
    const { calls } = paint()
    await rows(2)
    fireEvent.click(screen.getByRole('button', { name: TIMELINE_COPY.add }))
    expect(screen.getByLabelText(TIMELINE_COPY.addSource)).toHaveValue('ima')
    expect(screen.getByLabelText(TIMELINE_COPY.addMinutes)).toHaveValue(30)
    fireEvent.change(screen.getByLabelText(TIMELINE_COPY.addProject), { target: { value: '一地金毛' } })
    fireEvent.change(screen.getByLabelText(TIMELINE_COPY.addStart), { target: { value: '15:00' } })
    fireEvent.change(screen.getByLabelText(TIMELINE_COPY.addActivity), { target: { value: '整理拍摄素材' } })
    const readsBefore = calls.filter(c => c.url.includes('/activity/day?date=2026-11-29')).length
    fireEvent.click(screen.getByRole('button', { name: TIMELINE_COPY.addSubmit }))
    await waitFor(() => expect(calls.some(c => c.url === `${BASE}/activity/manual`)).toBe(true))
    expect(calls.find(c => c.url === `${BASE}/activity/manual`)?.body).toEqual({ source: 'ima', project: '一地金毛', start: at(15), minutes: 30, activity: '整理拍摄素材' })
    await waitFor(() => expect(calls.filter(c => c.url.includes('/activity/day?date=2026-11-29')).length).toBeGreaterThan(readsBefore))
  })

  it('填了起止就按起止记(不带分钟)', async () => {
    const { calls } = paint()
    await rows(2)
    fireEvent.click(screen.getByRole('button', { name: TIMELINE_COPY.add }))
    fireEvent.change(screen.getByLabelText(TIMELINE_COPY.addStart), { target: { value: '15:00' } })
    fireEvent.change(screen.getByLabelText(TIMELINE_COPY.addEnd), { target: { value: '15:45' } })
    fireEvent.change(screen.getByLabelText(TIMELINE_COPY.addActivity), { target: { value: '对口播稿' } })
    fireEvent.click(screen.getByRole('button', { name: TIMELINE_COPY.addSubmit }))
    await waitFor(() => expect(calls.some(c => c.url === `${BASE}/activity/manual`)).toBe(true))
    expect(calls.find(c => c.url === `${BASE}/activity/manual`)?.body).toEqual({ source: 'ima', project: '', start: at(15), end: at(15, 45), activity: '对口播稿' })
  })

  it('没写干了什么:不发,当场说一句', async () => {
    const { calls } = paint()
    await rows(2)
    fireEvent.click(screen.getByRole('button', { name: TIMELINE_COPY.add }))
    fireEvent.click(screen.getByRole('button', { name: TIMELINE_COPY.addSubmit }))
    expect(screen.getByRole('alert')).toHaveTextContent(TIMELINE_COPY.addNeedWhat)
    expect(calls.some(c => c.url === `${BASE}/activity/manual`)).toBe(false)
  })
})

describe('日期', () => {
  const DAYS = { '2026-11-29': TODAY, '2026-11-28': [ledger({ source: 'codex', session_id: 'c-0', project: 'Manboo', start: at(20, 0, 28), end: at(21, 0, 28), activity: '修脚本' })] }

  it('★ 点「前一天」看昨天(读那一天的台账与派活);今天不能往后翻', async () => {
    const { calls } = paint({ days: DAYS })
    await rows(2)
    expect(screen.getByRole('button', { name: TIMELINE_COPY.nextDay })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: TIMELINE_COPY.prevDay }))
    const [only] = await rows(1)
    expect(only?.dataset.project).toBe('Manboo')
    expect(calls.some(c => c.url === `${BASE}/activity/day?date=2026-11-28`)).toBe(true)
    expect(calls.some(c => c.url === `${BASE}/collab/runs?date=2026-11-28`)).toBe(true)
    // 翻到历史:不列今天的在办任务;能往后翻,也能一下回到今天。
    expect(document.querySelectorAll('.ben-wb__tl-task')).toHaveLength(0)
    expect(screen.getByRole('button', { name: TIMELINE_COPY.nextDay })).not.toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: TIMELINE_COPY.backToday }))
    await rows(2)
  })

  it('★ 点日期直接选一天;没有记录的日子如实空着,不编一行(今天有在办任务也不编)', async () => {
    const { calls } = paint({ days: DAYS })
    await rows(2)
    fireEvent.change(screen.getByLabelText(TIMELINE_COPY.pickDay), { target: { value: '2026-11-20' } })
    await waitFor(() => expect(calls.some(c => c.url === `${BASE}/activity/day?date=2026-11-20`)).toBe(true))
    expect(await screen.findByText(TIMELINE_COPY.empty)).toBeInTheDocument()
    expect(document.querySelectorAll('.ben-wb__tl-row')).toHaveLength(0)
  })

  it('★ 今天一笔都没有:空白(在办任务不拿来编一行)', async () => {
    paint({ days: {}, runs: {} })
    expect(await screen.findByText(TIMELINE_COPY.empty)).toBeInTheDocument()
    expect(document.querySelectorAll('.ben-wb__tl-row')).toHaveLength(0)
  })
})

describe('展开完整协作区', () => {
  it('★ 那颗键交给外面(旧协作区全部功能在那一层,平时不出现)', async () => {
    const { onOpenFullCollab } = paint()
    await rows(2)
    fireEvent.click(screen.getByRole('button', { name: TIMELINE_COPY.fullCollab }))
    expect(onOpenFullCollab).toHaveBeenCalledTimes(1)
  })

  it('协作区没开(没接任务账 / 没启用):不画那颗键', async () => {
    paint({ full: false })
    await rows(2)
    expect(screen.queryByRole('button', { name: TIMELINE_COPY.fullCollab })).toBeNull()
  })
})
