/**
 * 「内容流水线」那一格的算法(2026-11-28,自媒体布局重建)。纯函数,一行 I/O 都没有。
 *
 * ## 为什么是四态四列
 *
 * 《运营-总纲》第四条:一条内容有四种工作状态 —— 构思 / 制作 / 发布 / 复盘,各自要放在手边的东西不同。
 * 指挥台(TopicDeck)按的就是这四态;流水线把每条选题按它此刻那一态摆进对应一列,点卡就进指挥台。
 * **盘上仍只存六段**(`TaskView.stage`),四态由 `TOPIC_PHASE_OF_STAGE` 现算 —— 存一份副本就等于
 * 同一件事有两个地方可以说(同 protocol.ts `TOPIC_STAGE_FLOW` 的分寸)。
 *
 * ## 「今天」那一行只算看板里有的
 *
 * 计划今天发的、过了计划日还没发的。日期的读法与发布月历同一份(`publishDayOf`:计划日,没有就退回 due)。
 * **不读采集数据**(那是第二期,等 `feat/phone-ops-data` 合入后复用它的读库口径);不知道今天是哪天就不算。
 */
import type { TaskView, TopicPhase, TopicStage } from '../protocol.ts'
import { TOPIC_PHASES, topicPhaseOf } from '../protocol.ts'
import { publishDayOf } from './PublishModule.tsx'
import { isOpen, isTopic, stageOf } from './TodoModule.tsx'

/** 界面上那几句话。用例按常量断言,不逐字抄中文。 */
export const PIPELINE_COPY = {
  newTopic: '＋ 新选题',
  newTopicTitle: '新选题标题',
  newTopicAccount: '新选题账号',
  newTopicType: '新选题形式',
  newTopicPlanned: '新选题计划发布日',
  newTopicSubmit: '建好这条选题',
  newTopicCancel: '先不建',
  newTopicPlaceholder: '你下一条想做什么内容?',
  /** 卡上那枚账号标:没归账号、或归的那个号已经不在了(账号文件夹删了)。 */
  accountNone: '未选账号',
  /** 弹层顶上那一栏(可见的字 + 读屏名)。 */
  accountLabel: '账号',
  accountPick: '这条选题记在哪个账号',
  accountFailed: '账号没改成,再选一次试试',
  /** 一个账号都还没有时,新选题表单里账号那一栏照实说。 */
  noAccounts: '还没有账号',
  empty: '还没有选题,点「＋ 新选题」开始。',
  columnEmpty: '这一段空着',
  todayNone: '今天没有要发的',
  todayLabel: '今天',
  openDeck: '打开指挥台',
} as const

/** 中间大区上面那一排切换的读屏名(Workbench 横屏 stage 那一支用)。 */
export const STAGE_SWITCH_LABEL = '中间大区放什么'

export interface PipelineColumn {
  phase: TopicPhase
  tasks: TaskView[]
}

/** 在办的选题(做完 / 取消的、不是选题的都不算)。 */
function openTopics(tasks: readonly TaskView[]): TaskView[] {
  return tasks.filter(task => isOpen(task) && isTopic(task))
}

/** 还没发的那一条哪天发(只取日期;计划日,没有就退回 due —— 同发布月历「未发布」那一支)。已经发了的回 undefined。 */
function pendingDayOf(task: TaskView): string | undefined {
  return publishDayOf(task, '未发布')
}

/** 计划日本身(只取日期;计划日,没有就退回 due),发没发都照实给 —— 卡上与列内排序用。 */
function planDayOf(task: TaskView): string | undefined {
  const raw = task.planned_at !== undefined && task.planned_at !== '' ? task.planned_at : task.due
  return raw === undefined || raw === '' ? undefined : raw.slice(0, 10)
}

/** 没排期的垫底:比任何 YYYY-MM-DD 都大的一串。 */
const NO_DAY = '9999-99-99'

/**
 * 四列。顺序就是 TOPIC_PHASES;同一列里按计划日排(早的在上),没排期的垫底,同一天保持原顺序。
 * 一列空着也照样给出来 —— 四态是流程本身,不因为某一态眼下没有东西就从界面上消失。
 */
export function pipelineColumns(tasks: readonly TaskView[]): PipelineColumn[] {
  const columns = new Map<TopicPhase, TaskView[]>(TOPIC_PHASES.map(phase => [phase, []]))
  for (const task of openTopics(tasks)) columns.get(topicPhaseOf(stageOf(task)))?.push(task)
  const rank = (task: TaskView): string => planDayOf(task) ?? NO_DAY
  return TOPIC_PHASES.map(phase => ({
    phase,
    // Array.prototype.sort 是稳定排序:同一天的保持原顺序。
    tasks: [...(columns.get(phase) ?? [])].sort((left, right) => (rank(left) < rank(right) ? -1 : rank(left) > rank(right) ? 1 : 0)),
  }))
}

export interface PipelineToday {
  publishToday: TaskView[]
  overdue: TaskView[]
}

/** 今天要发的、逾期的(只看还没发的在办选题)。`today` 读不出来就两样都空 —— 不猜今天是哪天。 */
export function pipelineToday(tasks: readonly TaskView[], today: string | undefined): PipelineToday {
  if (today === undefined || today === '') return { publishToday: [], overdue: [] }
  const publishToday: TaskView[] = []
  const overdue: TaskView[] = []
  for (const task of openTopics(tasks)) {
    const day = pendingDayOf(task)
    if (day === undefined) continue
    if (day === today) publishToday.push(task)
    else if (day < today) overdue.push(task)
  }
  return { publishToday, overdue }
}

/** 顶上那一行字。两样都是 0 时照实说一句,不画两个 0。 */
export function pipelineTodayLine(today: PipelineToday): string {
  if (today.publishToday.length === 0 && today.overdue.length === 0) return PIPELINE_COPY.todayNone
  return `今天要发 ${today.publishToday.length} · 逾期 ${today.overdue.length}`
}

export interface PipelineCardFacts {
  stage: TopicStage
  account?: string
  plannedDay?: string
  publishedDay?: string
}

/** 一张卡上写什么。认不出的账号、没排期、没发布 —— 那几样整个缺席,不编。 */
export function pipelineCardFacts(task: TaskView, projects: readonly { id: string, name: string }[]): PipelineCardFacts {
  const account = task.project_id === undefined ? undefined : projects.find(project => project.id === task.project_id)?.name
  const plannedDay = planDayOf(task)
  const publishedDay = publishDayOf(task, '已发布')
  return {
    stage: stageOf(task),
    ...(account === undefined ? {} : { account }),
    ...(plannedDay === undefined ? {} : { plannedDay }),
    ...(publishedDay === undefined ? {} : { publishedDay }),
  }
}
