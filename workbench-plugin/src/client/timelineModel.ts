/**
 * 「项目时间带」的算法(2026-11-29 自媒体布局第四回合 B + C + F:协作区收编)。纯函数,一行 I/O 都没有。
 *
 * 维护者:一个人 + 多个 AI 工具,一个项目同时用 Kimi / Codex / Claude 分工 —— 要「一眼看到现在、一屏看懂今天」。
 * - 一行一个**项目**:手动会话段(活跃台账 /activity/day)与派活段(/collab/runs?date= 的 RunSegment)**同口径**叠在同一行,
 *   不分成两个概念;同一条会话既在台账里又是派活,只画派活那一段(它带着卡的项目)。
 * - **空的项目行不画**:当天一段都没有的项目不出一行(只有在办任务也不出) —— 没填任何数据的日子如实空白。
 * - 有段的那一行列这个项目的在办任务与进度(选题读 stage、功能读 feature_stage、其余读状态;不新造一套进度)。只在看今天时列:
 *   任务的进度是现在的,不是历史那一天的。
 * - 横轴默认 9:00–24:00;当天有更早的记录就包住(按整点)。一段记在它开始的那一天(跨午夜的不拆)。
 * - 「现在」一行:每家挑最要紧的那条会话;「在等你」是唯一要处理的(红点),带「等你确认」那一堆里那一张的键;
 *   窗口型来源(ima)没有会话记录文件,写「未接入」。
 * - 各家固定色 = 工作台「一家一色」那一套(style.ts `.ben-wb__task-who[data-agent=…]`,两套布局共用):
 *   底取深那一档、字取浅那一档,与卡面上那一家的小名牌同一个样子 —— 克制;红只留给「在等你」。
 */
import type { ActivityExternalView, AgentView, RunSegment, SessionView, TaskView } from '../protocol.ts'
import { STATUS_TITLES } from '../protocol.ts'
import { isHisSession } from '../running.ts'
import { sessionJobId } from '../server/jobKey.ts'

export const TIMELINE_COPY = {
  title: '项目时间带',
  now: '现在',
  empty: '这一天没有记录',
  prevDay: '前一天',
  nextDay: '后一天',
  pickDay: '选日期',
  today: '今天',
  backToday: '回到今天',
  add: '补一笔',
  addSource: '补哪一家',
  addProject: '为哪个项目',
  addMinutes: '干了多少分钟',
  addStart: '从几点开始',
  addEnd: '到几点结束',
  addActivity: '干了什么',
  addSubmit: '记上',
  addCancel: '先不记',
  addNeedWhat: '写一句干了什么再记',
  addNeedStart: '补以前那天要写从几点开始',
  addBadTime: '起止不对:结束要晚于开始',
  addFailed: '没记上,再试一次',
  manual: '手动',
  dispatched: '派活',
  fullCollab: '展开完整协作区',
  unwired: '未接入',
  idle: '空闲',
  /** 工作台启动以来这一家一条都没读到(没装 / 没接上 / 一直没动),或这台电脑上没认出它。 */
  unread: '读不到',
  unreadTip: '工作台启动以来没读到这一家的任何会话:没装、读不到它的会话记录,或一直没动',
  /** 外部自报在干活、却超过 3 分钟没新心跳(2026-11-30 第五回合 ②)。 */
  staleTip: '超过 3 分钟没收到它的心跳:不假装还在跑',
  /** 外部自报在等你:红点点开只看它报的那句。 */
  reportNote: '这是它自己报上来的一句;工作台替不了它答,去它那边回。',
  /** 外部自报的段(它自己 curl 报的,不是工作台观察到的)。 */
  externalTag: '外部自报',
} as const

/** 「现在」一行与图例按这个顺序。以后接别家往这里加一个字(台账的来源表同步加,见 server/activityLedger.ts)。 */
export const TIMELINE_SOURCES = ['kimi', 'codex', 'claude', 'gemini'] as const
/** 窗口型来源(没有会话记录文件):不进台账,只能手动补一笔;「现在」一行写「未接入」。 */
export const TIMELINE_WINDOW_SOURCES = ['ima'] as const

/** 各家在时间带上的名字。不认识的来源退回登记表里的名字。 */
export const TIMELINE_NAMES: Readonly<Record<string, string>> = { kimi: 'Kimi', codex: 'Codex', claude: 'Claude', gemini: 'Gemini', ima: 'ima' }

/**
 * 各家固定色:与 style.ts 里那一家小名牌(`.ben-wb__task-who[data-agent=…]`)同值,两处要改一起改
 * (client-timeline-model 那条用例对着 style.ts 钉住)。ima(窗口型、只能手动补)不在家族色里,走中性那一档。
 */
export const TIMELINE_FAMILY: Readonly<Record<string, { bg: string, fg: string }>> = {
  claude: { bg: '#4a3324', fg: '#e8a87c' },
  codex: { bg: '#25402f', fg: '#7fd1a0' },
  kimi: { bg: '#3b2b4d', fg: '#c9a0f0' },
  gemini: { bg: '#4d4023', fg: '#f0c96c' },
}
const WINDOW_FAMILY = { bg: 'var(--wb-field)', fg: 'var(--wb-ink)' }

/** 那一家的段色:家族色;ima 中性;不认识的来源(以后接的)用登记表那一格的颜色、深字。 */
export function familyOf(source: string, registryColor: string): { bg: string, fg: string } {
  const known = TIMELINE_FAMILY[source]
  if (known !== undefined) return known
  if ((TIMELINE_WINDOW_SOURCES as readonly string[]).includes(source)) return WINDOW_FAMILY
  return { bg: registryColor, fg: '#171717' }
}

/** 台账里的一段(与服务端 activityLedger.ts 的 ActivitySegment 同形)。 */
export interface LedgerSegment {
  key: string
  source: string
  session_id?: string
  project: string
  /** Unix 秒。 */
  start: number
  end: number
  ongoing: boolean
  activity?: string
  manual?: true
  /** 外部自报(Claude 心跳;2026-11-30 第五回合 ②)。 */
  external?: true
}

/** 画在时间带上的一段:台账段或派活段,同一个口径。 */
export interface BandSegment extends LedgerSegment {
  /** 派活产生的(RunSegment):详情里说一句,样子与手动会话段一样。 */
  dispatched?: true
  task_id?: string
  run_status?: RunSegment['status']
}

export interface TimelineRow {
  project: string
  segments: BandSegment[]
  tasks: { id: string, title: string, progress: string }[]
}

/** 本机日历那一天 0 点的 Unix 秒。 */
export function dayStartSec(date: string): number {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number]
  return Math.floor(new Date(y, m - 1, d).getTime() / 1000)
}

/** 横轴:默认 9–24 点;有更早的段就包住(按整点,夹在 0–24)。回 [起, 止] 的 Unix 秒。 */
export function timelineRange(segments: readonly { start: number, end: number }[], date: string): [number, number] {
  const base = dayStartSec(date)
  let from = 9
  let to = 24
  for (const seg of segments) {
    from = Math.min(from, Math.max(0, Math.floor((seg.start - base) / 3600)))
    to = Math.max(to, Math.min(24, Math.ceil((seg.end - base) / 3600)))
  }
  return [base + from * 3600, base + to * 3600]
}

/**
 * 派活段 → 时间带上的一段。起点:有开工证据取开工(本机观察到的),没有取派出;
 * 终点:交回 / 收场;还没收场就画到 nowSec(详情里写着它此刻的状态)。
 */
export function runToSegment(run: RunSegment, tasks: readonly TaskView[], projectName: (id: string | undefined) => string, nowSec: number): BandSegment | undefined {
  const start = Math.floor(Date.parse(run.execution_started_observed_at ?? run.started_at) / 1000)
  if (!Number.isFinite(start)) return undefined
  const finished = run.execution_finished_observed_at ?? run.finished_at
  const endAt = finished === undefined ? nowSec : Math.floor(Date.parse(finished) / 1000)
  const task = tasks.find(one => one.id === run.task_id)
  const source = (run.source === 'unknown' && run.agent !== undefined ? run.agent : run.source).toLowerCase()
  return {
    key: `run:${run.task_id}:${run.session_id ?? run.started_at}`,
    source,
    ...(run.session_id === undefined ? {} : { session_id: run.session_id }),
    project: projectName(task?.project_id),
    start,
    end: Number.isFinite(endAt) ? Math.max(endAt, start) : start,
    ongoing: finished === undefined,
    ...(task === undefined ? {} : { activity: task.title }),
    dispatched: true,
    task_id: run.task_id,
    run_status: run.status,
  }
}

/** 台账段 + 派活段:同一条会话两边都有时只留派活那一段(不重复算时长),按开始时刻排。 */
export function mergeSegments(ledger: readonly BandSegment[], runs: readonly BandSegment[]): BandSegment[] {
  const runSessions = new Set(runs.map(one => one.session_id).filter((id): id is string => id !== undefined))
  return [...ledger.filter(one => one.session_id === undefined || !runSessions.has(one.session_id)), ...runs]
    .sort((a, b) => a.start - b.start)
}

/** 在办 = 已经排上、还没收场(待排的选题池、完成、取消都不算)。 */
const IN_HAND: readonly TaskView['status'][] = ['todo', 'doing', 'confirm', 'blocked']

/**
 * 按项目分行:只取开始在这一天的段;空的项目行不画。今天才列在办任务。
 * 行的顺序:当天最早有动静的在上。
 */
export function timelineRows(input: {
  date: string
  isToday: boolean
  segments: readonly BandSegment[]
  tasks: readonly TaskView[]
  projectName: (id: string | undefined) => string
}): TimelineRow[] {
  const base = dayStartSec(input.date)
  const rows = new Map<string, TimelineRow>()
  for (const seg of input.segments) {
    if (seg.start < base || seg.start >= base + 86400) continue
    const name = seg.project.trim() === '' ? '未归类' : seg.project
    const row = rows.get(name) ?? { project: name, segments: [], tasks: [] }
    rows.set(name, row)
    row.segments.push(seg)
  }
  if (input.isToday) {
    for (const task of input.tasks) {
      if (!IN_HAND.includes(task.status) || task.project_id === undefined) continue
      const row = rows.get(input.projectName(task.project_id))
      if (row === undefined) continue
      row.tasks.push({ id: task.id, title: task.title, progress: task.stage ?? task.feature_stage ?? STATUS_TITLES[task.status] })
    }
  }
  return [...rows.values()]
    .map(row => ({ ...row, segments: [...row.segments].sort((a, b) => a.start - b.start) }))
    .sort((a, b) => (a.segments[0]?.start ?? 0) - (b.segments[0]?.start ?? 0) || a.project.localeCompare(b.project))
}

export interface NowCell {
  source: string
  /** 状态那几个字:在做的事 + 几分钟 / 在跑 / 在等你(选) / 空闲 / 未接入。 */
  text: string
  /** 在等你(红点)。 */
  waiting: boolean
  /** 「等你确认」那一堆里那一张的键(那条会话在堆里才有):红点点开摊这一张。 */
  askKey?: string
  /** 悬停说明(读不到是为什么)。 */
  tip?: string
  /** 外部自报在等你时它报的那一句(红点点开只看它,不给答的入口)。 */
  report?: string
  /** 这一格读的是外部自报。 */
  external?: true
}

const ASK_VERB: Readonly<Record<NonNullable<SessionView['ask']>['kind'], string>> = { choose: '选', approve: '批', do: '做', review: '看' }

/** 停着在等他(要他答 / 批);额度见底、出错那两种停着不算。 */
function waitsOnHim(session: SessionView): boolean {
  return session.status === 'waiting' && session.wait_reason !== 'quota' && session.wait_reason !== 'error'
}

function rankOf(session: SessionView): number {
  if (waitsOnHim(session)) return 0
  if (session.status === 'running') return 1
  if (session.status === 'waiting') return 2
  if (session.status === 'error') return 3
  if (session.status === 'done') return 4
  return 5
}

/** 在做的事截到一眼看完。 */
function clipLine(line: string, max = 12): string {
  const chars = [...line.trim()]
  return chars.length <= max ? chars.join('') : `${chars.slice(0, max).join('')}…`
}

/**
 * 「现在」一行:每家挑最要紧的那条会话(在等你 > 在干活 > 其余),工作台自检起的会话不算他的;
 * 窗口型来源写「未接入」。`pileKeys` = 「等你确认」那一堆此刻的键(waitingOf(state).items[].key)。
 *
 * **三态口径**(2026-11-30 第五回合:维护者要「状态对」,不要细节):空闲 / 在干活 / 在等他。做完了、被他停下都是空闲;
 * 额度见底、真出错照旧单说(那是要他知道的事)。在做的事读不到时退回会话标题。
 *
 * **不许静默装死**(2026-11-30 v7 真机首验:Kimi / Codex / Claude 都在干活,这一行全写「空闲」)。
 * `/state.sessions` 不是会话表的全集:挂在事项上的会话只从执行对账那一路投影,对账核不到来源时整条不进来;
 * 而 `agents[].running / waiting` 是会话表现数的。所以 `extra.agents` 给了(且不空)时拿它对一遍:
 * - 看得见的会话照旧以它为准;
 * - 数里有、列表里没有的在等你 → 照给红点,写明「读不到详情」(没有那一张的键,点开只展开悬浮窗);
 * - 数里有、列表里没有的在干活 → 写台账里此刻还开着的那段(`extra.ongoing`,/activity/day 回包的 ongoing)在做的事 + 几分钟,
 *   在跑不止一条再写「共 N 条」;台账里也没有就如实写「读不到在做什么」;
 * - 那一家工作台启动以来一条都没读到(`connected: false`),或 agents 里没有它 → 「读不到」;
 * - 接上了、真没活 → 空闲。
 * `extra.agents` 缺席或是空的(老服务端 / 用例)→ 照旧只看 sessions。
 *
 * **外部自报**(`extra.external`,/state.activity_external;第五回合 ②,Claude 心跳):本机看得见的会话在等你时以它为准;
 * 否则自报在等你 → 红点 + 它等的是什么(`report`,点开只看这句);本机在跑 → 本机为准;自报在干活 → 它报的那句 + 从开工算起几分钟;
 * **在干活却超过 3 分钟没新心跳 → 读不到**(悬停说明);自报做完 / 空闲 → 空闲(它读得到,只是没活)。
 */
export function nowCells(
  sessions: readonly SessionView[],
  pileKeys: ReadonlySet<string>,
  extra: {
    agents?: readonly AgentView[] | undefined
    ongoing?: readonly LedgerSegment[] | undefined
    external?: readonly ActivityExternalView[] | undefined
    nowSec?: number | undefined
  } = {},
): NowCell[] {
  const his = sessions.filter(isHisSession)
  const agents = extra.agents !== undefined && extra.agents.length > 0 ? extra.agents : undefined
  const cells: NowCell[] = TIMELINE_SOURCES.map((source) => {
    const mine = his.filter(one => one.agent === source)
    const pick = [...mine].sort((a, b) => rankOf(a) - rankOf(b) || a.elapsed_sec - b.elapsed_sec)[0]
    const counted = agents?.find(one => one.id === source)
    const reported = extra.external?.find(one => one.source === source)
    const nowSec = extra.nowSec
    if (pick !== undefined && waitsOnHim(pick)) {
      const verb = pick.ask !== undefined ? ASK_VERB[pick.ask.kind] : pick.wait_reason === 'approval' ? '批' : ''
      const key = sessionJobId(pick.agent, pick.session_id)
      return { source, text: `在等你${verb}`, waiting: true, ...(pileKeys.has(key) ? { askKey: key } : {}) }
    }
    if (reported !== undefined && reported.state === 'waiting' && !reported.stale) {
      const what = reported.activity?.trim() ?? ''
      return {
        // 前面有「在等你:」四个字,那一句截到 10 个字(全文在 report 里,点开看)。
        source, text: what === '' ? '在等你' : `在等你:${clipLine(what, 10)}`, waiting: true, external: true,
        ...(what === '' ? {} : { report: what }),
      }
    }
    // 数里在等、列表里看不见那一条:红点照给,如实说读不到详情。
    if (counted !== undefined && counted.waiting > mine.filter(one => one.status === 'waiting').length) {
      return { source, text: '在等你(读不到详情)', waiting: true }
    }
    if (pick !== undefined && pick.status === 'running') {
      const minutes = Math.max(1, Math.round(pick.elapsed_sec / 60))
      const what = pick.activity?.line?.trim() || pick.title?.trim() || ''
      return { source, text: `${what === '' ? '在跑' : clipLine(what)} ${minutes}分钟`, waiting: false }
    }
    if (reported !== undefined && reported.state === 'working') {
      if (reported.stale) return { source, text: TIMELINE_COPY.unread, waiting: false, external: true, tip: TIMELINE_COPY.staleTip }
      const minutes = Math.max(1, Math.round(((nowSec ?? reported.at) - reported.since) / 60))
      const what = reported.activity?.trim() ?? ''
      return { source, text: `${what === '' ? '在干活' : clipLine(what)} ${minutes}分钟`, waiting: false, external: true }
    }
    // 数里在干活、列表里一条都看不见:读台账里此刻还开着的那段(最近开的那一段)。
    if (counted !== undefined && counted.running > 0) {
      const latest = (extra.ongoing ?? []).filter(one => one.source === source).sort((a, b) => b.start - a.start)[0]
      const many = counted.running > 1
      if (latest === undefined) return { source, text: `在跑${many ? ` ${counted.running}条` : ''}(读不到在做什么)`, waiting: false }
      const minutes = Math.max(1, Math.round(((nowSec ?? latest.end) - latest.start) / 60))
      const what = latest.activity?.trim() ?? ''
      return { source, text: `${what === '' ? '在跑' : clipLine(what)} ${minutes}分钟${many ? ` · 共${counted.running}条` : ''}`, waiting: false }
    }
    if (pick !== undefined) {
      if (pick.status === 'waiting') return { source, text: pick.wait_reason === 'quota' ? '额度不足' : '出错了', waiting: false }
      if (pick.status === 'error' && pick.reason !== 'interrupted') return { source, text: '出错了', waiting: false }
      if (pick.status === 'done' || pick.status === 'error') return { source, text: TIMELINE_COPY.idle, waiting: false }
    }
    // 失联的空闲不算空闲(2026-11-30 第五回合补充:Mac 侧探测哪一态都保活,三分钟没新心跳 = App 关了 / 读不到)。
    if (reported !== undefined && !reported.stale && (reported.state === 'done' || reported.state === 'idle')) return { source, text: TIMELINE_COPY.idle, waiting: false, external: true }
    if (reported !== undefined && reported.stale) return { source, text: TIMELINE_COPY.unread, waiting: false, external: true, tip: TIMELINE_COPY.staleTip }
    if (agents !== undefined && (counted === undefined || !counted.connected)) return { source, text: TIMELINE_COPY.unread, waiting: false, tip: TIMELINE_COPY.unreadTip }
    return { source, text: TIMELINE_COPY.idle, waiting: false }
  })
  return [...cells, ...TIMELINE_WINDOW_SOURCES.map(source => ({ source, text: TIMELINE_COPY.unwired, waiting: false }))]
}

/** 派活段此刻的状态,详情里那一句。 */
export const RUN_STATUS_WORDS: Readonly<Record<RunSegment['status'], string>> = {
  dispatched: '派出了,还没开工', running: '在跑', paused: '停下了', done: '做完交回', failed: '没做成', unknown: '失联(太久没动静)',
}

/** 秒 → 「HH:MM」(本机)。 */
export function clockOf(sec: number): string {
  const at = new Date(sec * 1000)
  return `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`
}
