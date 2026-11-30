/**
 * 「账户余额」看板的文案与写法(2026-11-30 第六回合改造;原「AI 工具使用成本」,2026-11-29 第三回合)。纯函数,一行 I/O 都没有。
 *
 * 维护者拍板:一个总钱袋,余额 = 累计充值 − 累计支出;看板 = 余额大数字 + 流水,**不要 3D 金字塔了**
 * (第三回合那套 costSlices / pyramidBands 一起删掉)。
 * 余额 / 本月充值 / 本月支出三个纯函数写在 src/deskBalance.ts —— 服务端拿它们填 `/state.desk.summary` 给手机,
 * 手机原样显示;余额只在那一处算。这里原样转出去,看板只认这个文件。
 */
export { deskBalance, deskMonthSpend, deskMonthTopup } from '../deskBalance.ts'

export const AI_COST_COPY = {
  balance: '余额',
  monthTopup: '本月充值',
  monthSpend: '本月支出',
  kind: '类型',
  /** 选项与读屏用的全称。 */
  kinds: { spend: '支出', topup: '充值' },
  /** 流水里那颗小徽标。 */
  badge: { spend: '支', topup: '充' },
  tool: '工具',
  amount: '金额(元)',
  at: '日期',
  add: '记一笔',
  badAmount: '金额要填大于 0 的数',
  addFailed: '没记上,再试一次',
  empty: '还没有记账',
  records: '流水',
} as const

/** ¥ + 千分位、最多两位小数;负数(花超了)把负号写在 ¥ 前面。 */
export function formatYuan(n: number): string {
  const text = `¥${Math.abs(n).toLocaleString('zh-CN', { maximumFractionDigits: 2 })}`
  return n < 0 ? `-${text}` : text
}
