/**
 * 「今日待办 · 目标」那一格(2026-11-29 自媒体布局第三回合;模块 id 仍是 `today`,标题由模板改)。
 *
 * 维护者原话整理:待办能加一条;打勾 = 划线且依然可见,不删;三档 —— 昨日待办 / 今日待办 / 延迟到明天;
 * 可上下拖动排序,操作要顺滑不卡;旁边一栏「目标」记周目标、月目标。
 *
 * - 一件待办就是一件看板事项(算法与分寸见 agendaModel.ts):加一件 `/task/create {due: 今天, status: todo}`、
 *   打勾照七态表一格一格 `/task/move` 到完成(取消勾选一格一格回待办)、推到明天 `/task/update {due}`。
 *   手机事项页 / 早报 / 日结读的 `/state.today_todos` 由服务端那一刀给,这一格不碰它。
 * - **顺滑**:打勾、拖动、改目标都先在界面上变过去,等下一拍 `/state` 跟上再收回本地那一份;
 *   没存上就退回并说一句。拖动用指针事件,只在越过别人中线时重排一次(不是每个像素都重画);
 *   拖柄聚焦时 ↑ / ↓ 也能挪(键盘与读屏可用)。手排顺序存在小账本(`/desk/order`)。
 * - 视觉照做产品:按钮 / 输入框用本体 `wb-ui-*`,其余只读 Mono 令牌(deskStyle.ts)。
 */
import { useEffect, useRef, useState } from 'react'
import type { FormEvent, KeyboardEvent, PointerEvent as ReactPointerEvent, ReactNode } from 'react'
import type { DeskView, TaskStatus, TaskView } from '../protocol.ts'
import { statusPathTo } from '../protocol.ts'
import { AGENDA_COPY, AGENDA_SECTIONS, agendaOrder, agendaSections, moveInList, shiftDay } from './agendaModel.ts'
import type { AgendaItem, AgendaSection } from './agendaModel.ts'
import { localDateStr } from './dates.ts'
import { ModuleBox, type ModuleBoxProps } from './ModuleBox.tsx'
import { Button } from './ui/index.tsx'

async function postOk(fetchImpl: typeof fetch, url: string, body: unknown): Promise<boolean> {
  try {
    const res = await fetchImpl(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    return res.ok
  }
  catch {
    return false
  }
}

function todayOf(now: string | undefined): string {
  const ms = now === undefined ? Number.NaN : Date.parse(now)
  return localDateStr(Number.isFinite(ms) ? ms : Date.now())
}

/** 「11/23–11/29」(周一起算)与「11 月」。 */
function periodLabels(today: string): { week: string, month: string } {
  const [y, m, d] = today.split('-').map(Number) as [number, number, number]
  const monday = shiftDay(today, -((new Date(y, m - 1, d).getDay() + 6) % 7))
  const short = (day: string): string => `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}`
  return { week: `${short(monday)}–${short(shiftDay(monday, 6))}`, month: `${m} 月` }
}

type GoalKind = 'week' | 'month'

export function AgendaModule({ box, header, headingId, baseUrl, fetchImpl, tasks, desk, now }: {
  box: ModuleBoxProps
  header: ReactNode
  headingId: string
  baseUrl: string
  fetchImpl: typeof fetch
  tasks: readonly TaskView[]
  /** 小账本(`/state.desk`):目标与手排顺序。老服务端没有这一格时缺席 —— 照样能加、能勾、能推。 */
  desk?: DeskView | undefined
  now?: string | undefined
}) {
  const today = todayOf(now)
  const [adding, setAdding] = useState('')
  /** 刚拖完、小账本还没跟上的那一串顺序。 */
  const [localOrder, setLocalOrder] = useState<readonly string[] | null>(null)
  /** 刚勾 / 取消、看板还没跟上的那几件(id → 是否完成)。 */
  const [doneOverride, setDoneOverride] = useState<Readonly<Record<string, boolean>>>({})
  const [drag, setDrag] = useState<{ section: AgendaSection, id: string, ids: readonly string[], start: string } | null>(null)
  const [drafts, setDrafts] = useState<Partial<Record<GoalKind, string>>>({})
  const [goalNote, setGoalNote] = useState<Partial<Record<GoalKind, 'saved' | 'failed'>>>({})
  const [failed, setFailed] = useState<string | null>(null)
  const rows = useRef(new Map<string, HTMLLIElement>())

  const savedOrder = desk?.today_order
  useEffect(() => {
    setLocalOrder(prev => (prev !== null && savedOrder !== undefined && prev.join('|') === savedOrder.join('|') ? null : prev))
  }, [savedOrder])
  useEffect(() => {
    setDoneOverride((prev) => {
      const entries = Object.entries(prev)
      const kept = entries.filter(([id, done]) => (tasks.find(task => task.id === id)?.status === 'done') !== done)
      return kept.length === entries.length ? prev : Object.fromEntries(kept)
    })
  }, [tasks])
  const savedGoals = desk?.goals
  useEffect(() => {
    setDrafts((prev) => {
      let changed = false
      const next = { ...prev }
      for (const kind of ['week', 'month'] as const) {
        if (next[kind] !== undefined && savedGoals !== undefined && next[kind] === savedGoals[kind]) { delete next[kind]; changed = true }
      }
      return changed ? next : prev
    })
  }, [savedGoals])

  const base = agendaSections(tasks, today, localOrder ?? savedOrder ?? [])
  const sections: Record<AgendaSection, AgendaItem[]> = drag === null
    ? base
    : { ...base, [drag.section]: drag.ids.map(id => base[drag.section].find(item => item.id === id)).filter((one): one is AgendaItem => one !== undefined) }
  const doneOf = (item: AgendaItem): boolean => doneOverride[item.id] ?? item.done
  const labels = periodLabels(today)

  const add = (event: FormEvent): void => {
    event.preventDefault()
    const title = adding.trim()
    if (title === '') return
    setAdding('')
    void postOk(fetchImpl, `${baseUrl}/task/create`, { title, status: 'todo', due: today }).then((ok) => { if (!ok) setFailed('没加上,再试一次') })
  }

  const toggle = async (item: AgendaItem): Promise<void> => {
    const task = tasks.find(one => one.id === item.id)
    if (task === undefined) return
    const target: TaskStatus = doneOf(item) ? 'todo' : 'done'
    setFailed(null)
    setDoneOverride(prev => ({ ...prev, [item.id]: target === 'done' }))
    for (const status of statusPathTo(task.status, target) ?? []) {
      if (await postOk(fetchImpl, `${baseUrl}/task/move`, { id: item.id, status })) continue
      setDoneOverride((prev) => {
        const { [item.id]: _dropped, ...rest } = prev
        return rest
      })
      setFailed('没勾上,再试一次')
      return
    }
  }

  const defer = (item: AgendaItem): void => {
    void postOk(fetchImpl, `${baseUrl}/task/update`, { id: item.id, due: shiftDay(today, 1) }).then((ok) => { if (!ok) setFailed('没推过去,再试一次') })
  }

  const commitOrder = (section: AgendaSection, ids: readonly string[]): void => {
    const next = agendaOrder(base, section, ids)
    setLocalOrder(next)
    void postOk(fetchImpl, `${baseUrl}/desk/order`, { ids: next }).then((ok) => {
      if (ok) return
      setLocalOrder(null)
      setFailed('顺序没存上,再试一次')
    })
  }

  const onGripDown = (section: AgendaSection, id: string) => (event: ReactPointerEvent<HTMLButtonElement>): void => {
    if (event.button !== 0) return
    event.preventDefault()
    event.currentTarget.setPointerCapture?.(event.pointerId)
    const ids = base[section].map(item => item.id)
    setDrag({ section, id, ids, start: ids.join('|') })
  }
  const onGripMove = (event: ReactPointerEvent<HTMLButtonElement>): void => {
    if (drag === null) return
    const others = drag.ids.filter(one => one !== drag.id)
    let index = 0
    for (const one of others) {
      const rect = rows.current.get(one)?.getBoundingClientRect()
      if (rect !== undefined && event.clientY > rect.top + rect.height / 2) index += 1
    }
    const next = [...others.slice(0, index), drag.id, ...others.slice(index)]
    if (next.join('|') !== drag.ids.join('|')) setDrag({ ...drag, ids: next })
  }
  const onGripUp = (): void => {
    if (drag === null) return
    if (drag.ids.join('|') !== drag.start) commitOrder(drag.section, drag.ids)
    setDrag(null)
  }
  const onGripKey = (section: AgendaSection, id: string) => (event: KeyboardEvent<HTMLButtonElement>): void => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
    event.preventDefault()
    const ids = base[section].map(item => item.id)
    const from = ids.indexOf(id)
    const to = from + (event.key === 'ArrowUp' ? -1 : 1)
    if (from < 0 || to < 0 || to >= ids.length) return
    commitOrder(section, moveInList(ids, from, to))
  }

  const saveGoal = async (kind: GoalKind): Promise<void> => {
    const draft = drafts[kind]
    if (draft === undefined || draft === (savedGoals?.[kind] ?? '')) return
    const ok = await postOk(fetchImpl, `${baseUrl}/desk/goals`, { [kind]: draft })
    setGoalNote(prev => ({ ...prev, [kind]: ok ? 'saved' : 'failed' }))
  }

  return (
    <ModuleBox {...box}>
      <section className="ben-wb__card ben-wb__card--fill ben-wb__agenda" aria-labelledby={headingId}>
        {header}
        <div className="ben-wb__agenda-body">
          <div className="ben-wb__agenda-todos">
            <form className="ben-wb__agenda-add" onSubmit={add}>
              <input
                className="wb-ui-field"
                aria-label={AGENDA_COPY.addLabel}
                placeholder={AGENDA_COPY.addPlaceholder}
                value={adding}
                onChange={event => setAdding(event.target.value)}
              />
              <Button type="submit" size="sm">{AGENDA_COPY.addSubmit}</Button>
            </form>
            {failed !== null && <p className="ben-wb__agenda-err" role="alert">{failed}</p>}
            {AGENDA_SECTIONS.map(section => (
              <section key={section} className="ben-wb__agenda-sec" data-section={section} aria-label={AGENDA_COPY.sections[section]}>
                <h3 className="ben-wb__agenda-sec-h">
                  {AGENDA_COPY.sections[section]}
                  <span className="ben-wb__agenda-count">{sections[section].length}</span>
                </h3>
                {sections[section].length === 0
                  ? <p className="ben-wb__agenda-none">{AGENDA_COPY.empty}</p>
                  : (
                      <ul className="ben-wb__agenda-list">
                        {sections[section].map((item) => {
                          const done = doneOf(item)
                          return (
                            <li
                              key={item.id}
                              ref={(el) => { if (el === null) rows.current.delete(item.id); else rows.current.set(item.id, el) }}
                              className="ben-wb__agenda-item"
                              data-id={item.id}
                              data-done={done}
                              data-dragging={drag?.id === item.id}
                            >
                              <button
                                type="button"
                                className="ben-wb__agenda-grip"
                                aria-label={`拖动排序 ${item.title}`}
                                onPointerDown={onGripDown(section, item.id)}
                                onPointerMove={onGripMove}
                                onPointerUp={onGripUp}
                                onPointerCancel={() => setDrag(null)}
                                onKeyDown={onGripKey(section, item.id)}
                              >
                                ⋮⋮
                              </button>
                              <input type="checkbox" checked={done} aria-label={`完成 ${item.title}`} onChange={() => { void toggle(item) }} />
                              <span className="ben-wb__agenda-title">{item.title}</span>
                              {item.overdue && !done && <span className="ben-wb__agenda-tag">{AGENDA_COPY.overdue}</span>}
                              {section === 'today' && !done && (
                                <Button variant="ghost" size="sm" aria-label={`${AGENDA_COPY.defer} ${item.title}`} onClick={() => defer(item)}>
                                  {AGENDA_COPY.defer}
                                </Button>
                              )}
                            </li>
                          )
                        })}
                      </ul>
                    )}
              </section>
            ))}
          </div>
          <aside className="ben-wb__agenda-goals" aria-label={AGENDA_COPY.goals}>
            <h3 className="ben-wb__agenda-sec-h">{AGENDA_COPY.goals}</h3>
            {(['week', 'month'] as const).map(kind => (
              <div key={kind} className="ben-wb__agenda-goal">
                <span className="ben-wb__agenda-goal-k">{`${AGENDA_COPY[kind]} · ${labels[kind]}`}</span>
                <textarea
                  className="wb-ui-field wb-ui-field--area"
                  rows={3}
                  aria-label={AGENDA_COPY[kind]}
                  placeholder={kind === 'week' ? AGENDA_COPY.weekPlaceholder : AGENDA_COPY.monthPlaceholder}
                  value={drafts[kind] ?? savedGoals?.[kind] ?? ''}
                  onChange={(event) => { const value = event.target.value; setDrafts(prev => ({ ...prev, [kind]: value })); setGoalNote((prev) => { const { [kind]: _cleared, ...rest } = prev; return rest }) }}
                  onBlur={() => { void saveGoal(kind) }}
                />
                {goalNote[kind] !== undefined && (
                  <span className="ben-wb__agenda-goal-note" role={goalNote[kind] === 'failed' ? 'alert' : 'status'}>
                    {goalNote[kind] === 'failed' ? AGENDA_COPY.saveFailed : AGENDA_COPY.saved}
                  </span>
                )}
              </div>
            ))}
          </aside>
        </div>
      </section>
    </ModuleBox>
  )
}
