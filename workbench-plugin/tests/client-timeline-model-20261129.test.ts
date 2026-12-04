/**
 * 「项目时间带」的算法(2026-11-29 自媒体布局第四回合 B + C + F:协作区收编)。
 *
 * 维护者:一个人 + 多个 AI 工具,一个项目同时用 Kimi / Codex / Claude 分工 —— 要「一眼看到现在、一屏看懂今天」。
 * 这一份钉纯函数(timelineModel.ts),验收口径 2 / 3 / 4 / 8 的算法部分:
 * - 横轴默认 9:00–24:00,当天有更早的记录就包住;
 * - 一行一个项目,手动会话段与派活段(RunSegment)同口径叠在一行;空的项目行不画(只有任务、没有段的项目也不画);
 * - 行里列在办任务与进度(选题读 stage、功能读 feature_stage、其余读状态),只在看今天时列;
 * - 「现在」一行:每家挑最要紧的那条会话;「在等你」带键(悬浮窗里那张「等你确认」认这个键);ima 未接入;
 * - 各家固定色 = 工作台「一家一色」那一套(与卡面上那一家的小名牌同值),三家各不相同,红只留给「在等你」。
 */
import { describe, expect, it } from 'vitest'
import type { AgentView, RunSegment, SessionView, TaskView } from '../src/protocol.ts'
import { STYLE } from '../src/client/style.ts'
import {
  TIMELINE_FAMILY, TIMELINE_NAMES, dayStartSec, mergeSegments, nowCells, runToSegment, timelineRange, timelineRows,
  type BandSegment,
} from '../src/client/timelineModel.ts'

const DATE = '2026-11-29'
/** 本机日历上那一天的 h:m(不管跑用例的机器在哪个时区)。 */
const at = (h: number, m = 0): number => Math.floor(new Date(2026, 10, 29, h, m).getTime() / 1000)
const iso = (h: number, m = 0): string => new Date(at(h, m) * 1000).toISOString()
const NOW = at(18)

function seg(over: Partial<BandSegment> & { source: string, project: string, start: number, end: number }): BandSegment {
  return { key: `${over.source}:${over.start}`, ongoing: false, ...over }
}

function task(id: string, over: Partial<TaskView> = {}): TaskView {
  return { id, title: id, status: 'doing', source: { kind: 'manual' }, created_at: iso(8), updated_at: iso(8), ...over } as TaskView
}

const PROJECTS: Record<string, string> = { p1: '回响实验室', p2: '一地金毛' }
const projectName = (id: string | undefined): string => (id === undefined ? '未归类' : PROJECTS[id] ?? id)

describe('横轴', () => {
  it('默认 9:00–24:00', () => {
    expect(timelineRange([], DATE)).toEqual([at(9), dayStartSec(DATE) + 24 * 3600])
  })
  it('当天有更早的记录就包住(按整点);再晚也不出这一天', () => {
    expect(timelineRange([{ start: at(7, 30), end: at(8) }], DATE)[0]).toBe(at(7))
    expect(timelineRange([{ start: at(23), end: at(23, 50) }], DATE)[1]).toBe(dayStartSec(DATE) + 24 * 3600)
  })
})

describe('按项目分行', () => {
  const segments: BandSegment[] = [
    seg({ source: 'codex', project: '回响实验室', start: at(11), end: at(11, 30), activity: '跑数据' }),
    seg({ source: 'claude', project: '回响实验室', start: at(10), end: at(10, 40), activity: '做第三期封面' }),
    seg({ source: 'kimi', project: '一地金毛', start: at(14), end: at(14, 12), activity: '做图' }),
    seg({ source: 'kimi', project: '', start: at(15), end: at(15, 5) }),
    // 昨天的段不进今天这一页。
    seg({ source: 'claude', project: '回响实验室', start: at(10) - 86400, end: at(11) - 86400 }),
  ]

  it('★ 一行一个项目;同一项目里各家的段按时间排;没归属的归「未归类」;别的日子的段不进来', () => {
    const rows = timelineRows({ date: DATE, isToday: true, segments, tasks: [], projectName })
    expect(rows.map(row => row.project)).toEqual(['回响实验室', '一地金毛', '未归类'])
    expect(rows[0]?.segments.map(one => one.source)).toEqual(['claude', 'codex'])
    expect(rows[0]?.segments.map(one => one.activity)).toEqual(['做第三期封面', '跑数据'])
  })

  it('★ 在办任务与进度挂在自己项目那一行:选题读 stage、功能读 feature_stage、其余读状态;待排 / 完成 / 取消不算在办', () => {
    const tasks = [
      task('t1', { title: '第三期', kind: 'topic', stage: '制作中', project_id: 'p1' }),
      task('t2', { title: '时间带', kind: 'feature', feature_stage: '验收', project_id: 'p1', status: 'confirm' }),
      task('t3', { title: '剪口播', project_id: 'p2', status: 'todo' }),
      task('t4', { title: '还在池子里', kind: 'topic', stage: '灵感', project_id: 'p1', status: 'backlog' }),
      task('t5', { title: '发完了', project_id: 'p1', status: 'done' }),
      task('t6', { title: '不做了', project_id: 'p2', status: 'canceled' }),
    ]
    const rows = timelineRows({ date: DATE, isToday: true, segments, tasks, projectName })
    expect(rows[0]?.tasks).toEqual([
      { id: 't1', title: '第三期', progress: '制作中' },
      { id: 't2', title: '时间带', progress: '验收' },
    ])
    expect(rows[1]?.tasks).toEqual([{ id: 't3', title: '剪口播', progress: '待办' }])
    // 没有任务的行只画活跃段。
    expect(rows[2]?.tasks).toEqual([])
  })

  it('★ 空的项目行不画:只有在办任务、当天一段都没有的项目不出一行;一段都没有的日子一行都没有', () => {
    const tasks = [task('t9', { title: '只在板上', project_id: 'p2' })]
    expect(timelineRows({ date: DATE, isToday: true, segments: [], tasks, projectName })).toEqual([])
    const rows = timelineRows({ date: DATE, isToday: true, segments: segments.slice(0, 2), tasks, projectName })
    expect(rows.map(row => row.project)).toEqual(['回响实验室'])
  })

  it('翻到历史那一天不列任务(任务的进度是现在的,不是那一天的)', () => {
    const tasks = [task('t1', { kind: 'topic', stage: '制作中', project_id: 'p1' })]
    const rows = timelineRows({ date: DATE, isToday: false, segments, tasks, projectName })
    expect(rows.every(row => row.tasks.length === 0)).toBe(true)
  })
})

describe('派活段与手动会话段同口径', () => {
  const run = (over: Partial<RunSegment>): RunSegment => ({ task_id: 't1', source: 'kimi', status: 'done', started_at: iso(16), ...over }) as RunSegment

  it('★ RunSegment → 同一种段:那一家、那张卡的项目、卡的标题当「在做的事」,标着「派活」', () => {
    const tasks = [task('t1', { title: '第三期封面', project_id: 'p1' })]
    const one = runToSegment(run({ execution_started_observed_at: iso(16, 2), execution_finished_observed_at: iso(16, 30), finished_at: iso(16, 31) }), tasks, projectName, NOW)
    expect(one).toMatchObject({ source: 'kimi', project: '回响实验室', start: at(16, 2), end: at(16, 30), ongoing: false, activity: '第三期封面', dispatched: true, task_id: 't1' })
  })

  it('没开工证据就从派出那一刻算;没收场就画到现在', () => {
    const one = runToSegment(run({ status: 'running' }), [], projectName, NOW)
    expect(one).toMatchObject({ start: at(16), end: NOW, ongoing: true, project: '未归类' })
  })

  it('★ 同一条会话既在台账里又是派活:只画一段(派活那段,它带着卡的项目)', () => {
    const ledger = [
      seg({ source: 'kimi', session_id: 'r-1', project: '未归类', start: at(16), end: at(16, 30) }),
      seg({ source: 'claude', session_id: 's-1', project: '回响实验室', start: at(10), end: at(10, 40) }),
    ]
    const runs = [seg({ source: 'kimi', session_id: 'r-1', project: '回响实验室', start: at(16), end: at(16, 30), dispatched: true })]
    expect(mergeSegments(ledger, runs).map(one => `${one.source}:${one.project}:${one.dispatched === true}`))
      .toEqual(['claude:回响实验室:false', 'kimi:回响实验室:true'])
  })
})

describe('「现在」一行', () => {
  function session(agent: string, id: string, over: Partial<SessionView> = {}): SessionView {
    return { agent, session_id: id, project: '回响实验室', status: 'running', elapsed_sec: 0, unread: false, updated_at: iso(18), ...over } as SessionView
  }

  it('★ Kimi / Codex / Claude / Gemini / ima 各一格:在干活写在做的事 + 几分钟,读不到写「在跑」;在等你带键;ima 未接入', () => {
    const cells = nowCells([
      session('kimi', 'k-1', { elapsed_sec: 12 * 60, activity: { line: '做图', at: iso(18) } }),
      session('codex', 'c-1', { elapsed_sec: 3 * 60 }),
      session('claude', 's-9', { status: 'waiting', ask: { kind: 'choose', question: '用哪一版封面?', since: iso(17, 50), by: 'rules' } }),
    ], new Set(['session:claude/s-9']))
    expect(cells.map(one => [one.source, one.text, one.waiting])).toEqual([
      ['kimi', '做图 12分钟', false],
      ['codex', '在跑 3分钟', false],
      ['claude', '在等你选', true],
      ['gemini', '空闲', false],
      ['ima', '未接入', false],
    ])
    expect(cells[2]?.askKey).toBe('session:claude/s-9')
    expect(TIMELINE_NAMES.kimi).toBe('Kimi')
  })

  it('同一家好几条会话:在等你 > 在干活 > 其余;工作台自检那几条不算他的', () => {
    const cells = nowCells([
      session('claude', 's-1', { elapsed_sec: 600 }),
      session('claude', 's-2', { status: 'waiting', wait_reason: 'approval' }),
      session('kimi', 'k-1', { selfcheck: { kind: 'probe' } as never }),
    ], new Set())
    expect(cells.find(one => one.source === 'claude')).toMatchObject({ text: '在等你批', waiting: true })
    // 不在「等你确认」那一堆里:没有键(点开就展开悬浮窗,不摊某一张)。
    expect(cells.find(one => one.source === 'claude')?.askKey).toBeUndefined()
    expect(cells.find(one => one.source === 'kimi')).toMatchObject({ text: '空闲', waiting: false })
  })

  it('额度见底 / 出错的停着不算「在等你」(没有红点);做完了算空闲(2026-11-30 第五回合:三态口径)', () => {
    const cells = nowCells([
      session('kimi', 'k-1', { status: 'waiting', wait_reason: 'quota' }),
      session('codex', 'c-1', { status: 'error' }),
      session('claude', 's-1', { status: 'done', unread: true }),
    ], new Set())
    expect(cells.slice(0, 3).map(one => [one.text, one.waiting])).toEqual([['额度不足', false], ['出错了', false], ['空闲', false]])
    expect(nowCells([], new Set()).slice(0, 3).map(one => one.text)).toEqual(['空闲', '空闲', '空闲'])
  })

  it('在做的事太长就截短(这一行要一眼看完)', () => {
    const [kimi] = nowCells([session('kimi', 'k-1', { elapsed_sec: 60, activity: { line: '把第三期的封面三个版本都过一遍再挑', at: iso(18) } })], new Set())
    expect(kimi?.text).toBe('把第三期的封面三个版本都… 1分钟')
  })
})

/**
 * 第四回合 v7 真机首验(2026-11-30):Kimi / Codex / Claude 都在干活,「现在」一行全写「空闲」。
 * 证据:`/state.agents` 里 kimi `running: 2`,`/state.sessions` 却一条都没有 —— 挂在事项上的会话只从执行对账那一路投影,
 * 对账核不到来源时那条会话整条不进 `/state.sessions`,而 `agents` 的数是会话表现数的(两边对不上);
 * Claude / Codex `connected: false`(工作台启动以来一条都没读到)。原来只看 `sessions`,于是静默装死。
 * 接缝:`agents` 里某家在干活 / 在等而 `sessions` 里看不见 → 不许写「空闲」:有台账里还开着的那段就写它在做的事,
 * 没有就如实写「读不到在做什么」;那一家从没读到过 → 写「读不到」。`agents` 整块缺席(老服务)照旧只看 sessions。
 */
describe('「现在」一行不许静默装死(会话列表看不见、数却在)', () => {
  function agent(id: string, over: Partial<AgentView> = {}): AgentView {
    return { id, connected: true, online: true, running: 0, waiting: 0, ...over } as AgentView
  }
  const AGENTS = [agent('kimi', { running: 2 }), agent('codex', { connected: false, online: false }), agent('claude', { connected: false, online: false })]

  it('★ 接缝:agents 里 kimi 在跑 2 条、sessions 一条都没有 —— 不写空闲,写台账里还开着的那段在做的事 + 几分钟 + 共几条', () => {
    const ongoing = [
      seg({ source: 'kimi', session_id: 'k-1', project: '工作台修复', start: NOW - 40 * 60, end: NOW, ongoing: true, activity: '跑整包' }),
      seg({ source: 'kimi', session_id: 'k-2', project: '工作台修复', start: NOW - 12 * 60, end: NOW, ongoing: true, activity: '修时间带' }),
    ]
    const cells = nowCells([], new Set(), { agents: AGENTS, ongoing, nowSec: NOW })
    expect(cells.find(one => one.source === 'kimi')).toMatchObject({ text: '修时间带 12分钟 · 共2条', waiting: false })
  })

  it('★ 台账里也没有开着的那段:如实写「读不到在做什么」,不写空闲', () => {
    const cells = nowCells([], new Set(), { agents: AGENTS, ongoing: [], nowSec: NOW })
    expect(cells.find(one => one.source === 'kimi')?.text).toBe('在跑 2条(读不到在做什么)')
    const single = nowCells([], new Set(), { agents: [agent('kimi', { running: 1 })], ongoing: [], nowSec: NOW })
    expect(single.find(one => one.source === 'kimi')?.text).toBe('在跑(读不到在做什么)')
  })

  it('★ 工作台启动以来一条都没读到的那家(connected: false):写「读不到」,不写空闲', () => {
    const cells = nowCells([], new Set(), { agents: AGENTS, ongoing: [], nowSec: NOW })
    expect(cells.find(one => one.source === 'codex')?.text).toBe('读不到')
    expect(cells.find(one => one.source === 'claude')?.text).toBe('读不到')
    // 这台电脑上没认出来的那家(agents 里没有它)同样是读不到。
    expect(nowCells([], new Set(), { agents: [agent('kimi')], ongoing: [], nowSec: NOW }).find(one => one.source === 'claude')?.text).toBe('读不到')
  })

  it('★ 看不见的那条在等你:红点照给(写明读不到详情),点开只能展开悬浮窗(没有那一张的键)', () => {
    const cells = nowCells([], new Set(), { agents: [agent('kimi', { waiting: 1 })], ongoing: [], nowSec: NOW })
    expect(cells.find(one => one.source === 'kimi')).toMatchObject({ text: '在等你(读不到详情)', waiting: true })
    expect(cells.find(one => one.source === 'kimi')?.askKey).toBeUndefined()
  })

  it('接上了、真没活:还是空闲;看得见的会话照旧以它为准', () => {
    const idle = nowCells([], new Set(), { agents: [agent('kimi'), agent('codex'), agent('claude')], ongoing: [], nowSec: NOW })
    expect(idle.slice(0, 3).map(one => one.text)).toEqual(['空闲', '空闲', '空闲'])
    const seen = nowCells([{ agent: 'kimi', session_id: 'k-1', project: 'x', status: 'running', elapsed_sec: 5 * 60, unread: false, updated_at: iso(18), activity: { line: '做图', at: iso(18) } } as SessionView],
      new Set(), { agents: [agent('kimi', { running: 1 })], ongoing: [], nowSec: NOW })
    expect(seen[0]?.text).toBe('做图 5分钟')
  })

  it('agents 整块缺席(老服务端)或是空的:照旧只看 sessions', () => {
    expect(nowCells([], new Set(), { agents: [], ongoing: [], nowSec: NOW }).slice(0, 3).map(one => one.text)).toEqual(['空闲', '空闲', '空闲'])
    expect(nowCells([], new Set()).slice(0, 3).map(one => one.text)).toEqual(['空闲', '空闲', '空闲'])
  })
})

describe('各家固定色', () => {
  /** style.ts 里那一家小名牌的底色 / 字色(`.ben-wb__task-who[data-agent=…]`)。 */
  function badge(agent: string): { bg: string, fg: string } {
    const m = new RegExp(`\\.ben-wb__task-who\\[data-agent=${agent}\\]\\{background:(#[0-9a-f]{6});color:(#[0-9a-f]{6})\\}`).exec(STYLE)
    if (m === null) throw new Error(`style.ts 里没有 ${agent} 的名牌色`)
    return { bg: m[1] as string, fg: m[2] as string }
  }

  it('★ Kimi / Codex / Claude 各一个固定色,就是工作台「一家一色」那一套(与卡面上那一家的小名牌同值)', () => {
    for (const agent of ['kimi', 'codex', 'claude']) expect(TIMELINE_FAMILY[agent], agent).toEqual(badge(agent))
    const bgs = ['kimi', 'codex', 'claude'].map(agent => TIMELINE_FAMILY[agent]?.bg)
    expect(new Set(bgs).size).toBe(3)
  })

  it('红只留给「在等你」:三家的色里没有宿主那档红', () => {
    const all = JSON.stringify(TIMELINE_FAMILY).toLowerCase()
    expect(all).not.toContain('#ef7777')
    expect(all).not.toContain('error')
  })
})
