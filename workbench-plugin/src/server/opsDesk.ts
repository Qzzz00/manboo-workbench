/**
 * 自媒体工作台的小账本(2026-11-29 第三回合):周 / 月目标、AI 工具充值记录、今日待办的手排顺序。
 *
 * 维护者原话整理:「今日待办 + 目标」一格旁边记周目标、月目标;「AI 工具使用成本」手动记账
 * (Codex / Claude / Kimi,记充值时间 + 金额,简单加记录即可);待办可上下拖动排序。
 * 三样都是**她亲手写的、别处没有第二份**的东西,所以落在服务端,不放浏览器 localStorage:
 * 换浏览器、重启、重切模板都不丢(重切模板会重写布局,所以也不放布局里)。
 *
 * 落盘规格同 notes.ts:原子写(tmp + rename)、容错读(写坏了按空的兜底,不抛)、写队列
 * (load → 改 → save 不排队会丢更新)。字段只有这三样,不预留别的位。
 *
 * **第六回合(2026-11-30)「账户余额」**:记账分「充值 / 支出」(`kind`),工具多一项「其他」;落盘 version 1 → 2。
 * 迁移就是**读的时候补默认**:老记录没有 `kind` 一律按充值读;只读不写 —— 文件等下一次写(记一笔、删一笔、改目标、排顺序)
 * 才按 version 2 落盘,每笔带上 `kind`。认不出的 `kind` 那一笔不读进来(不按充值硬算进余额)。
 * `view()` 顺手给余额汇总(`summary`,电脑本机月份;算法在 src/deskBalance.ts,只此一处)。
 *
 * **第七回合(2026-11-30)「魅力值」**:多一档 `fitness`(打卡记录 / 一周计划 / 周目标),落盘 version 2 → 3。
 * 同样读的时候补默认:旧文件没有这一档按空的读(没有记录、一周全是休息、目标空着),不报错、只读不写;
 * 写坏的格各自兜底(认不出的部位那一笔不读、计划里认不出的值当休息、次数不是正整数当没定)。
 * `view()` 顺手带 `fitness.summary`(电脑本机今天;规则在 src/fitnessRules.ts,只此一处)。
 */
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { deskSummaryOf } from '../deskBalance.ts'
import { fitnessSummaryOf } from '../fitnessRules.ts'
import type {
  DeskCostKind, DeskCostRecord, DeskCostTool, DeskView, FitnessGoals, FitnessPart, FitnessPlan, FitnessRecord, FitnessWeekday,
} from '../protocol.ts'
import { DESK_COST_KINDS, DESK_COST_TOOLS, FITNESS_PARTS, FITNESS_WEEKDAYS } from '../protocol.ts'
import { localDayOf } from '../todayTodos.ts'

export function defaultDeskFile(home = process.env.HOME ?? ''): string {
  return `${home}/.dsh/workbench/ops-desk.json`
}

interface FitnessFile {
  records: FitnessRecord[]
  plan: FitnessPlan
  goals: FitnessGoals
}

interface DeskFile {
  version: 3
  goals: { week: string, month: string }
  cost: DeskCostRecord[]
  today_order: string[]
  fitness: FitnessFile
}

/** 一份最多记这么多笔;再多就把最早的挤掉(一个月几笔,够记几十年)。 */
const MAX_RECORDS = 2000
const MAX_ORDER = 500

function emptyPlan(): FitnessPlan {
  return { mon: '', tue: '', wed: '', thu: '', fri: '', sat: '', sun: '' }
}

function emptyFitness(): FitnessFile {
  return { records: [], plan: emptyPlan(), goals: { week_text: '', month_text: '' } }
}

function emptyDesk(): DeskFile {
  return { version: 3, goals: { week: '', month: '' }, cost: [], today_order: [], fitness: emptyFitness() }
}

/** 时长:正整数、不超过一天(1440 分钟)。路由与读文件同一道。 */
export function isFitnessMinutes(raw: unknown): raw is number {
  return typeof raw === 'number' && Number.isInteger(raw) && raw > 0 && raw <= 1440
}

/** 周目标次数:正整数(一周最多 99 次,再多就是写错了)。 */
export function isFitnessWeekCount(raw: unknown): raw is number {
  return typeof raw === 'number' && Number.isInteger(raw) && raw > 0 && raw <= 99
}

export function isFitnessPart(raw: unknown): raw is FitnessPart {
  return (FITNESS_PARTS as readonly unknown[]).includes(raw)
}

/** 读一笔打卡:认得出就给一笔(可选的两格不对就当没填);部位 / 日期认不出 → undefined。 */
function fitnessRecordOf(raw: unknown): FitnessRecord | undefined {
  if (raw === null || typeof raw !== 'object') return undefined
  const one = raw as Record<string, unknown>
  if (typeof one.id !== 'string' || !isFitnessPart(one.part) || typeof one.at !== 'string' || typeof one.created_at !== 'string') return undefined
  return {
    id: one.id, part: one.part, at: one.at, created_at: one.created_at,
    ...(isFitnessMinutes(one.minutes) ? { minutes: one.minutes } : {}),
    ...(typeof one.note === 'string' && one.note !== '' ? { note: one.note.slice(0, 200) } : {}),
  }
}

function fitnessOf(raw: unknown): FitnessFile {
  if (raw === null || typeof raw !== 'object') return emptyFitness()
  const one = raw as Record<string, unknown>
  const plan = emptyPlan()
  const rawPlan = (one.plan ?? {}) as Record<string, unknown>
  for (const day of FITNESS_WEEKDAYS) {
    if (isFitnessPart(rawPlan[day])) plan[day] = rawPlan[day] as FitnessPart
  }
  const rawGoals = (one.goals ?? {}) as Record<string, unknown>
  return {
    records: Array.isArray(one.records) ? one.records.map(fitnessRecordOf).filter((r): r is FitnessRecord => r !== undefined) : [],
    plan,
    goals: {
      ...(isFitnessWeekCount(rawGoals.week_count) ? { week_count: rawGoals.week_count } : {}),
      week_text: typeof rawGoals.week_text === 'string' ? rawGoals.week_text : '',
      month_text: typeof rawGoals.month_text === 'string' ? rawGoals.month_text : '',
    },
  }
}

/** 读一笔:认得出就给一笔带 `kind` 的(老记录没有 `kind` → 充值);认不出(含不认识的 `kind`)→ undefined。 */
function recordOf(raw: unknown): DeskCostRecord | undefined {
  if (raw === null || typeof raw !== 'object') return undefined
  const one = raw as Record<string, unknown>
  const kind = one.kind === undefined ? 'topup' : one.kind
  if (!(DESK_COST_KINDS as readonly unknown[]).includes(kind)) return undefined
  if (typeof one.id !== 'string' || !(DESK_COST_TOOLS as readonly unknown[]).includes(one.tool)) return undefined
  if (typeof one.amount !== 'number' || !Number.isFinite(one.amount) || typeof one.at !== 'string' || typeof one.created_at !== 'string') return undefined
  return { id: one.id, kind: kind as DeskCostKind, tool: one.tool as DeskCostTool, amount: one.amount, at: one.at, created_at: one.created_at }
}

async function loadDesk(file: string): Promise<DeskFile> {
  let text: string
  try { text = await readFile(file, 'utf8') }
  catch { return emptyDesk() }
  try {
    const raw = JSON.parse(text) as Record<string, unknown>
    const goals = (raw.goals ?? {}) as Record<string, unknown>
    return {
      version: 3,
      goals: {
        week: typeof goals.week === 'string' ? goals.week : '',
        month: typeof goals.month === 'string' ? goals.month : '',
      },
      cost: Array.isArray(raw.cost) ? raw.cost.map(recordOf).filter((one): one is DeskCostRecord => one !== undefined) : [],
      today_order: Array.isArray(raw.today_order) ? raw.today_order.filter((one): one is string => typeof one === 'string') : [],
      fitness: fitnessOf(raw.fitness),
    }
  }
  catch {
    return emptyDesk()
  }
}

async function saveDesk(file: string, data: DeskFile): Promise<void> {
  await mkdir(dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`
  await writeFile(tmp, `${JSON.stringify(data, null, 2)}\n`, 'utf8')
  await rename(tmp, file)
}

/** `today` = 电脑本机的今天(`YYYY-MM-DD`):余额汇总按它的月份算,魅力值按它推导。 */
function viewOf(data: DeskFile, today: string): DeskView {
  const fitness = data.fitness
  return {
    goals: { ...data.goals },
    cost: [...data.cost],
    today_order: [...data.today_order],
    summary: deskSummaryOf(data.cost, today.slice(0, 7)),
    fitness: {
      records: [...fitness.records],
      plan: { ...fitness.plan },
      goals: { ...fitness.goals },
      summary: fitnessSummaryOf(fitness, today),
    },
  }
}

export interface DeskService {
  view(): Promise<DeskView>
  /** 只给一样就只改那一样。 */
  setGoals(input: { week?: string, month?: string }): Promise<DeskView['goals']>
  /**
   * 新的一笔放在最前面。参数由路由先校验好(类型 / 工具认得出、金额是正数、日期像 YYYY-MM-DD)。
   * 不给 `kind` = 充值(第三回合的老调用方只记充值)。
   */
  addCost(input: { kind?: DeskCostKind, tool: DeskCostTool, amount: number, at: string }): Promise<DeskCostRecord>
  removeCost(id: string): Promise<boolean>
  /** 整组替换(拖完那一刻的顺序),去重。 */
  setTodayOrder(ids: readonly string[]): Promise<readonly string[]>
  /** 魅力值打一次卡(第七回合)。新的在前;参数由路由先校验好。 */
  addFitness(input: { part: FitnessPart, minutes?: number, note?: string, at: string }): Promise<FitnessRecord>
  removeFitness(id: string): Promise<boolean>
  /** 一周计划:给哪天改哪天(空字符串 = 休息)。 */
  setFitnessPlan(input: Partial<FitnessPlan>): Promise<FitnessPlan>
  /** 周目标:只给一样就只改那一样;`week_count: null` = 不定了。 */
  setFitnessGoals(input: { week_count?: number | null, week_text?: string, month_text?: string }): Promise<FitnessGoals>
}

export function createDeskService(opts: { file: string, newId?: () => string, now?: () => Date }): DeskService {
  let writeQueue: Promise<void> = Promise.resolve()
  function enqueueWrite<T>(task: () => Promise<T>): Promise<T> {
    const result = writeQueue.then(task)
    writeQueue = result.then(() => undefined, () => undefined)
    return result
  }
  const newId = opts.newId ?? (() => `cost-${randomUUID()}`)
  const newFitnessId = opts.newId ?? (() => `fit-${randomUUID()}`)
  const now = opts.now ?? (() => new Date())

  return {
    async view() {
      await writeQueue
      return viewOf(await loadDesk(opts.file), localDayOf(now()))
    },
    setGoals(input) {
      return enqueueWrite(async () => {
        const data = await loadDesk(opts.file)
        if (input.week !== undefined) data.goals.week = input.week
        if (input.month !== undefined) data.goals.month = input.month
        await saveDesk(opts.file, data)
        return { ...data.goals }
      })
    },
    addCost(input) {
      return enqueueWrite(async () => {
        const data = await loadDesk(opts.file)
        const record: DeskCostRecord = { id: newId(), kind: input.kind ?? 'topup', tool: input.tool, amount: input.amount, at: input.at, created_at: now().toISOString() }
        data.cost = [record, ...data.cost].slice(0, MAX_RECORDS)
        await saveDesk(opts.file, data)
        return record
      })
    },
    removeCost(id) {
      return enqueueWrite(async () => {
        const data = await loadDesk(opts.file)
        const kept = data.cost.filter(one => one.id !== id)
        if (kept.length === data.cost.length) return false
        data.cost = kept
        await saveDesk(opts.file, data)
        return true
      })
    },
    setTodayOrder(ids) {
      return enqueueWrite(async () => {
        const data = await loadDesk(opts.file)
        data.today_order = [...new Set(ids)].slice(0, MAX_ORDER)
        await saveDesk(opts.file, data)
        return [...data.today_order]
      })
    },
    addFitness(input) {
      return enqueueWrite(async () => {
        const data = await loadDesk(opts.file)
        const record: FitnessRecord = {
          id: newFitnessId(), part: input.part, at: input.at, created_at: now().toISOString(),
          ...(input.minutes === undefined ? {} : { minutes: input.minutes }),
          ...(input.note === undefined || input.note === '' ? {} : { note: input.note }),
        }
        data.fitness.records = [record, ...data.fitness.records].slice(0, MAX_RECORDS)
        await saveDesk(opts.file, data)
        return record
      })
    },
    removeFitness(id) {
      return enqueueWrite(async () => {
        const data = await loadDesk(opts.file)
        const kept = data.fitness.records.filter(one => one.id !== id)
        if (kept.length === data.fitness.records.length) return false
        data.fitness.records = kept
        await saveDesk(opts.file, data)
        return true
      })
    },
    setFitnessPlan(input) {
      return enqueueWrite(async () => {
        const data = await loadDesk(opts.file)
        for (const day of FITNESS_WEEKDAYS as readonly FitnessWeekday[]) {
          const value = input[day]
          if (value !== undefined) data.fitness.plan[day] = value
        }
        await saveDesk(opts.file, data)
        return { ...data.fitness.plan }
      })
    },
    setFitnessGoals(input) {
      return enqueueWrite(async () => {
        const data = await loadDesk(opts.file)
        const { week_count: _old, ...rest } = data.fitness.goals
        const count = input.week_count === undefined ? data.fitness.goals.week_count : input.week_count ?? undefined
        data.fitness.goals = {
          ...(count === undefined ? {} : { week_count: count }),
          week_text: input.week_text ?? rest.week_text,
          month_text: input.month_text ?? rest.month_text,
        }
        await saveDesk(opts.file, data)
        return { ...data.fitness.goals }
      })
    },
  }
}
