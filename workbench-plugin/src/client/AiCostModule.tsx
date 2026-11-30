/**
 * 「账户余额」看板(2026-11-30 第六回合改造;模块 id `aicost`、布局格不动。原「AI 工具使用成本」,2026-11-29 第三回合)。
 *
 * 维护者 13:46:「直接看到我当下的余额是多少、在 AI 上投入了多少,相当于成本管理;手机端和电脑端互通,
 * 手机上记一笔,电脑上直接显示」。拍板三条:一个总钱袋(余额 = 累计充值 − 累计支出);充值、支出都手动记;
 * 看板 = 余额大数字 + 流水 —— 不要 3D 金字塔了,配色照旧黑白红 Mono。自上而下:
 *
 * a. **余额大数字**,这一格的视觉中心(花超了是负数,用那一个语义红写);
 * b. 本月充值、本月支出两个小数(按每笔 `at` 的本月,电脑本机月份);
 * c. 记账表单:类型(默认支出 —— 日常更多是记花销)、工具(四项)、金额、日期,`POST /desk/cost/add`;
 * d. 流水:日期、类型徽标(充 / 支)、工具、金额(充值 +、支出 −),每笔能删(`/desk/cost/remove`)。
 *    支出那颗徽标用语义红描,其余黑白。
 *
 * 数据在服务端小账本里(`/state.desk.cost`)。手机「事务官」App 记的落在同一份,`/state` 广播下一拍这里就变。
 */
import { useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import type { DeskCostKind, DeskCostRecord, DeskCostTool } from '../protocol.ts'
import { DESK_COST_TOOLS } from '../protocol.ts'
import { AI_COST_COPY, deskBalance, deskMonthSpend, deskMonthTopup, formatYuan } from './aiCostModel.ts'
import { localDateStr } from './dates.ts'
import { ModuleBox, type ModuleBoxProps } from './ModuleBox.tsx'
import { Button } from './ui/index.tsx'

/** 下拉里的顺序:默认那一项(支出)在前。 */
const KIND_ORDER: readonly DeskCostKind[] = ['spend', 'topup']

async function postOk(fetchImpl: typeof fetch, url: string, body: unknown): Promise<boolean> {
  try {
    const res = await fetchImpl(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    return res.ok
  }
  catch {
    return false
  }
}

export function AiCostModule({ box, header, headingId, baseUrl, fetchImpl, records, now }: {
  box: ModuleBoxProps
  header: ReactNode
  headingId: string
  baseUrl: string
  fetchImpl: typeof fetch
  /** `/state.desk.cost`(新的在前)。老服务端没有小账本时是空的。 */
  records: readonly DeskCostRecord[]
  now?: string | undefined
}) {
  const nowMs = now === undefined ? Number.NaN : Date.parse(now)
  const today = localDateStr(Number.isFinite(nowMs) ? nowMs : Date.now())
  const month = today.slice(0, 7)
  const [kind, setKind] = useState<DeskCostKind>('spend')
  const [tool, setTool] = useState<DeskCostTool>('Codex')
  const [amount, setAmount] = useState('')
  const [at, setAt] = useState('')
  const [note, setNote] = useState<string | null>(null)

  const balance = deskBalance(records)

  const add = (event: FormEvent): void => {
    event.preventDefault()
    const value = Number(amount)
    if (amount.trim() === '' || !Number.isFinite(value) || value <= 0) { setNote(AI_COST_COPY.badAmount); return }
    setNote(null)
    setAmount('')
    void postOk(fetchImpl, `${baseUrl}/desk/cost/add`, { kind, tool, amount: value, at: at === '' ? today : at })
      .then((ok) => { if (!ok) setNote(AI_COST_COPY.addFailed) })
  }

  return (
    <ModuleBox {...box}>
      <section className="ben-wb__card ben-wb__card--fill ben-wb__aicost" aria-labelledby={headingId}>
        {header}
        <div className="ben-wb__aicost-head">
          <div className="ben-wb__aicost-balance" role="group" aria-label={AI_COST_COPY.balance}>
            <span className="ben-wb__aicost-k">{AI_COST_COPY.balance}</span>
            <strong className="ben-wb__aicost-big" data-negative={balance < 0}>{formatYuan(balance)}</strong>
          </div>
          <div className="ben-wb__aicost-months">
            <div className="ben-wb__aicost-month" role="group" aria-label={AI_COST_COPY.monthTopup}>
              <span className="ben-wb__aicost-k">{AI_COST_COPY.monthTopup}</span>
              <span className="ben-wb__aicost-mnum">{formatYuan(deskMonthTopup(records, month))}</span>
            </div>
            <div className="ben-wb__aicost-month" role="group" aria-label={AI_COST_COPY.monthSpend}>
              <span className="ben-wb__aicost-k">{AI_COST_COPY.monthSpend}</span>
              <span className="ben-wb__aicost-mnum">{formatYuan(deskMonthSpend(records, month))}</span>
            </div>
          </div>
        </div>
        <form className="ben-wb__aicost-form" onSubmit={add}>
          <select className="wb-ui-field wb-ui-select" aria-label={AI_COST_COPY.kind} value={kind} onChange={event => setKind(event.target.value as DeskCostKind)}>
            {KIND_ORDER.map(one => <option key={one} value={one}>{AI_COST_COPY.kinds[one]}</option>)}
          </select>
          <select className="wb-ui-field wb-ui-select" aria-label={AI_COST_COPY.tool} value={tool} onChange={event => setTool(event.target.value as DeskCostTool)}>
            {DESK_COST_TOOLS.map(one => <option key={one} value={one}>{one}</option>)}
          </select>
          <input className="wb-ui-field" type="number" min="0" step="0.01" inputMode="decimal" aria-label={AI_COST_COPY.amount} placeholder={AI_COST_COPY.amount} value={amount} onChange={event => setAmount(event.target.value)} />
          <input className="wb-ui-field" type="date" aria-label={AI_COST_COPY.at} value={at === '' ? today : at} onChange={event => setAt(event.target.value)} />
          <Button type="submit" variant="primary" size="sm">{AI_COST_COPY.add}</Button>
        </form>
        {note !== null && <p className="ben-wb__aicost-err" role="alert">{note}</p>}
        {records.length === 0
          ? <p className="ben-wb__aicost-empty" role="status">{AI_COST_COPY.empty}</p>
          : (
              <ul className="ben-wb__aicost-records" aria-label={AI_COST_COPY.records}>
                {records.map(record => (
                  <li key={record.id} data-kind={record.kind}>
                    <span className="ben-wb__aicost-date">{record.at}</span>
                    <span className="ben-wb__aicost-badge" data-kind={record.kind}>{AI_COST_COPY.badge[record.kind]}</span>
                    <span className="ben-wb__aicost-tool">{record.tool}</span>
                    <span className="ben-wb__aicost-num">{`${record.kind === 'spend' ? '-' : '+'}${formatYuan(record.amount)}`}</span>
                    <button
                      type="button"
                      className="ben-wb__aicost-del"
                      aria-label={`删掉这一笔 ${AI_COST_COPY.kinds[record.kind]} ${record.tool} ${record.at}`}
                      onClick={() => { void postOk(fetchImpl, `${baseUrl}/desk/cost/remove`, { id: record.id }) }}
                    >
                      ×
                    </button>
                  </li>
                ))}
              </ul>
            )}
      </section>
    </ModuleBox>
  )
}
