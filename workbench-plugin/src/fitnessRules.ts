/**
 * 「魅力值」的建议推导(2026-11-30 第七回合)。纯函数,一行 I/O 都没有。
 *
 * 维护者拍板:**纯本地规则** —— 连续天数、本周进度、部位提醒全部从打卡记录算,不调模型、不花额度、秒出;不存第二份。
 * 规则**只在这一处**:电脑小组件(client/fitnessModel.ts 转出去的就是这几个)现算;服务端拿它填
 * `/state.desk.fitness.summary` 给手机,手机原样显示。
 *
 * 日期一律是电脑本机日历的 `YYYY-MM-DD`(按本机中午换算,夏令时不会把一天算没);「今天」由调用方给。
 *
 * 1. 连续打卡天数:从今天(今天还没打卡就从昨天)往前数连续「有记录的日子」;同一天几笔算一天。
 * 2. 本周进度:本周(周一起)练过几天 —— 同一天几笔算一次,与七格、连续天数同一个口径。
 * 3. 部位提醒:每个部位最后一次练的日子;距今最久且**超过** 5 天的那个(一样久按部位词表的顺序)。
 *    从没练过的部位不提醒 —— 没有日子可数,不编。今天周计划里排了部位时,先说「今天该练」。
 */
import type { FitnessPart, FitnessPlan, FitnessRecord, FitnessSummary, FitnessWeekday } from './protocol.ts'
import { FITNESS_PARTS, FITNESS_WEEKDAYS } from './protocol.ts'

/** 超过几天没练才提醒。 */
export const FITNESS_REMIND_AFTER_DAYS = 5

function dateOf(day: string): Date {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number]
  return new Date(y, m - 1, d, 12)
}

function dayOf(at: Date): string {
  return `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`
}

/** 往后(正数)/ 往前(负数)挪几天。 */
export function fitnessShiftDay(day: string, delta: number): string {
  const at = dateOf(day)
  at.setDate(at.getDate() + delta)
  return dayOf(at)
}

/** 两个日子差几天(`later − earlier`)。 */
function daysBetween(earlier: string, later: string): number {
  return Math.round((dateOf(later).getTime() - dateOf(earlier).getTime()) / 86_400_000)
}

/** 星期几(本机日历;周一起)。 */
export function fitnessWeekdayOf(day: string): FitnessWeekday {
  return FITNESS_WEEKDAYS[(dateOf(day).getDay() + 6) % 7] as FitnessWeekday
}

/** 这一周的周一。 */
export function fitnessWeekStart(today: string): string {
  return fitnessShiftDay(today, -FITNESS_WEEKDAYS.indexOf(fitnessWeekdayOf(today)))
}

function trainedDays(records: readonly FitnessRecord[]): Set<string> {
  return new Set(records.map(one => one.at))
}

/** ① 连续打卡天数。 */
export function fitnessStreak(records: readonly FitnessRecord[], today: string): number {
  const days = trainedDays(records)
  let day = days.has(today) ? today : fitnessShiftDay(today, -1)
  let streak = 0
  while (days.has(day)) {
    streak += 1
    day = fitnessShiftDay(day, -1)
  }
  return streak
}

/** 本周七天(周一到周日)各有没有打卡。 */
export function fitnessWeekDays(records: readonly FitnessRecord[], today: string): boolean[] {
  const days = trainedDays(records)
  const monday = fitnessWeekStart(today)
  return FITNESS_WEEKDAYS.map((_, index) => days.has(fitnessShiftDay(monday, index)))
}

/** ② 本周练过几天。 */
export function fitnessWeekDone(records: readonly FitnessRecord[], today: string): number {
  return fitnessWeekDays(records, today).filter(Boolean).length
}

/** 今天周计划里排的部位;那天是休息 = undefined。 */
export function fitnessTodayPlan(plan: FitnessPlan, today: string): FitnessPart | undefined {
  const part = plan[fitnessWeekdayOf(today)]
  return part === '' ? undefined : part
}

/** ③ 部位提醒:距今最久且超过 5 天没练的那个部位。 */
export function fitnessReminder(records: readonly FitnessRecord[], today: string): { part: FitnessPart, days: number } | undefined {
  let pick: { part: FitnessPart, days: number } | undefined
  for (const part of FITNESS_PARTS) {
    const last = records.reduce<string | undefined>((latest, one) => (one.part === part && one.at <= today && (latest === undefined || one.at > latest) ? one.at : latest), undefined)
    if (last === undefined) continue
    const days = daysBetween(last, today)
    if (days > FITNESS_REMIND_AFTER_DAYS && (pick === undefined || days > pick.days)) pick = { part, days }
  }
  return pick
}

/** 三条一起(服务端填 `/state.desk.fitness.summary` 用)。 */
export function fitnessSummaryOf(input: { records: readonly FitnessRecord[], plan: FitnessPlan }, today: string): FitnessSummary {
  const todayPlan = fitnessTodayPlan(input.plan, today)
  const reminder = fitnessReminder(input.records, today)
  return {
    today,
    today_weekday: fitnessWeekdayOf(today),
    streak: fitnessStreak(input.records, today),
    week_done: fitnessWeekDone(input.records, today),
    week_days: fitnessWeekDays(input.records, today),
    ...(todayPlan === undefined ? {} : { today_plan: todayPlan }),
    ...(reminder === undefined ? {} : { reminder }),
  }
}
