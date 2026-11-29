/**
 * 「AI 工具使用成本」看板的算法(2026-11-29 自媒体布局第三回合)。纯函数,一行 I/O 都没有。
 *
 * 维护者原话整理:手动记账(Codex / Claude / Kimi,记充值时间 + 金额,简单加记录即可),可视化展示;
 * 她偏好「3D 可动金字塔」(原话:会更高级)。金字塔怎么分层在这里算:**花得最多的那家垫在最底下**,
 * 每一层的**面积**与它那一份钱成正比(三角面上「从塔尖往下」的面积跟深度的平方走,所以分界线落在
 * 累计份额的平方根处)—— 不按高度平分,免得底下那层看上去比它真花的多出一大截。
 * 金额按她记的原样相加,单位元(美元充值请按当时折成人民币记;要分币种另立一项)。
 */
import type { DeskCostRecord, DeskCostTool } from '../protocol.ts'
import { DESK_COST_TOOLS } from '../protocol.ts'

export const AI_COST_COPY = {
  tool: '工具',
  amount: '金额(元)',
  at: '充值日期',
  add: '记一笔',
  badAmount: '金额要填大于 0 的数',
  addFailed: '没记上,再试一次',
  empty: '还没有记录,记下第一笔充值吧。',
  total: '合计',
  pyramid: '各家花费金字塔(按住拖动可转,← → 也能转)',
  records: '充值记录',
} as const

export interface CostSlice {
  tool: DeskCostTool
  amount: number
  /** 占合计的比例(0–1);合计是 0 时都是 0。 */
  share: number
}

/** 两位小数收整(浮点加法的尾巴不上屏)。 */
function cents(n: number): number {
  return Math.round(n * 100) / 100
}

export function costTotal(records: readonly DeskCostRecord[]): number {
  return cents(records.reduce((sum, one) => sum + one.amount, 0))
}

/** 每家一份(三家都在,没花的是 0),按花的多少从大到小;一样多按 Codex / Claude / Kimi 的顺序。 */
export function costSlices(records: readonly DeskCostRecord[]): CostSlice[] {
  const total = costTotal(records)
  return DESK_COST_TOOLS
    .map((tool) => {
      const amount = cents(records.filter(one => one.tool === tool).reduce((sum, one) => sum + one.amount, 0))
      return { tool, amount, share: total > 0 ? amount / total : 0 }
    })
    .sort((a, b) => b.amount - a.amount)
}

export interface PyramidBand {
  tool: DeskCostTool
  /** 从塔底往上量,这一层占整座塔高的起止(0–1)。 */
  from: number
  to: number
}

/**
 * 分层:花得最多的在最底下。没花钱的那家不占层。
 * 从塔尖往下数,累计面积份额 A 处的深度是 √A —— 换成从塔底往上量就是 1 − √A。
 */
export function pyramidBands(slices: readonly CostSlice[]): PyramidBand[] {
  const fromTop = [...slices].filter(one => one.share > 0).reverse()
  let cumulative = 0
  const bands: PyramidBand[] = []
  for (const slice of fromTop) {
    const topDepth = Math.sqrt(cumulative)
    cumulative = Math.min(1, cumulative + slice.share)
    const bottomDepth = Math.sqrt(cumulative)
    bands.push({ tool: slice.tool, from: 1 - bottomDepth, to: 1 - topDepth })
  }
  return bands.reverse()
}

export function formatYuan(n: number): string {
  return `¥${n.toLocaleString('zh-CN', { maximumFractionDigits: 2 })}`
}
