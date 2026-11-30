/**
 * 「魅力值」小组件的文案与提示那一行(2026-11-30 第七回合)。纯函数,一行 I/O 都没有。
 *
 * 三条建议规则写在 src/fitnessRules.ts —— 服务端拿它们填 `/state.desk.fitness.summary` 给手机,
 * 规则只在那一处;这里原样转出去,小组件只认这个文件(同 aiCostModel.ts 转 src/deskBalance.ts 的做法)。
 */
import type { FitnessPart, FitnessPlan, FitnessRecord } from '../protocol.ts'
import { fitnessReminder, fitnessTodayPlan } from '../fitnessRules.ts'

export {
  FITNESS_REMIND_AFTER_DAYS, fitnessReminder, fitnessStreak, fitnessTodayPlan, fitnessWeekDays, fitnessWeekDone, fitnessWeekStart,
  fitnessWeekdayOf,
} from '../fitnessRules.ts'

export const FITNESS_COPY = {
  streak: '连续打卡',
  days: '天',
  empty: '还没有训练记录',
  todayPrefix: '今天该练：',
  week: '本周',
  /** 周一到周日七格上的字。 */
  weekdays: ['一', '二', '三', '四', '五', '六', '日'],
  /** 周计划那七个下拉的名字。 */
  planDays: ['周一', '周二', '周三', '周四', '周五', '周六', '周日'],
  progress: '本周进度',
  plan: '周计划',
  rest: '休息',
  part: '部位',
  minutes: '时长(分钟)',
  note: '备注',
  at: '日期',
  add: '打卡',
  badMinutes: '时长要填正整数(分钟)',
  addFailed: '没打上卡,再试一次',
  goals: '目标',
  weekCount: '周目标次数',
  weekText: '周目标',
  monthText: '月目标',
  badCount: '周目标次数要填正整数(空着 = 不定)',
  saveFailed: '没存上,再试一次',
  records: '训练流水',
  minutesUnit: '分钟',
} as const

/** 「腿已经 6 天没练了,建议今天安排」。 */
export function fitnessReminderText(reminder: { part: FitnessPart, days: number }): string {
  return `${reminder.part}已经 ${reminder.days} 天没练了，建议今天安排`
}

/**
 * 大数字下面那一行:今天周计划里排了部位 → 「今天该练：X」;没排 → 部位提醒;都没有、又一笔记录都没有 →
 * 如实说「还没有训练记录」;都没有但有记录 → 不说(undefined)。
 */
export function fitnessHint(input: { records: readonly FitnessRecord[], plan: FitnessPlan }, today: string): string | undefined {
  const todayPlan = fitnessTodayPlan(input.plan, today)
  if (todayPlan !== undefined) return `今天该练：${todayPlan}`
  const reminder = fitnessReminder(input.records, today)
  if (reminder !== undefined) return fitnessReminderText(reminder)
  return input.records.length === 0 ? FITNESS_COPY.empty : undefined
}
