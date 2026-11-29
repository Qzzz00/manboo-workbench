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
 */
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { DeskCostRecord, DeskCostTool, DeskView } from '../protocol.ts'
import { DESK_COST_TOOLS } from '../protocol.ts'

export function defaultDeskFile(home = process.env.HOME ?? ''): string {
  return `${home}/.dsh/workbench/ops-desk.json`
}

interface DeskFile {
  version: 1
  goals: { week: string, month: string }
  cost: DeskCostRecord[]
  today_order: string[]
}

/** 一份最多记这么多笔;再多就把最早的挤掉(一个月几笔,够记几十年)。 */
const MAX_RECORDS = 2000
const MAX_ORDER = 500

function emptyDesk(): DeskFile {
  return { version: 1, goals: { week: '', month: '' }, cost: [], today_order: [] }
}

function isRecord(raw: unknown): raw is DeskCostRecord {
  if (raw === null || typeof raw !== 'object') return false
  const one = raw as Record<string, unknown>
  return typeof one.id === 'string' && (DESK_COST_TOOLS as readonly unknown[]).includes(one.tool)
    && typeof one.amount === 'number' && Number.isFinite(one.amount) && typeof one.at === 'string'
    && typeof one.created_at === 'string'
}

async function loadDesk(file: string): Promise<DeskFile> {
  let text: string
  try { text = await readFile(file, 'utf8') }
  catch { return emptyDesk() }
  try {
    const raw = JSON.parse(text) as Record<string, unknown>
    const goals = (raw.goals ?? {}) as Record<string, unknown>
    return {
      version: 1,
      goals: {
        week: typeof goals.week === 'string' ? goals.week : '',
        month: typeof goals.month === 'string' ? goals.month : '',
      },
      cost: Array.isArray(raw.cost) ? raw.cost.filter(isRecord) : [],
      today_order: Array.isArray(raw.today_order) ? raw.today_order.filter((one): one is string => typeof one === 'string') : [],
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

function viewOf(data: DeskFile): DeskView {
  return { goals: { ...data.goals }, cost: [...data.cost], today_order: [...data.today_order] }
}

export interface DeskService {
  view(): Promise<DeskView>
  /** 只给一样就只改那一样。 */
  setGoals(input: { week?: string, month?: string }): Promise<DeskView['goals']>
  /** 新的一笔放在最前面。参数由路由先校验好(工具认得出、金额是正数、日期像 YYYY-MM-DD)。 */
  addCost(input: { tool: DeskCostTool, amount: number, at: string }): Promise<DeskCostRecord>
  removeCost(id: string): Promise<boolean>
  /** 整组替换(拖完那一刻的顺序),去重。 */
  setTodayOrder(ids: readonly string[]): Promise<readonly string[]>
}

export function createDeskService(opts: { file: string, newId?: () => string, now?: () => Date }): DeskService {
  let writeQueue: Promise<void> = Promise.resolve()
  function enqueueWrite<T>(task: () => Promise<T>): Promise<T> {
    const result = writeQueue.then(task)
    writeQueue = result.then(() => undefined, () => undefined)
    return result
  }
  const newId = opts.newId ?? (() => `cost-${randomUUID()}`)
  const now = opts.now ?? (() => new Date())

  return {
    async view() {
      await writeQueue
      return viewOf(await loadDesk(opts.file))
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
        const record: DeskCostRecord = { id: newId(), tool: input.tool, amount: input.amount, at: input.at, created_at: now().toISOString() }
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
  }
}
