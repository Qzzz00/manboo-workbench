/**
 * 「今日待办 · 目标」那一格的算法(2026-11-29 自媒体布局第三回合)。纯函数,一行 I/O 都没有。
 *
 * 维护者原话整理:待办能加一条;打勾完成 = 划线且依然可见(不删);分三档 —— 昨日待办、今日待办、
 * 延迟到明天的待办;可上下拖动排序;旁边一栏记周目标、月目标。
 *
 * **一件待办就是一件看板事项**(同 `src/todayTodos.ts` 的分寸,不另存一份):三档按事项的 `due` 切;
 * 打勾走 `/task/move`、推到明天走 `/task/update {due}`、新加一件走 `/task/create {due: 今天}`。
 * 手机事项页 / 早报 / 日结读的 `/state.today_todos` 仍由服务端那一刀给,这里一个字没动它。
 * 手排顺序存在小账本里(`/state.desk.today_order`),排不进去的(新加的)按建卡先后接在后面。
 */
import type { TaskView } from '../protocol.ts'

export const AGENDA_COPY = {
  sections: { yesterday: '昨日待办', today: '今日待办', tomorrow: '延迟到明天' },
  empty: '这一档空着',
  addLabel: '新待办',
  addPlaceholder: '加一条今天要做的…',
  addSubmit: '加上',
  defer: '推到明天',
  overdue: '逾期',
  goals: '目标',
  week: '周目标',
  month: '月目标',
  weekPlaceholder: '这周要达成什么',
  monthPlaceholder: '这个月要达成什么',
  saved: '已存',
  saveFailed: '没存上,再试一次',
} as const

export type AgendaSection = keyof typeof AGENDA_COPY.sections
export const AGENDA_SECTIONS: readonly AgendaSection[] = ['yesterday', 'today', 'tomorrow']

export interface AgendaItem {
  id: string
  title: string
  due: string
  done: boolean
  /** 过了日子还没办(比昨天还早的那几件,落在「今日待办」里)。 */
  overdue: boolean
}

function pad(n: number): string {
  return String(n).padStart(2, '0')
}

/** `YYYY-MM-DD` 往前 / 往后挪几天(本机日历)。认不出的原样回。 */
export function shiftDay(day: string, delta: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day)
  if (m === null) return day
  const at = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + delta)
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`
}

/**
 * 三档:
 * - 昨日待办 = due 是昨天的(办完的划线留着,没办的也在 —— 一眼看到昨天落下了什么);
 * - 今日待办 = due 是今天的 + 比昨天还早、还没办完的(写明逾期,不悄悄消失);
 * - 延迟到明天 = due 是明天的。
 * 选题不进(它们按计划日在流水线里);取消的不进;没有 due 的不是「哪一天的待办」,不进。
 * 每一档里按手排顺序,排不进去的按建卡先后接在后面。
 */
export function agendaSections(
  tasks: readonly TaskView[], today: string, order: readonly string[],
): Record<AgendaSection, AgendaItem[]> {
  const yesterday = shiftDay(today, -1)
  const tomorrow = shiftDay(today, 1)
  const buckets: Record<AgendaSection, (AgendaItem & { created_at: string })[]> = { yesterday: [], today: [], tomorrow: [] }
  for (const task of tasks) {
    if (task.kind === 'topic' || task.status === 'canceled' || task.due === undefined || task.due === '') continue
    const due = task.due.slice(0, 10)
    const done = task.status === 'done'
    const item = { id: task.id, title: task.title, due, done, overdue: false, created_at: task.created_at }
    if (due === yesterday) buckets.yesterday.push(item)
    else if (due === today) buckets.today.push(item)
    else if (due === tomorrow) buckets.tomorrow.push(item)
    else if (due < yesterday && !done) buckets.today.push({ ...item, overdue: true })
  }
  const rank = new Map(order.map((id, index) => [id, index]))
  const sorted = (list: (AgendaItem & { created_at: string })[]): AgendaItem[] => [...list]
    .sort((a, b) => (rank.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b.id) ?? Number.MAX_SAFE_INTEGER)
      || a.created_at.localeCompare(b.created_at))
    .map(({ created_at: _created, ...one }) => one)
  return { yesterday: sorted(buckets.yesterday), today: sorted(buckets.today), tomorrow: sorted(buckets.tomorrow) }
}

/** 把第 from 个挪到第 to 个(越界就夹到两头)。 */
export function moveInList<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list]
  if (from < 0 || from >= next.length) return next
  const [one] = next.splice(from, 1) as [T]
  next.splice(Math.max(0, Math.min(to, next.length)), 0, one)
  return next
}

/** 某一档换了顺序之后,存进小账本的那一整串:三档按显示顺序接起来。 */
export function agendaOrder(
  sections: Record<AgendaSection, readonly AgendaItem[]>, section: AgendaSection, ids: readonly string[],
): string[] {
  return AGENDA_SECTIONS.flatMap(one => (one === section ? [...ids] : sections[one].map(item => item.id)))
}
