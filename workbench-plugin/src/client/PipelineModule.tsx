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
 * ## 写只走看板现成的路
 *
 * 新建一条走 `/task/create`(同选题池那张表单的字段);不做本地乐观更新,写完以下一拍 `/state` 为准。
 * 视觉:黑白灰、字号比底部那几格高一档(维护者:主区要看得清),颜色只用本体令牌(pipelineStyle.ts)。
 */
import { useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import type { TaskView, TopicContentType } from '../protocol.ts'
import { DEFAULT_TOPIC_STAGE, TOPIC_CONTENT_TYPES } from '../protocol.ts'
import { localDateStr } from './dates.ts'
import { ModuleBox, type ModuleBoxProps } from './ModuleBox.tsx'
import { PIPELINE_COPY, pipelineCardFacts, pipelineColumns, pipelineToday, pipelineTodayLine } from './pipelineModel.ts'
import { postSilently } from './postSilently.ts'
import { TodoModule } from './TodoModule.tsx'
import { Dialog } from './ui/index.tsx'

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

  const columns = pipelineColumns(tasks)
  const total = columns.reduce((sum, column) => sum + column.tasks.length, 0)
  const today = todayOf(now)
  const todayLine = today === undefined ? undefined : pipelineTodayLine(pipelineToday(tasks, today))
  // 弹层里那一条以这一拍的看板为准:推进 / 改日期之后标题与进度跟着变;做完 / 取消了就自己关掉。
  const opened = open === null ? undefined : tasks.find(task => task.id === open && task.status !== 'done' && task.status !== 'canceled')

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
      ...(draft.projectId === '' ? {} : { project_id: draft.projectId }),
      ...(draft.plannedAt === '' ? {} : { planned_at: draft.plannedAt }),
    }, fetchImpl)
    setDraft(EMPTY_DRAFT)
    setAdding(false)
  }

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
          <button
            type="button"
            className="ben-wb__pipeline-new"
            aria-expanded={adding}
            onClick={() => { setAdding(value => !value); setDraft(EMPTY_DRAFT) }}
          >
            {PIPELINE_COPY.newTopic}
          </button>
        </div>

        {adding && (
          <form className="ben-wb__pipeline-form" onSubmit={submit}>
            <input
              aria-label={PIPELINE_COPY.newTopicTitle}
              placeholder={PIPELINE_COPY.newTopicPlaceholder}
              value={draft.title}
              autoFocus
              onChange={event => setDraft(prev => ({ ...prev, title: event.target.value }))}
            />
            <select
              aria-label={PIPELINE_COPY.newTopicAccount}
              value={draft.projectId}
              onChange={event => setDraft(prev => ({ ...prev, projectId: event.target.value }))}
            >
              <option value="">{PIPELINE_COPY.accountLater}</option>
              {projects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}
            </select>
            <select
              aria-label={PIPELINE_COPY.newTopicType}
              value={draft.contentType}
              onChange={event => setDraft(prev => ({ ...prev, contentType: event.target.value as TopicContentType }))}
            >
              {TOPIC_CONTENT_TYPES.map(type => <option key={type} value={type}>{type}</option>)}
            </select>
            <input
              type="date"
              aria-label={PIPELINE_COPY.newTopicPlanned}
              value={draft.plannedAt}
              onChange={event => setDraft(prev => ({ ...prev, plannedAt: event.target.value }))}
            />
            <button type="submit">{PIPELINE_COPY.newTopicSubmit}</button>
            <button type="button" onClick={() => { setAdding(false); setDraft(EMPTY_DRAFT) }}>{PIPELINE_COPY.newTopicCancel}</button>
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
                        const overdue = today !== undefined && facts.publishedDay === undefined
                          && facts.plannedDay !== undefined && facts.plannedDay < today
                        return (
                          <li key={task.id}>
                            <button
                              type="button"
                              className="ben-wb__pipeline-card"
                              title={PIPELINE_COPY.openDeck}
                              onClick={() => setOpen(task.id)}
                            >
                              <span className="ben-wb__pipeline-title">{task.title}</span>
                              <span className="ben-wb__pipeline-meta">
                                <span className="ben-wb__pipeline-stage">{facts.stage}</span>
                                {facts.account !== undefined && <span>{facts.account}</span>}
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
        <Dialog title={opened.title} onClose={() => setOpen(null)}>
          <div className="ben-wb__pipeline-deck">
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
