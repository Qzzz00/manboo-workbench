/**
 * 「项目时间带」那一格(2026-11-29 自媒体布局第四回合:协作区收编;非缺省模板下 `projects` 那一格渲染它)。
 *
 * 一眼看到现在、一屏看懂今天(算法见 timelineModel.ts):
 * - 顶上常驻「现在」一行:每家一个名字 + 状态;「在等你」给红点,点开 = 悬浮窗里那张「等你确认」(复用现有链路,答完红点消);
 * - 日期:默认今天;‹ 前一天、点日期直接选、› 后一天、「回到今天」(读 /activity/day?date= 与 /collab/runs?date=);
 * - 一行一个项目,手动会话段与派活段同口径叠在一行(颜色按那一家),段上写在做的事、太窄只留色块(样式按段宽藏字);
 *   点段看详情;有段的那一行列在办任务与进度;没有记录的日子如实空着;
 * - 「补一笔」:窗口型来源(ima)填时长(缺省 30 分钟)或起止 + 一句话,进台账,画出来带「手动」标记;
 * - 「展开完整协作区」:旧协作区全部功能(目标画布、成员栏、时间占用、设置)收在那一层里,平时不出现。
 * 照做产品:按钮 / 输入框用本体 `wb-ui-*`,其余只读 Mono 令牌(timelineStyle.ts);没有动态光效。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import type { RunSegment, WorkbenchState } from '../protocol.ts'
import { agentColorOf, agentName } from './agentRegistryView.ts'
import { shiftDay } from './agendaModel.ts'
import { waitingOf } from './askModel.ts'
import { localDateStr } from './dates.ts'
import { ModuleBox, type ModuleBoxProps } from './ModuleBox.tsx'
import {
  RUN_STATUS_WORDS, TIMELINE_COPY, TIMELINE_NAMES, clockOf, dayStartSec, familyOf, mergeSegments, nowCells, runToSegment,
  timelineRange, timelineRows, type BandSegment, type LedgerSegment,
} from './timelineModel.ts'
import { Button, Dialog } from './ui/index.tsx'

/** 行首最多列几件在办任务(再多写「等 N 件」,一屏要看得完)。 */
const TASKS_SHOWN = 4
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/
const EMPTY_DRAFT = { project: '', minutes: '30', start: '', end: '', activity: '' }

export function TimelineModule({ box, header, headingId, baseUrl, fetchImpl, state, onOpenWaiting, onOpenFullCollab }: {
  box: ModuleBoxProps
  header: ReactNode
  headingId: string
  baseUrl: string
  fetchImpl: typeof fetch
  state: WorkbenchState
  /** 「在等你」红点:展开悬浮窗、摊开「等你确认」里那一张(键缺席 = 只展开)。 */
  onOpenWaiting: (askKey?: string) => void
  /** 「展开完整协作区」:旧协作区全屏那一层。缺席(协作区没开)就不画那颗键。 */
  onOpenFullCollab?: (() => void) | undefined
}) {
  const parsedNow = state.now === undefined ? Number.NaN : Date.parse(state.now)
  const nowMs = Number.isFinite(parsedNow) ? parsedNow : Date.now()
  const nowSec = Math.floor(nowMs / 1000)
  const today = localDateStr(nowMs)
  const [date, setDate] = useState(today)
  const [ledger, setLedger] = useState<{ date: string, segments: readonly LedgerSegment[] } | null>(null)
  const [runs, setRuns] = useState<{ date: string, runs: readonly RunSegment[] } | null>(null)
  /** 台账里此刻还开着的段(不分哪一天开的):「现在」一行在会话列表看不见那一家时读它(2026-11-30 v7 首验)。 */
  const [ongoing, setOngoing] = useState<readonly LedgerSegment[]>([])
  const [open, setOpen] = useState<BandSegment | null>(null)
  /** 外部自报在等你时点开的那一句(第五回合 ②:单向自报,只看不答)。 */
  const [report, setReport] = useState<{ source: string, text: string } | null>(null)
  const [adding, setAdding] = useState(false)
  const [draft, setDraft] = useState(EMPTY_DRAFT)
  const [note, setNote] = useState<string | null>(null)
  const [tick, setTick] = useState(0)
  const isToday = date === today
  // 过了午夜:原来看的就是「今天」的话跟着换到新的今天(默认只看今天);翻在历史那一天的不动。
  const todayRef = useRef(today)
  useEffect(() => {
    const before = todayRef.current
    todayRef.current = today
    if (before !== today) setDate(current => (current === before ? today : current))
  }, [today])

  const load = useCallback(async (): Promise<void> => {
    const read = async <T,>(path: string, pick: (body: Record<string, unknown>) => T, fallback: T): Promise<T> => {
      try {
        const res = await fetchImpl(`${baseUrl}${path}`)
        if (!res.ok) return fallback
        return pick(await res.json() as Record<string, unknown>)
      }
      catch { return fallback }
    }
    const [day, dayRuns] = await Promise.all([
      read(`/activity/day?date=${date}`, body => ({
        segments: Array.isArray(body.segments) ? body.segments as LedgerSegment[] : [],
        ongoing: Array.isArray(body.ongoing) ? body.ongoing as LedgerSegment[] : [],
      }), { segments: [] as LedgerSegment[], ongoing: [] as LedgerSegment[] }),
      read(`/collab/runs?date=${date}`, body => (Array.isArray(body.runs) ? body.runs as RunSegment[] : []), [] as RunSegment[]),
    ])
    setLedger({ date, segments: day.segments })
    setOngoing(day.ongoing)
    setRuns({ date, runs: dayRuns })
  }, [baseUrl, fetchImpl, date])

  useEffect(() => { void load() }, [load, tick])
  // 一分钟重读一次:今天那段往前长,「现在」一行要的 ongoing 也跟着新(翻在历史那一天也要它,所以不分哪天)。
  useEffect(() => {
    const timer = setInterval(() => setTick(value => value + 1), 60_000)
    return () => clearInterval(timer)
  }, [])

  const projects = state.projects?.projects ?? []
  const projectName = (id: string | undefined): string => (id === undefined ? '未归类' : projects.find(one => one.id === id)?.name ?? id)
  const tasks = state.tasks?.tasks ?? []
  const nameOf = (source: string): string => TIMELINE_NAMES[source] ?? agentName(state, source)
  const colorOf = (source: string): { bg: string, fg: string } => familyOf(source, agentColorOf(state, source))

  const pileKeys = useMemo(() => new Set(waitingOf(state).items.map(item => item.key)), [state])
  // 外部自报(第五回合 ②)的失联由服务端按 state.now 判(组装按秒缓存,每秒重算),界面不另起钟:展示台可能在别的设备上。
  const cells = nowCells(state.sessions ?? [], pileKeys, { agents: state.agents, ongoing, external: state.activity_external, nowSec })
  const ledgerSegments: BandSegment[] = ledger?.date === date ? [...ledger.segments] : []
  const runSegments = (runs?.date === date ? runs.runs : [])
    .map(run => runToSegment(run, tasks, projectName, nowSec))
    .filter((one): one is BandSegment => one !== undefined)
  const rows = timelineRows({ date, isToday, segments: mergeSegments(ledgerSegments, runSegments), tasks, projectName })
  const [from, to] = timelineRange(rows.flatMap(row => row.segments), date)
  const span = Math.max(3600, to - from)
  const step = span / 3600 > 15 ? 2 : 1
  const hours = Array.from({ length: Math.floor(span / 3600 / step) + 1 }, (_, i) => from + i * step * 3600)
  const nowAt = isToday && nowSec > from && nowSec < to ? ((nowSec - from) / span) * 100 : undefined
  const pct = (sec: number): number => ((Math.min(Math.max(sec, from), to) - from) / span) * 100

  const goTo = (next: string): void => {
    if (!DAY_RE.test(next) || next > today) return
    setDate(next)
    setOpen(null)
  }

  const submit = (event: FormEvent): void => {
    event.preventDefault()
    const activity = draft.activity.trim()
    if (activity === '') { setNote(TIMELINE_COPY.addNeedWhat); return }
    const base = dayStartSec(date)
    const secOf = (clock: string): number => {
      const [hh, mm] = clock.split(':').map(Number) as [number, number]
      const [y, m, d] = date.split('-').map(Number) as [number, number, number]
      return Number.isFinite(hh) && Number.isFinite(mm) ? Math.floor(new Date(y, m - 1, d, hh, mm).getTime() / 1000) : base
    }
    let body: Record<string, unknown>
    if (draft.start !== '' && draft.end !== '') {
      const start = secOf(draft.start)
      const end = secOf(draft.end)
      if (end <= start) { setNote(TIMELINE_COPY.addBadTime); return }
      body = { source: 'ima', project: draft.project, start, end, activity }
    }
    else {
      const minutes = Number(draft.minutes)
      if (!Number.isFinite(minutes) || minutes <= 0) { setNote(TIMELINE_COPY.addBadTime); return }
      // 只写了结束 = 往前倒;什么都没写 = 刚干完(只在今天成立,补以前那天要写几点)。
      if (draft.start === '' && draft.end === '' && !isToday) { setNote(TIMELINE_COPY.addNeedStart); return }
      const start = draft.start !== ''
        ? secOf(draft.start)
        : draft.end !== '' ? secOf(draft.end) - Math.round(minutes * 60) : nowSec - Math.round(minutes * 60)
      body = { source: 'ima', project: draft.project, start, minutes, activity }
    }
    void (async () => {
      try {
        const res = await fetchImpl(`${baseUrl}/activity/manual`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        })
        if (!res.ok) { setNote(TIMELINE_COPY.addFailed); return }
        setNote(null)
        setAdding(false)
        setDraft(EMPTY_DRAFT)
        setTick(value => value + 1)
      }
      catch { setNote(TIMELINE_COPY.addFailed) }
    })()
  }

  return (
    <ModuleBox {...box}>
      {/* 标题在卡外那一行弱字里(同窗口槽 / 原协作区那一格),卡里整块给时间带。 */}
      {header}
      <section className="ben-wb__card ben-wb__card--fill ben-wb__tl" aria-labelledby={headingId}>
        <div className="ben-wb__tl-now" role="group" aria-label={TIMELINE_COPY.now}>
          {cells.map((cell) => {
            const family = colorOf(cell.source)
            return (
              <span
                key={cell.source}
                className="ben-wb__tl-now-cell"
                data-source={cell.source}
                data-waiting={cell.waiting}
                {...(cell.tip === undefined ? {} : { title: cell.tip })}
              >
                <i className="ben-wb__tl-swatch" style={{ backgroundColor: family.bg, boxShadow: `inset 0 0 0 1px ${family.fg}` }} aria-hidden />
                {`${nameOf(cell.source)}·${cell.text}`}
                {cell.waiting && cell.external !== true && (
                  <button
                    type="button"
                    className="ben-wb__tl-dot"
                    aria-label={`${nameOf(cell.source)} 在等你,点开回答`}
                    title="点开回答"
                    onClick={() => onOpenWaiting(cell.askKey)}
                  />
                )}
                {cell.waiting && cell.external === true && (
                  // 自报的「在等你」:点开只看它报的那句 —— 工作台替不了它答,不给答的入口。
                  <button
                    type="button"
                    className="ben-wb__tl-dot"
                    aria-label={`${nameOf(cell.source)} 在等你,点开看它报的那句`}
                    title="点开看它报的那句"
                    onClick={() => setReport({ source: cell.source, text: cell.report ?? '(它没说等的是什么)' })}
                  />
                )}
              </span>
            )
          })}
        </div>

        <div className="ben-wb__tl-bar">
          <Button size="sm" variant="ghost" aria-label={TIMELINE_COPY.prevDay} onClick={() => goTo(shiftDay(date, -1))}>‹</Button>
          <input
            className="wb-ui-field ben-wb__tl-day"
            type="date"
            aria-label={TIMELINE_COPY.pickDay}
            value={date}
            max={today}
            onChange={event => goTo(event.target.value)}
          />
          <Button size="sm" variant="ghost" aria-label={TIMELINE_COPY.nextDay} disabled={isToday} onClick={() => goTo(shiftDay(date, 1))}>›</Button>
          {isToday
            ? <span className="ben-wb__tl-today">{TIMELINE_COPY.today}</span>
            : <Button size="sm" variant="ghost" onClick={() => goTo(today)}>{TIMELINE_COPY.backToday}</Button>}
          <span className="ben-wb__tl-gap" />
          <Button size="sm" aria-expanded={adding} onClick={() => { setAdding(value => !value); setNote(null) }}>{TIMELINE_COPY.add}</Button>
          {onOpenFullCollab !== undefined && <Button size="sm" variant="ghost" onClick={onOpenFullCollab}>{TIMELINE_COPY.fullCollab}</Button>}
        </div>

        {adding && (
          <form className="ben-wb__tl-form" aria-label={TIMELINE_COPY.add} onSubmit={submit}>
            <select className="wb-ui-field wb-ui-select" aria-label={TIMELINE_COPY.addSource} value="ima" onChange={() => {}}>
              <option value="ima">ima</option>
            </select>
            <select className="wb-ui-field wb-ui-select" aria-label={TIMELINE_COPY.addProject} value={draft.project} onChange={event => setDraft(prev => ({ ...prev, project: event.target.value }))}>
              <option value="">未归类</option>
              {projects.map(one => <option key={one.id} value={one.name}>{one.name}</option>)}
            </select>
            <input className="wb-ui-field ben-wb__tl-form-min" type="number" min="1" aria-label={TIMELINE_COPY.addMinutes} value={draft.minutes} onChange={event => setDraft(prev => ({ ...prev, minutes: event.target.value }))} />
            <input className="wb-ui-field" type="time" aria-label={TIMELINE_COPY.addStart} value={draft.start} onChange={event => setDraft(prev => ({ ...prev, start: event.target.value }))} />
            <input className="wb-ui-field" type="time" aria-label={TIMELINE_COPY.addEnd} value={draft.end} onChange={event => setDraft(prev => ({ ...prev, end: event.target.value }))} />
            <input className="wb-ui-field ben-wb__tl-form-what" aria-label={TIMELINE_COPY.addActivity} placeholder="一句话:干了什么" maxLength={200} value={draft.activity} onChange={event => setDraft(prev => ({ ...prev, activity: event.target.value }))} />
            <Button type="submit" size="sm" variant="primary">{TIMELINE_COPY.addSubmit}</Button>
            <Button size="sm" variant="ghost" onClick={() => { setAdding(false); setNote(null) }}>{TIMELINE_COPY.addCancel}</Button>
          </form>
        )}
        {note !== null && <p className="ben-wb__tl-err" role="alert">{note}</p>}

        {rows.length === 0
          ? <p className="ben-wb__tl-empty" role="status">{TIMELINE_COPY.empty}</p>
          : (
              <div className="ben-wb__tl-grid">
                <div className="ben-wb__tl-axis" aria-hidden>
                  {hours.map(hour => <span key={hour} style={{ left: `${pct(hour)}%` }}>{clockOf(hour).slice(0, 2) === '00' && hour > from ? '24' : clockOf(hour).slice(0, 2)}</span>)}
                </div>
                {rows.map(row => (
                  <div key={row.project} className="ben-wb__tl-row" data-project={row.project}>
                    <div className="ben-wb__tl-head">
                      <strong>{row.project}</strong>
                      {row.tasks.slice(0, TASKS_SHOWN).map(task => <span key={task.id} className="ben-wb__tl-task">{`${task.title} · ${task.progress}`}</span>)}
                      {row.tasks.length > TASKS_SHOWN && <span className="ben-wb__tl-more">{`等 ${row.tasks.length} 件`}</span>}
                    </div>
                    <div className="ben-wb__tl-lane" role="group" aria-label={`${row.project} 的时间带`}>
                      {nowAt !== undefined && <i className="ben-wb__tl-nowline" style={{ left: `${nowAt}%` }} aria-hidden />}
                      {row.segments.map((seg) => {
                        const family = colorOf(seg.source)
                        const left = pct(seg.start)
                        const width = Math.max(0.4, pct(seg.end) - left)
                        const label = `${nameOf(seg.source)} ${clockOf(seg.start)}–${seg.ongoing ? '现在' : clockOf(seg.end)}${seg.activity === undefined ? '' : ` ${seg.activity}`}`
                        return (
                          <button
                            key={seg.key}
                            type="button"
                            className="ben-wb__tl-seg"
                            data-source={seg.source}
                            data-manual={seg.manual === true}
                            data-dispatched={seg.dispatched === true}
                            data-external={seg.external === true}
                            style={{ left: `${left}%`, width: `${width}%`, backgroundColor: family.bg, color: family.fg }}
                            aria-label={label}
                            title={label}
                            onClick={() => setOpen(seg)}
                          >
                            {seg.activity !== undefined && <span className="ben-wb__tl-seg-text">{seg.activity}</span>}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
      </section>

      {open !== null && (
        <Dialog
          title={`${nameOf(open.source)} · ${clockOf(open.start)}–${open.ongoing ? '现在' : clockOf(open.end)}`}
          onClose={() => setOpen(null)}
          veil={{ baseUrl, fetchImpl }}
        >
          <div className="ben-wb__tl-detail">
            <p>{`项目:${open.project}`}</p>
            <p>{`做了什么:${open.activity ?? '(没读到它在做什么)'}`}</p>
            {open.session_id !== undefined && <p>{`会话:${open.session_id}`}</p>}
            <p>{`起止:${clockOf(open.start)} – ${open.ongoing ? '还在干' : clockOf(open.end)}(本机观察到的时刻)`}</p>
            {open.run_status !== undefined && <p>{`派活状态:${RUN_STATUS_WORDS[open.run_status]}`}</p>}
            {open.dispatched === true && <p className="ben-wb__tl-tag">{TIMELINE_COPY.dispatched}</p>}
            {open.manual === true && <p className="ben-wb__tl-tag">{TIMELINE_COPY.manual}</p>}
            {open.external === true && <p className="ben-wb__tl-tag">{TIMELINE_COPY.externalTag}</p>}
          </div>
        </Dialog>
      )}

      {report !== null && (
        <Dialog title={`${nameOf(report.source)} 在等你`} onClose={() => setReport(null)} veil={{ baseUrl, fetchImpl }}>
          <div className="ben-wb__tl-detail">
            <p className="ben-wb__tl-report">{report.text}</p>
            <p className="ben-wb__tl-note">{TIMELINE_COPY.reportNote}</p>
          </div>
        </Dialog>
      )}
    </ModuleBox>
  )
}
