/**
 * 内容流水线那一格的纯函数(2026-11-28,自媒体布局重建)。
 *
 * 判据来自《运营-总纲》第四条:一条内容按「构思 / 制作 / 发布 / 复盘」四种工作状态推进,
 * 盘上仍只存六段(`TaskView.stage`),四态由 `TOPIC_PHASE_OF_STAGE` 现算 —— 流水线不另存一份。
 * 顶上那一行「今天」只算看板里有的事(计划今天发、过了计划日还没发),**不读任何采集数据**,
 * 也不编数:不知道今天是哪天就整行不说。
 */
import { describe, expect, it } from 'vitest'
import type { TaskView } from '../src/protocol.ts'
import { TOPIC_PHASES } from '../src/protocol.ts'
import {
  PIPELINE_COPY, pipelineCardFacts, pipelineColumns, pipelineToday, pipelineTodayLine,
} from '../src/client/pipelineModel.ts'

function task(over: Partial<TaskView> & { id: string }): TaskView {
  return {
    title: over.id,
    status: 'todo',
    source: { kind: 'manual' },
    created_at: '2026-11-20T02:00:00.000Z',
    updated_at: '2026-11-20T02:00:00.000Z',
    kind: 'topic',
    ...over,
  } as TaskView
}

/** 普通事项(不是选题):整个不带 kind。 */
function plain(over: Partial<TaskView> & { id: string }): TaskView {
  const { kind: _kind, ...rest } = task(over)
  return rest as TaskView
}

const ids = (list: readonly TaskView[]): string[] => list.map(one => one.id)

describe('pipelineColumns:四态四列,只收在办的选题', () => {
  it('四列,顺序就是 TOPIC_PHASES', () => {
    expect(pipelineColumns([]).map(col => col.phase)).toEqual([...TOPIC_PHASES])
  })

  it('六段归四态:灵感→构思;初稿 / 准备素材 / 制作中→制作;发布→发布;复盘→复盘;没写进度按灵感算', () => {
    const cols = pipelineColumns([
      task({ id: 'a', stage: '灵感' }),
      task({ id: 'b', stage: '初稿' }),
      task({ id: 'c', stage: '准备素材' }),
      task({ id: 'd', stage: '制作中' }),
      task({ id: 'e', stage: '发布' }),
      task({ id: 'f', stage: '复盘' }),
      task({ id: 'g' }),
    ])
    expect(cols.map(col => [col.phase, ids(col.tasks)])).toEqual([
      ['构思', ['a', 'g']],
      ['制作', ['b', 'c', 'd']],
      ['发布', ['e']],
      ['复盘', ['f']],
    ])
  })

  it('普通事项、做完的、取消的一律不进流水线(它们归协作区 / 看板)', () => {
    const cols = pipelineColumns([
      task({ id: 'topic', stage: '初稿' }),
      plain({ id: 'plain' }),
      task({ id: 'done', stage: '初稿', status: 'done' }),
      task({ id: 'canceled', stage: '初稿', status: 'canceled' }),
    ])
    expect(cols.flatMap(col => ids(col.tasks))).toEqual(['topic'])
  })

  it('同一列里按计划日排(早的在上),没排期的垫底,同一天保持原顺序', () => {
    const cols = pipelineColumns([
      task({ id: 'none', stage: '发布' }),
      task({ id: 'late', stage: '发布', planned_at: '2026-12-03' }),
      task({ id: 'early', stage: '发布', planned_at: '2026-11-30' }),
      task({ id: 'early-2', stage: '发布', planned_at: '2026-11-30' }),
    ])
    expect(ids(cols[2]!.tasks)).toEqual(['early', 'early-2', 'late', 'none'])
  })
})

describe('pipelineToday:今天要发、逾期 —— 只看看板里的日期', () => {
  const today = '2026-11-28'
  const list = [
    task({ id: 'today', stage: '发布', planned_at: '2026-11-28' }),
    task({ id: 'today-by-due', stage: '制作中', due: '2026-11-28' }),
    task({ id: 'overdue', stage: '发布', planned_at: '2026-11-25' }),
    task({ id: 'published', stage: '发布', planned_at: '2026-11-27', published_at: '2026-11-27' }),
    task({ id: 'later', stage: '发布', planned_at: '2026-12-01' }),
    plain({ id: 'plain', planned_at: '2026-11-28' }),
    task({ id: 'done', stage: '发布', planned_at: '2026-11-20', status: 'done' }),
  ]

  it('计划今天发、还没发 → 今天要发;没有计划日时退回 due(同发布月历的读法)', () => {
    expect(ids(pipelineToday(list, today).publishToday)).toEqual(['today', 'today-by-due'])
  })

  it('计划日已过、还没发 → 逾期;已经发了的、以后的、普通事项、做完的都不算', () => {
    expect(ids(pipelineToday(list, today).overdue)).toEqual(['overdue'])
  })

  it('不知道今天是哪天就一条都不算(不猜)', () => {
    expect(pipelineToday(list, undefined)).toEqual({ publishToday: [], overdue: [] })
  })

  it('那一行字:有数说数,两样都是 0 时说一句「今天没有要发的」', () => {
    expect(pipelineTodayLine(pipelineToday(list, today))).toBe('今天要发 2 · 逾期 1')
    expect(pipelineTodayLine({ publishToday: [], overdue: [] })).toBe(PIPELINE_COPY.todayNone)
  })
})

describe('pipelineCardFacts:卡上写什么(没有的不写)', () => {
  const projects = [{ id: 'p-1', name: '回响实验室' }]

  it('账号写名字;段写六段那一个;计划日 / 实际发布日只取日期', () => {
    expect(pipelineCardFacts(task({
      id: 'a', stage: '发布', project_id: 'p-1', planned_at: '2026-11-30T20:00:00+08:00', published_at: '2026-11-30',
    }), projects)).toEqual({ stage: '发布', account: '回响实验室', plannedDay: '2026-11-30', publishedDay: '2026-11-30' })
  })

  it('认不出的账号、没排期、没发布:那几样整个缺席,不编', () => {
    const facts = pipelineCardFacts(task({ id: 'b', project_id: '没这个号' }), projects)
    expect(facts).toEqual({ stage: '灵感' })
  })
})
