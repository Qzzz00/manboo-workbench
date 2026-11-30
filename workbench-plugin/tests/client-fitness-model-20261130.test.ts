/**
 * 「魅力值」的建议推导(2026-11-30 第七回合)。全部从打卡记录用本地规则算,不调模型、不存第二份。
 *
 * 规则写在 src/fitnessRules.ts(服务端拿它填 /state.desk.fitness.summary 给手机),电脑小组件经 client/fitnessModel.ts
 * 转出去用 —— 只此一处。这里钉三条规则与几处边界:
 *
 * 1. 连续打卡天数:从今天(今天还没打卡就从昨天)往前数连续「有记录的日子」;跨周末、跨周照数;同一天几笔算一天;
 * 2. 本周进度:本周(本机周一起)练过几天 / 周目标次数;同一天打了几笔算一次(与七格、连续天数同一个口径);
 * 3. 部位提醒:每个部位最后一次练的日子,距今最久且超过 5 天的那一个;从没练过的部位不提醒(没有日子可数,不编);
 *    今天计划里排了部位,先说「今天该练:X」。
 * 一笔都没有:如实空着。
 */
import { describe, expect, it } from 'vitest'
import type { FitnessPlan, FitnessRecord } from '../src/protocol.ts'
import {
  FITNESS_COPY, fitnessHint, fitnessReminder, fitnessReminderText, fitnessStreak, fitnessTodayPlan, fitnessWeekDays,
  fitnessWeekDone, fitnessWeekdayOf,
} from '../src/client/fitnessModel.ts'

function rec(id: string, part: FitnessRecord['part'], at: string, minutes?: number): FitnessRecord {
  return { id, part, at, created_at: `${at}T10:00:00.000Z`, ...(minutes === undefined ? {} : { minutes }) }
}

const PLAN: FitnessPlan = { mon: '胸', tue: '背', wed: '', thu: '腿', fri: '肩', sat: '有氧', sun: '' }

describe('星期几(本机日历)', () => {
  it('2026-11-30 是周一,12-06 是周日', () => {
    expect(fitnessWeekdayOf('2026-11-30')).toBe('mon')
    expect(fitnessWeekdayOf('2026-12-03')).toBe('thu')
    expect(fitnessWeekdayOf('2026-12-06')).toBe('sun')
  })
})

describe('① 连续打卡天数', () => {
  it('★ 今天打过卡:从今天往前数', () => {
    expect(fitnessStreak([rec('3', '胸', '2026-12-03'), rec('2', '背', '2026-12-02'), rec('1', '腿', '2026-12-01')], '2026-12-03')).toBe(3)
  })
  it('★ 今天还没打卡:从昨天往前数(还没断)', () => {
    expect(fitnessStreak([rec('2', '背', '2026-12-02'), rec('1', '腿', '2026-12-01')], '2026-12-03')).toBe(2)
  })
  it('昨天也没练:断了,是 0', () => {
    expect(fitnessStreak([rec('1', '腿', '2026-12-01')], '2026-12-03')).toBe(0)
  })
  it('★ 跨周末、跨周照数(五、六、日、一)', () => {
    const records = [rec('4', '胸', '2026-11-30'), rec('3', '有氧', '2026-11-29'), rec('2', '腿', '2026-11-28'), rec('1', '背', '2026-11-27')]
    expect(fitnessStreak(records, '2026-11-30')).toBe(4)
  })
  it('同一天几笔算一天;记录顺序乱了也照数', () => {
    expect(fitnessStreak([rec('a', '胸', '2026-12-02'), rec('b', '背', '2026-12-03'), rec('c', '腿', '2026-12-03')], '2026-12-03')).toBe(2)
  })
})

describe('② 本周进度(周一起)', () => {
  const records = [rec('4', '腿', '2026-12-01'), rec('3', '背', '2026-12-01'), rec('2', '胸', '2026-11-30'), rec('1', '有氧', '2026-11-29')]
  it('★ 本周练过几天:上周日那一笔不算,同一天两笔算一次', () => {
    expect(fitnessWeekDone(records, '2026-12-03')).toBe(2)
  })
  it('★ 本周七格(周一到周日)', () => {
    expect(fitnessWeekDays(records, '2026-12-03')).toEqual([true, true, false, false, false, false, false])
  })
  it('今天是周一:上周的一格都不带过来', () => {
    expect(fitnessWeekDays([rec('1', '有氧', '2026-11-29')], '2026-11-30')).toEqual([false, false, false, false, false, false, false])
  })
})

describe('③ 部位提醒与今天该练', () => {
  it('★ 距今最久且超过 5 天的那个部位', () => {
    const records = [rec('3', '胸', '2026-12-02'), rec('2', '背', '2026-11-30'), rec('1', '腿', '2026-11-27')]
    expect(fitnessReminder(records, '2026-12-03')).toEqual({ part: '腿', days: 6 })
    expect(fitnessReminderText({ part: '腿', days: 6 })).toBe('腿已经 6 天没练了，建议今天安排')
  })
  it('刚好 5 天不提醒(要超过 5 天)', () => {
    expect(fitnessReminder([rec('1', '腿', '2026-11-28')], '2026-12-03')).toBeUndefined()
  })
  it('一样久:按部位词表的顺序挑前面那个', () => {
    expect(fitnessReminder([rec('2', '腿', '2026-11-26'), rec('1', '背', '2026-11-26')], '2026-12-03')).toEqual({ part: '背', days: 7 })
  })
  it('从没练过的部位不提醒(没有日子可数)', () => {
    expect(fitnessReminder([rec('1', '胸', '2026-12-03')], '2026-12-03')).toBeUndefined()
  })
  it('★ 今天该练:按本机星期几读周计划;那天是休息就没有', () => {
    expect(fitnessTodayPlan(PLAN, '2026-12-03')).toBe('腿')
    expect(fitnessTodayPlan(PLAN, '2026-12-02')).toBeUndefined()
  })
  it('★ 提示那一行:今天计划里排了部位先说「今天该练」,没排才说部位提醒', () => {
    const records = [rec('1', '腿', '2026-11-26')]
    expect(fitnessHint({ records, plan: PLAN }, '2026-12-03')).toBe('今天该练：腿')
    expect(fitnessHint({ records, plan: PLAN }, '2026-12-02')).toBe('腿已经 6 天没练了，建议今天安排')
  })
})

describe('一笔都没有', () => {
  it('★ 连续 0 天、本周 0 次、没有提醒;提示那一行如实说还没有训练记录', () => {
    expect(fitnessStreak([], '2026-12-03')).toBe(0)
    expect(fitnessWeekDone([], '2026-12-03')).toBe(0)
    expect(fitnessReminder([], '2026-12-03')).toBeUndefined()
    expect(fitnessHint({ records: [], plan: { ...PLAN, thu: '' } }, '2026-12-03')).toBe(FITNESS_COPY.empty)
    expect(FITNESS_COPY.empty).toBe('还没有训练记录')
  })
})
