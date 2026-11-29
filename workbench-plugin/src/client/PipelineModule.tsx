/**
 * 「内容流水线」那一格(2026-11-28,自媒体布局重建;维护者拍板的重建方案第 1 条)。
 *
 * 自媒体模板横屏的中间大区就是它(`region: 'stage'`):四态四列,一张卡一条选题,**点卡直接开指挥台**。
 * 重建前指挥台埋在「展开选题池 → 点卡 → 浮层」三层底下;选题池里还混着十几件不是选题的事项。
 *
 * ## 指挥台不重写
 *
 * 点卡开的弹层里放的是 `TodoModule` 的嵌入形态(`embedded` + `initialOpen`,只装这一条):
 * 它展开就是 TopicDeck —— 四态、「让事务官推进这一步」、七个产物页签、把关三键与留痕、两个日期、
 * 素材、拆解,全是现成的那一份,路由也一条没换(推进 `/task/advance`、改日期 `/task/update`)。
 * 起步层的选题池小组件开「选题详情」用的也是这一招,两处不各写一份指挥台。
 *
 * ## 每张卡都标账号(2026-11-29 第二回合)
 *
 * 回响实验室 / 一地金毛 / Manboo 三个号共一台:卡上**必须**有一枚账号标,没归账号(或归的那个号
 * 已经不在了)就写「未选账号」,不留白。新选题默认记在上一次用的号上(头一回是第一个号),
 * 有号就必须挑一个;弹层顶上那一栏随时改,走 `/task/update {id, project_id}`。
 * 改账号那一下**先在界面上换过去**(下拉不弹回旧值,点完就是新号),没存上再退回并说一句 ——
 * 维护者要的是「点击要非常流畅,感觉不到卡顿」,等下一拍 `/state` 才变会像点了没反应。
 *
 * ## 写只走看板现成的路
 *
 * 新建一条走 `/task/create`(同选题池那张表单的字段);新建不做本地乐观更新,以下一拍 `/state` 为准。
 * 视觉与交互照做产品:按钮、输入框用本体那一套(`wb-ui-btn` / `wb-ui-field`,悬停与按压同做产品),
 * 其余样式只读 Mono 令牌(pipelineStyle.ts)。
 */
import { useEffect, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import type { TaskView, TopicContentType } from '../protocol.ts'
import { DEFAULT_TOPIC_STAGE, TOPIC_CONTENT_TYPES } from '../protocol.ts'
import { localDateStr } from './dates.ts'
import { ModuleBox, type ModuleBoxProps } from './ModuleBox.tsx'
import { PIPELINE_COPY, pipelineCardFacts, pipelineColumns, pipelineToday, pipelineTodayLine } from './pipelineModel.ts'
import { postSilently } from './postSilently.ts'
import { TodoModule } from './TodoModule.tsx'
import { Button, Dialog } from './ui/index.tsx'

interface Draft {
  title: string
  projectId: string
  contentType: TopicContentType
  plannedAt: string
}

const EMPTY_DRAFT: Draft = { title: '', projectId: '', contentType: '图文', plannedAt: '' }

/** `now` 那一刻在本机是哪一天。读不出来就是 undefined —— 不知道今天是哪天就不算「今天」。 */
function todayOf(now: string | undefined): string | undefined {
  if (now === undefined || now === '') return undefined
  const ms = Date.parse(now)
  return Number.isFinite(ms) ? localDateStr(ms) : undefined
}

export function PipelineModule({
  box, header, headingId, baseUrl, fetchImpl, tasks, projects, lanes, collectReady, now,
}: {
  box: ModuleBoxProps
  header: ReactNode
  headingId: string
  baseUrl: string
  fetchImpl: typeof fetch
  tasks: readonly TaskView[]
  /** 账号(= 项目区那一份;运营模板下项目就是账号)。卡上写名字、表单里选账号。 */
  projects: readonly { id: string, name: string }[]
  /** 模板给的八环节:原样递给指挥台那一份(它在卡上写一行流程说明)。 */
  lanes: readonly string[]
  /** 采集接上了没有:原样递给指挥台(没接就不画「拆解这条」)。 */
  collectReady: boolean
  now?: string | undefined
}) {
  const [open, setOpen] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT)
  /** 上一条新选题记在哪个号(这一次打开工作台期间记着;下一条默认还是它)。 */
  const [lastAccount, setLastAccount] = useState<string | undefined>(undefined)
  /** 刚改过、`/state` 还没跟上的账号(选题 id → 账号 id)。跟上了就自己清掉。 */
  const [assigned, setAssigned] = useState<Readonly<Record<string, string>>>({})
  /** 改账号没存上的那一条(弹层里说一句)。 */
  const [assignFailed, setAssignFailed] = useState<string | null>(null)

  useEffect(() => {
    setAssigned((prev) => {
      const entries = Object.entries(prev)
      const kept = entries.filter(([id, projectId]) => tasks.find(task => task.id === id)?.project_id !== projectId)
      return kept.length === entries.length ? prev : Object.fromEntries(kept)
    })
  }, [tasks])

  const columns = pipelineColumns(tasks)
  const total = columns.reduce((sum, column) => sum + column.tasks.length, 0)
  const today = todayOf(now)
  const todayLine = today === undefined ? undefined : pipelineTodayLine(pipelineToday(tasks, today))
  // 弹层里那一条以这一拍的看板为准:推进 / 改日期之后标题与进度跟着变;做完 / 取消了就自己关掉。
  const opened = open === null ? undefined : tasks.find(task => task.id === open && task.status !== 'done' && task.status !== 'canceled')

  const known = (projectId: string | undefined): projectId is string =>
    projectId !== undefined && projects.some(project => project.id === projectId)
  /** 这一条此刻记在哪个号(刚改过的以改后的为准);认不出的号当没归。 */
  const accountIdOf = (task: TaskView): string | undefined => {
    const projectId = assigned[task.id] ?? task.project_id
    return known(projectId) ? projectId : undefined
  }
  const accountNameOf = (task: TaskView): string | undefined => {
    const projectId = accountIdOf(task)
    return projectId === undefined ? undefined : projects.find(project => project.id === projectId)?.name
  }
  /** 新选题默认记在哪个号:上一次用的那个(还在的话),头一回是第一个号;一个号都没有就空着。 */
  const defaultAccount = (): string => (known(lastAccount) ? lastAccount : projects[0]?.id ?? '')
  /** 表单里账号那一栏实际是哪个号(草稿里那个号不在了就落回默认)。 */
  const draftAccount = known(draft.projectId) ? draft.projectId : defaultAccount()

  const startAdding = (): void => {
    setDraft({ ...EMPTY_DRAFT, projectId: defaultAccount() })
    setAdding(value => !value)
  }

  const submit = (event: FormEvent): void => {
    event.preventDefault()
    const title = draft.title.trim()
    if (title === '') return
    void postSilently(`${baseUrl}/task/create`, {
      title,
      status: 'todo',
      kind: 'topic',
      stage: DEFAULT_TOPIC_STAGE,
      content_type: draft.contentType,
      ...(draftAccount === '' ? {} : { project_id: draftAccount }),
      ...(draft.plannedAt === '' ? {} : { planned_at: draft.plannedAt }),
    }, fetchImpl)
    if (draftAccount !== '') setLastAccount(draftAccount)
    setDraft(EMPTY_DRAFT)
    setAdding(false)
  }

  const assign = async (taskId: string, projectId: string): Promise<void> => {
    setAssignFailed(null)
    setAssigned(prev => ({ ...prev, [taskId]: projectId }))
    let ok = false
    try {
      const res = await fetchImpl(`${baseUrl}/task/update`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id: taskId, project_id: projectId }),
      })
      ok = res.ok
    } catch {
      ok = false
    }
    if (ok) return
    // 只退回这一次改的(中间又改过别的号,就不去动后来那一下)。
    setAssigned((prev) => {
      if (prev[taskId] !== projectId) return prev
      const { [taskId]: _dropped, ...rest } = prev
      return rest
    })
    setAssignFailed(taskId)
  }

  const openedAccount = opened === undefined ? undefined : accountIdOf(opened)

  return (
    <ModuleBox {...box}>
      <section className="ben-wb__card ben-wb__card--fill ben-wb__pipeline" aria-labelledby={headingId}>
        {header}
        <div className="ben-wb__pipeline-bar">
          {todayLine !== undefined && (
            <p className="ben-wb__pipeline-today">
              <span className="ben-wb__pipeline-today-k">{PIPELINE_COPY.todayLabel}</span>
              <span className="ben-wb__pipeline-today-v">{todayLine}</span>
            </p>
          )}
          <Button className="ben-wb__pipeline-new" aria-expanded={adding} onClick={startAdding}>
            {PIPELINE_COPY.newTopic}
          </Button>
        </div>

        {adding && (
          <form className="ben-wb__pipeline-form" onSubmit={submit}>
            <input
              className="wb-ui-field ben-wb__pipeline-form-title"
              aria-label={PIPELINE_COPY.newTopicTitle}
              placeholder={PIPELINE_COPY.newTopicPlaceholder}
              value={draft.title}
              autoFocus
              onChange={event => setDraft(prev => ({ ...prev, title: event.target.value }))}
            />
            <select
              className="wb-ui-field wb-ui-select"
              aria-label={PIPELINE_COPY.newTopicAccount}
              value={draftAccount}
              disabled={projects.length === 0}
              onChange={event => setDraft(prev => ({ ...prev, projectId: event.target.value }))}
            >
              {projects.length === 0
                ? <option value="">{PIPELINE_COPY.noAccounts}</option>
                : projects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}
            </select>
            <select
              className="wb-ui-field wb-ui-select"
              aria-label={PIPELINE_COPY.newTopicType}
              value={draft.contentType}
              onChange={event => setDraft(prev => ({ ...prev, contentType: event.target.value as TopicContentType }))}
            >
              {TOPIC_CONTENT_TYPES.map(type => <option key={type} value={type}>{type}</option>)}
            </select>
            <input
              type="date"
              className="wb-ui-field"
              aria-label={PIPELINE_COPY.newTopicPlanned}
              value={draft.plannedAt}
              onChange={event => setDraft(prev => ({ ...prev, plannedAt: event.target.value }))}
            />
            <Button type="submit" variant="primary">{PIPELINE_COPY.newTopicSubmit}</Button>
            <Button variant="ghost" onClick={() => { setAdding(false); setDraft(EMPTY_DRAFT) }}>{PIPELINE_COPY.newTopicCancel}</Button>
          </form>
        )}

        {total === 0 && <p className="ben-wb__pipeline-empty" role="status">{PIPELINE_COPY.empty}</p>}

        <div className="ben-wb__pipeline-cols">
          {columns.map(column => (
            <section key={column.phase} className="ben-wb__pipeline-col" data-phase={column.phase} aria-label={column.phase}>
              <h3 className="ben-wb__pipeline-phase">
                {column.phase}
                <span className="ben-wb__pipeline-count">{column.tasks.length}</span>
              </h3>
              {column.tasks.length === 0
                ? <p className="ben-wb__pipeline-none">{PIPELINE_COPY.columnEmpty}</p>
                : (
                    <ul className="ben-wb__pipeline-list">
                      {column.tasks.map((task) => {
                        const facts = pipelineCardFacts(task, projects)
                        const account = accountNameOf(task)
                        const overdue = today !== undefined && facts.publishedDay === undefined
                          && facts.plannedDay !== undefined && facts.plannedDay < today
                        return (
                          <li key={task.id}>
                            <button
                              type="button"
                              className="ben-wb__pipeline-card"
                              title={PIPELINE_COPY.openDeck}
                              onClick={() => { setAssignFailed(null); setOpen(task.id) }}
                            >
                              <span className="ben-wb__pipeline-title">{task.title}</span>
                              <span className="ben-wb__pipeline-meta">
                                <span data-kind="account" {...(account === undefined ? { 'data-empty': 'true' } : {})}>
                                  {account ?? PIPELINE_COPY.accountNone}
                                </span>
                                <span className="ben-wb__pipeline-stage">{facts.stage}</span>
                                {facts.publishedDay !== undefined
                                  ? <span data-kind="published">{`已发 ${facts.publishedDay.slice(5)}`}</span>
                                  : facts.plannedDay !== undefined && (
                                    <span data-kind={overdue ? 'overdue' : 'planned'}>
                                      {`${overdue ? '逾期 ' : ''}计划 ${facts.plannedDay.slice(5)}`}
                                    </span>
                                  )}
                              </span>
                            </button>
                          </li>
                        )
                      })}
                    </ul>
                  )}
            </section>
          ))}
        </div>
      </section>

      {opened !== undefined && (
        <Dialog title={opened.title} onClose={() => { setOpen(null); setAssignFailed(null) }}>
          <div className="ben-wb__pipeline-deck">
            <div className="ben-wb__pipeline-account">
              <span className="ben-wb__pipeline-account-k" aria-hidden>{PIPELINE_COPY.accountLabel}</span>
              <select
                className="wb-ui-field wb-ui-select"
                aria-label={PIPELINE_COPY.accountPick}
                value={openedAccount ?? ''}
                disabled={projects.length === 0}
                onChange={(event) => { if (event.target.value !== '') void assign(opened.id, event.target.value) }}
              >
                {openedAccount === undefined && <option value="">{PIPELINE_COPY.accountNone}</option>}
                {projects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}
              </select>
              {assignFailed === opened.id && <p className="ben-wb__pipeline-account-err" role="alert">{PIPELINE_COPY.accountFailed}</p>}
            </div>
            <TodoModule
              box={box}
              // 同起步层选题池「选题详情」那一处:嵌入时不画格头(弹层自己有标题)。
              header={null}
              headingId={headingId}
              baseUrl={baseUrl}
              fetchImpl={fetchImpl}
              tasks={[opened]}
              lanes={lanes}
              projects={projects}
              collectReady={collectReady}
              initialOpen={opened.id}
              embedded
            />
          </div>
        </Dialog>
      )}
    </ModuleBox>
  )
}
