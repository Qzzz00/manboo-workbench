/**
 * 「魅力值」小组件(2026-11-30 第七回合;模块 id `fitness`,只进自媒体模板)。
 *
 * 维护者:「①记录每天需要练哪里以及目标计划;②提供实时性的建议参考,并帮助记录训练过程;
 * ③记录周目标和月目标,帮助我更好地管理自己的身材(所以命名为魅力值)」。拍板三条:简单打卡(部位 + 时长,备注可选);
 * 建议全部从记录用本地规则推导(不调模型,规则见 src/fitnessRules.ts);手机也要(安卓「事务官」App 首页第八颗)。
 *
 * 自上而下(Mono 黑白红,不引新色;骨架照「账户余额」那一格):
 * a. 连续打卡大数字 + 「今天该练:X」或部位提醒那一行(都没有、一笔记录都没有时如实说「还没有训练记录」);
 * b. 本周七格(周一到周日,练过的打红勾,今天高亮);
 * c. 本周进度:已练 N / 目标 M 次(没定次数就不画进度条,如实缺席);
 * d. 打卡表单:部位(七项,默认今天计划里的那个)、时长(可选)、备注(可选)、日期(默认今天);
 * e. 周计划:七天各一个下拉(部位 / 休息),改即存;
 * f. 周目标次数 + 周目标 + 月目标三行,离开输入框就存(只存改过的那一样;次数清空 = 不定了);
 * g. 流水:日期、部位、时长、备注、删除。
 *
 * 数据在服务端小账本里(`/state.desk.fitness`);写走 `/desk/fitness/*`。手机打的卡落在同一份,`/state` 广播下一拍这里就变。
 */
import { useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import type { FitnessGoals, FitnessPart, FitnessPlan, FitnessView, FitnessWeekday } from '../protocol.ts'
import { FITNESS_PARTS, FITNESS_WEEKDAYS } from '../protocol.ts'
import { FITNESS_COPY, fitnessHint, fitnessStreak, fitnessTodayPlan, fitnessWeekDays, fitnessWeekdayOf } from './fitnessModel.ts'
import { localDateStr } from './dates.ts'
import { ModuleBox, type ModuleBoxProps } from './ModuleBox.tsx'
import { Button } from './ui/index.tsx'

const EMPTY_PLAN: FitnessPlan = { mon: '', tue: '', wed: '', thu: '', fri: '', sat: '', sun: '' }
const EMPTY_GOALS: FitnessGoals = { week_text: '', month_text: '' }

type GoalField = 'week_count' | 'week_text' | 'month_text'

async function postOk(fetchImpl: typeof fetch, url: string, body: unknown): Promise<boolean> {
  try {
    const res = await fetchImpl(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    return res.ok
  }
  catch {
    return false
  }
}

/** 时长 / 次数这类:空着 = 没填;正整数(不超过上限)= 那个数;别的 = 写错了。 */
function wholeOf(text: string, max: number): number | null | 'bad' {
  const trimmed = text.trim()
  if (trimmed === '') return null
  const value = Number(trimmed)
  return Number.isInteger(value) && value > 0 && value <= max ? value : 'bad'
}

export function FitnessModule({ box, header, headingId, baseUrl, fetchImpl, fitness, now }: {
  box: ModuleBoxProps
  header: ReactNode
  headingId: string
  baseUrl: string
  fetchImpl: typeof fetch
  /** `/state.desk.fitness`。老服务端没有这一档时缺席,当空的画。 */
  fitness: FitnessView | undefined
  now?: string | undefined
}) {
  const nowMs = now === undefined ? Number.NaN : Date.parse(now)
  const today = localDateStr(Number.isFinite(nowMs) ? nowMs : Date.now())
  const records = fitness?.records ?? []
  const plan = fitness?.plan ?? EMPTY_PLAN
  const goals = fitness?.goals ?? EMPTY_GOALS
  const streak = fitnessStreak(records, today)
  const weekDays = fitnessWeekDays(records, today)
  const weekDone = weekDays.filter(Boolean).length
  const todayIndex = FITNESS_WEEKDAYS.indexOf(fitnessWeekdayOf(today))
  const hint = fitnessHint({ records, plan }, today)

  /** null = 还没动过:跟着今天计划里的部位走(没排就第一项)。 */
  const [part, setPart] = useState<FitnessPart | null>(null)
  const chosenPart = part ?? fitnessTodayPlan(plan, today) ?? FITNESS_PARTS[0]
  const [minutes, setMinutes] = useState('')
  const [note, setNote] = useState('')
  const [at, setAt] = useState('')
  const [alert, setAlert] = useState<string | null>(null)
  /** 刚改、还没等到 /state 回来的那几天(下拉不闪回旧值)。 */
  const [planDraft, setPlanDraft] = useState<Partial<FitnessPlan>>({})
  const [drafts, setDrafts] = useState<Partial<Record<GoalField, string>>>({})

  const add = (event: FormEvent): void => {
    event.preventDefault()
    const value = wholeOf(minutes, 1440)
    if (value === 'bad') { setAlert(FITNESS_COPY.badMinutes); return }
    setAlert(null)
    const body = {
      part: chosenPart,
      ...(value === null ? {} : { minutes: value }),
      ...(note.trim() === '' ? {} : { note: note.trim() }),
      at: at === '' ? today : at,
    }
    setMinutes('')
    setNote('')
    void postOk(fetchImpl, `${baseUrl}/desk/fitness/add`, body).then((ok) => { if (!ok) setAlert(FITNESS_COPY.addFailed) })
  }

  const changePlan = (day: FitnessWeekday, value: FitnessPart | ''): void => {
    setPlanDraft(prev => ({ ...prev, [day]: value }))
    void postOk(fetchImpl, `${baseUrl}/desk/fitness/plan`, { [day]: value }).then((ok) => { if (!ok) setAlert(FITNESS_COPY.saveFailed) })
  }

  const savedOf = (field: GoalField): string => (field === 'week_count'
    ? (goals.week_count === undefined ? '' : String(goals.week_count))
    : goals[field])

  const saveGoal = async (field: GoalField): Promise<void> => {
    const draft = drafts[field]
    if (draft === undefined || draft === savedOf(field)) return
    let value: number | string | null = draft
    if (field === 'week_count') {
      const count = wholeOf(draft, 99)
      if (count === 'bad') { setAlert(FITNESS_COPY.badCount); return }
      value = count
    }
    setAlert(null)
    const ok = await postOk(fetchImpl, `${baseUrl}/desk/fitness/goals`, { [field]: value })
    if (!ok) setAlert(FITNESS_COPY.saveFailed)
  }

  const goalInput = (field: GoalField, label: string, numeric: boolean): ReactNode => (
    <label className="ben-wb__fit-goal" key={field}>
      <span className="ben-wb__fit-k">{label}</span>
      <input
        className="wb-ui-field"
        type={numeric ? 'number' : 'text'}
        {...(numeric ? { min: '1', step: '1', inputMode: 'numeric' as const } : { maxLength: 2000 })}
        aria-label={label}
        value={drafts[field] ?? savedOf(field)}
        onChange={(event) => { const value = event.target.value; setDrafts(prev => ({ ...prev, [field]: value })) }}
        onBlur={() => { void saveGoal(field) }}
      />
    </label>
  )

  const count = goals.week_count

  return (
    <ModuleBox {...box}>
      <section className="ben-wb__card ben-wb__card--fill ben-wb__fit" aria-labelledby={headingId}>
        {header}
        <div className="ben-wb__fit-body">
          <div className="ben-wb__fit-head">
            <div className="ben-wb__fit-streak" role="group" aria-label={FITNESS_COPY.streak}>
              <span className="ben-wb__fit-k">{FITNESS_COPY.streak}</span>
              <span className="ben-wb__fit-big-row">
                <strong className="ben-wb__fit-big">{streak}</strong>
                <span className="ben-wb__fit-unit">{FITNESS_COPY.days}</span>
              </span>
            </div>
            {hint !== undefined && <p className="ben-wb__fit-hint">{hint}</p>}
          </div>

          <ol className="ben-wb__fit-week" aria-label={FITNESS_COPY.week}>
            {FITNESS_WEEKDAYS.map((day, index) => (
              <li
                key={day}
                data-done={weekDays[index] === true}
                data-today={index === todayIndex}
                aria-label={`${FITNESS_COPY.planDays[index]} ${weekDays[index] === true ? '练过' : '没练'}`}
              >
                <span className="ben-wb__fit-wd">{FITNESS_COPY.weekdays[index]}</span>
                <span className="ben-wb__fit-tick" aria-hidden>{weekDays[index] === true ? '✓' : ''}</span>
              </li>
            ))}
          </ol>

          {count === undefined
            ? <p className="ben-wb__fit-progress-text">{`本周已练 ${weekDone} 次`}</p>
            : (
                <div className="ben-wb__fit-progress">
                  <div
                    className="ben-wb__fit-bar"
                    role="progressbar"
                    aria-label={FITNESS_COPY.progress}
                    aria-valuemin={0}
                    aria-valuemax={count}
                    aria-valuenow={weekDone}
                  >
                    <i style={{ width: `${Math.min(100, (weekDone / count) * 100).toFixed(1)}%` }} />
                  </div>
                  <span className="ben-wb__fit-progress-text">{`已练 ${weekDone} / 目标 ${count} 次`}</span>
                </div>
              )}

          {/* noValidate:时长校验归我们自己的「说一句」(role=alert),原生校验会把提交整段拦下,她什么都看不到。 */}
          <form className="ben-wb__fit-form" noValidate onSubmit={add}>
            <select className="wb-ui-field wb-ui-select" aria-label={FITNESS_COPY.part} value={chosenPart} onChange={event => setPart(event.target.value as FitnessPart)}>
              {FITNESS_PARTS.map(one => <option key={one} value={one}>{one}</option>)}
            </select>
            <input className="wb-ui-field" type="number" min="1" step="1" inputMode="numeric" aria-label={FITNESS_COPY.minutes} placeholder={FITNESS_COPY.minutes} value={minutes} onChange={event => setMinutes(event.target.value)} />
            <input className="wb-ui-field" type="text" maxLength={200} aria-label={FITNESS_COPY.note} placeholder={FITNESS_COPY.note} value={note} onChange={event => setNote(event.target.value)} />
            <input className="wb-ui-field" type="date" aria-label={FITNESS_COPY.at} value={at === '' ? today : at} onChange={event => setAt(event.target.value)} />
            <Button type="submit" variant="primary" size="sm">{FITNESS_COPY.add}</Button>
          </form>
          {alert !== null && <p className="ben-wb__fit-err" role="alert">{alert}</p>}

          <div className="ben-wb__fit-plan" role="group" aria-label={FITNESS_COPY.plan}>
            <span className="ben-wb__fit-k">{FITNESS_COPY.plan}</span>
            <div className="ben-wb__fit-plan-days">
              {FITNESS_WEEKDAYS.map((day, index) => (
                <select
                  key={day}
                  className="wb-ui-field wb-ui-select"
                  aria-label={FITNESS_COPY.planDays[index]}
                  data-today={index === todayIndex}
                  value={planDraft[day] ?? plan[day]}
                  onChange={event => changePlan(day, event.target.value as FitnessPart | '')}
                >
                  <option value="">{FITNESS_COPY.rest}</option>
                  {FITNESS_PARTS.map(one => <option key={one} value={one}>{one}</option>)}
                </select>
              ))}
            </div>
          </div>

          <div className="ben-wb__fit-goals" role="group" aria-label={FITNESS_COPY.goals}>
            {goalInput('week_count', FITNESS_COPY.weekCount, true)}
            {goalInput('week_text', FITNESS_COPY.weekText, false)}
            {goalInput('month_text', FITNESS_COPY.monthText, false)}
          </div>

          {records.length === 0
            ? <p className="ben-wb__fit-empty">{FITNESS_COPY.empty}</p>
            : (
                <ul className="ben-wb__fit-records" aria-label={FITNESS_COPY.records}>
                  {records.map(record => (
                    <li key={record.id}>
                      <span className="ben-wb__fit-date">{record.at}</span>
                      <span className="ben-wb__fit-part">{record.part}</span>
                      <span className="ben-wb__fit-min">{record.minutes === undefined ? '' : `${record.minutes} ${FITNESS_COPY.minutesUnit}`}</span>
                      <span className="ben-wb__fit-note">{record.note ?? ''}</span>
                      <button
                        type="button"
                        className="ben-wb__fit-del"
                        aria-label={`删掉这一笔 ${record.part} ${record.at}`}
                        onClick={() => { void postOk(fetchImpl, `${baseUrl}/desk/fitness/remove`, { id: record.id }) }}
                      >
                        ×
                      </button>
                    </li>
                  ))}
                </ul>
              )}
        </div>
      </section>
    </ModuleBox>
  )
}
