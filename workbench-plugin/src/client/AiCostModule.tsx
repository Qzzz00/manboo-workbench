/**
 * 「AI 工具使用成本」看板(2026-11-29 自媒体布局第三回合;模块 id `aicost`)。
 *
 * 维护者原话整理:手动记账(Codex / Claude / Kimi,记充值时间 + 金额,简单加记录即可),可视化展示;
 * 她偏好「3D 可动金字塔」(原话:会更高级),图表也可以接受。两样都给:
 *
 * - **金字塔**:纯 CSS 3D(四个三角面 + preserve-3d,不引第三方库、不上 WebGL),按住拖动绕竖轴转,
 *   聚焦时 ← / → 每下转 15°;不自己转(维护者要的是流畅、不要动态光效)。分层算法见 aiCostModel.ts:
 *   花得最多的垫底,每层面积与它那一份钱成正比。颜色用 Mono 三档灰,照做产品。
 * - **图表**:旁边那张每家一行的横条(金额、占比),读屏与看数都靠它;金字塔是同一份数的立体版。
 * - **记账**:工具 / 金额 / 日期三样,`POST /desk/cost/add`;每笔能删(`/desk/cost/remove`),记错了改得回来。
 *   数据在服务端小账本里(`/state.desk.cost`)。
 */
import { useState } from 'react'
import type { FormEvent, KeyboardEvent, PointerEvent as ReactPointerEvent, ReactNode } from 'react'
import type { DeskCostRecord, DeskCostTool } from '../protocol.ts'
import { DESK_COST_TOOLS } from '../protocol.ts'
import { AI_COST_COPY, costSlices, costTotal, formatYuan, pyramidBands } from './aiCostModel.ts'
import { localDateStr } from './dates.ts'
import { ModuleBox, type ModuleBoxProps } from './ModuleBox.tsx'
import { Button } from './ui/index.tsx'

/** 三家各一档灰(Mono 色板);面上再叠一层主文字色的薄影,转起来分得出前后。 */
export const AI_COST_TONES: Readonly<Record<DeskCostTool, string>> = {
  Codex: 'var(--wb-g3)',
  Claude: 'var(--wb-g2)',
  Kimi: 'var(--wb-g1)',
}

/** 塔的尺寸(px):底边半宽、塔高;斜面高与倾角由它俩算出。 */
const HALF = 64
const HEIGHT = 112
const SLANT = Math.sqrt(HALF * HALF + HEIGHT * HEIGHT)
const TILT = (Math.atan(HALF / HEIGHT) * 180) / Math.PI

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
  const [tool, setTool] = useState<DeskCostTool>('Codex')
  const [amount, setAmount] = useState('')
  const [at, setAt] = useState('')
  const [note, setNote] = useState<string | null>(null)
  const [angle, setAngle] = useState(-28)
  const [grab, setGrab] = useState<{ x: number, angle: number } | null>(null)

  const slices = costSlices(records)
  const total = costTotal(records)
  const bands = pyramidBands(slices)
  const gradient = bands.length === 0
    ? 'var(--wb-soft)'
    : `linear-gradient(to top, ${bands.map(band => `${AI_COST_TONES[band.tool]} ${(band.from * 100).toFixed(2)}% ${(band.to * 100).toFixed(2)}%`).join(', ')})`

  const add = (event: FormEvent): void => {
    event.preventDefault()
    const value = Number(amount)
    if (amount.trim() === '' || !Number.isFinite(value) || value <= 0) { setNote(AI_COST_COPY.badAmount); return }
    setNote(null)
    setAmount('')
    void postOk(fetchImpl, `${baseUrl}/desk/cost/add`, { tool, amount: value, at: at === '' ? today : at })
      .then((ok) => { if (!ok) setNote(AI_COST_COPY.addFailed) })
  }

  const onDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return
    event.currentTarget.setPointerCapture?.(event.pointerId)
    setGrab({ x: event.clientX, angle })
  }
  const onMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (grab === null) return
    setAngle(grab.angle + (event.clientX - grab.x) * 0.6)
  }
  const onKey = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    setAngle(value => value + (event.key === 'ArrowRight' ? 15 : -15))
  }

  const label = slices.filter(one => one.share > 0).map(one => `${one.tool} ${Math.round(one.share * 100)}%`).join('、')

  return (
    <ModuleBox {...box}>
      <section className="ben-wb__card ben-wb__card--fill ben-wb__aicost" aria-labelledby={headingId}>
        {header}
        <div className="ben-wb__aicost-body">
          <div className="ben-wb__aicost-viz">
            {total === 0
              ? <p className="ben-wb__aicost-empty" role="status">{AI_COST_COPY.empty}</p>
              : (
                  <div
                    className="ben-wb__aicost-stage"
                    role="img"
                    tabIndex={0}
                    title={AI_COST_COPY.pyramid}
                    aria-label={`${AI_COST_COPY.pyramid}:${label}`}
                    onPointerDown={onDown}
                    onPointerMove={onMove}
                    onPointerUp={() => setGrab(null)}
                    onPointerCancel={() => setGrab(null)}
                    onKeyDown={onKey}
                  >
                    <div
                      className="ben-wb__aicost-pyramid"
                      data-angle={Math.round(angle)}
                      data-bands={bands.map(band => `${band.tool}:${band.from.toFixed(3)}-${band.to.toFixed(3)}`).join(' ')}
                      style={{ width: HALF * 2, height: HEIGHT, transform: `rotateX(-14deg) rotateY(${angle}deg)` }}
                    >
                      {[0, 1, 2, 3].map(face => (
                        <div
                          key={face}
                          className="ben-wb__aicost-face"
                          data-face={face}
                          style={{
                            width: HALF * 2,
                            height: SLANT,
                            top: (HEIGHT - SLANT) / 2,
                            transform: `rotateY(${face * 90}deg) translateZ(${HALF / 2}px) rotateX(${TILT}deg)`,
                            background: `linear-gradient(color-mix(in srgb, var(--wb-ink) ${face * 5}%, transparent), color-mix(in srgb, var(--wb-ink) ${face * 5}%, transparent)), ${gradient}`,
                          }}
                        />
                      ))}
                    </div>
                  </div>
                )}
            <ul className="ben-wb__aicost-legend" aria-label={AI_COST_COPY.total}>
              {slices.map(slice => (
                <li key={slice.tool} data-tool={slice.tool}>
                  <span className="ben-wb__aicost-swatch" style={{ background: AI_COST_TONES[slice.tool] }} aria-hidden />
                  <span className="ben-wb__aicost-tool">{slice.tool}</span>
                  <span className="ben-wb__aicost-bar" aria-hidden><i style={{ width: `${(slice.share * 100).toFixed(1)}%`, background: AI_COST_TONES[slice.tool] }} /></span>
                  <span className="ben-wb__aicost-num">{formatYuan(slice.amount)}</span>
                  <span className="ben-wb__aicost-pct">{`${Math.round(slice.share * 100)}%`}</span>
                </li>
              ))}
              <li className="ben-wb__aicost-sum">
                <span className="ben-wb__aicost-tool">{AI_COST_COPY.total}</span>
                <span className="ben-wb__aicost-num">{formatYuan(total)}</span>
              </li>
            </ul>
          </div>
          <div className="ben-wb__aicost-ledger">
            <form className="ben-wb__aicost-form" onSubmit={add}>
              <select className="wb-ui-field wb-ui-select" aria-label={AI_COST_COPY.tool} value={tool} onChange={event => setTool(event.target.value as DeskCostTool)}>
                {DESK_COST_TOOLS.map(one => <option key={one} value={one}>{one}</option>)}
              </select>
              <input className="wb-ui-field" type="number" min="0" step="0.01" inputMode="decimal" aria-label={AI_COST_COPY.amount} placeholder={AI_COST_COPY.amount} value={amount} onChange={event => setAmount(event.target.value)} />
              <input className="wb-ui-field" type="date" aria-label={AI_COST_COPY.at} value={at === '' ? today : at} onChange={event => setAt(event.target.value)} />
              <Button type="submit" variant="primary" size="sm">{AI_COST_COPY.add}</Button>
            </form>
            {note !== null && <p className="ben-wb__aicost-err" role="alert">{note}</p>}
            <ul className="ben-wb__aicost-records" aria-label={AI_COST_COPY.records}>
              {records.map(record => (
                <li key={record.id}>
                  <span className="ben-wb__aicost-date">{record.at}</span>
                  <span className="ben-wb__aicost-tool">{record.tool}</span>
                  <span className="ben-wb__aicost-num">{formatYuan(record.amount)}</span>
                  <button
                    type="button"
                    className="ben-wb__aicost-del"
                    aria-label={`删掉这一笔 ${record.tool} ${record.at}`}
                    onClick={() => { void postOk(fetchImpl, `${baseUrl}/desk/cost/remove`, { id: record.id }) }}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>
    </ModuleBox>
  )
}
