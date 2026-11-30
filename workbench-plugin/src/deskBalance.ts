/**
 * 「账户余额」的算法(2026-11-30 第六回合)。纯函数,一行 I/O 都没有。
 *
 * 维护者拍板:**一个总钱袋** —— 所有 AI 开销进出同一个池子,余额 = 累计充值 − 累计支出;充值、支出都手动记,
 * 不靠自动摊算。余额**只在这一处算**:电脑看板(client/aiCostModel.ts 转出去的就是这几个)现算,
 * 服务端拿它填 `/state.desk.summary` 给手机 —— 手机原样显示,不自己再加一遍。
 *
 * 金额按她记的原样相加,单位元;两位小数收整(浮点加法的尾巴不上屏)。「本月」由调用方给(`YYYY-MM`,电脑本机月份),
 * 按每一笔的 `at` 前七位比。不认识的 `kind` 不会走到这里(服务端读的时候就筛掉了)。
 */
import type { DeskCostRecord, DeskSummary } from './protocol.ts'

function cents(n: number): number {
  return Math.round(n * 100) / 100
}

function sumOf(records: readonly DeskCostRecord[], kind: DeskCostRecord['kind'], month?: string): number {
  return cents(records
    .filter(one => one.kind === kind && (month === undefined || one.at.slice(0, 7) === month))
    .reduce((sum, one) => sum + one.amount, 0))
}

/** 余额 = 累计充值 − 累计支出(不分月份;花超了是负数,照实给)。 */
export function deskBalance(records: readonly DeskCostRecord[]): number {
  return cents(sumOf(records, 'topup') - sumOf(records, 'spend'))
}

/** 这个月(`YYYY-MM`)记的充值。 */
export function deskMonthTopup(records: readonly DeskCostRecord[], month: string): number {
  return sumOf(records, 'topup', month)
}

/** 这个月(`YYYY-MM`)记的支出。 */
export function deskMonthSpend(records: readonly DeskCostRecord[], month: string): number {
  return sumOf(records, 'spend', month)
}

/** 三个数一起(服务端填 `/state.desk.summary` 用)。 */
export function deskSummaryOf(records: readonly DeskCostRecord[], month: string): DeskSummary {
  return { balance: deskBalance(records), month, month_topup: deskMonthTopup(records, month), month_spend: deskMonthSpend(records, month) }
}
