/**
 * 会话活跃台账(2026-11-29 自媒体布局第四回合 A + D:协作区收编 + 项目时间带)。
 *
 * 维护者:一个人 + 多个 AI 工具,一个项目同时用 Kimi / Codex / Claude 分工;要看「各家此刻在干什么、
 * 今天为这个项目干了多久」。会话状态机(sessions.ts)只在内存,重启即丢 —— 这里落一份**按天的追加写 JSONL**
 * (`<dir>/YYYY-MM-DD.jsonl`,本机日期;一段记在它开始那一天的文件里):
 *
 *   {t:'start', key, source, session_id, project, at, activity?}   进入「在干活」(running)
 *   {t:'still', key, at, activity?}                                  干活期间每 5 分钟一次心跳
 *   {t:'end',   key, at, activity?}                                  退出「在干活」
 *   {t:'manual', key, source, project, start, end, activity}         窗口型来源(ima)手动补一笔
 *
 * 时刻都是**本机观察到的**(Unix 秒),不追求模型内部精确开工时间。没写 end 的那段(进程中途没了)
 * 折叠时收在最后一次观察到的时刻(最后一条 still / start),不编时长;此刻还在干活的画到「现在」。
 * source 是开放的字符串(claude / codex / kimi / ima …),以后接 Gemini 不用改结构。
 *
 * 只记**他在 Claude / Codex / Kimi 窗口里敲的会话**(需求规格 A;来源表 {@link ACTIVITY_SESSION_SOURCES}):
 * 事务官自己的会话(dsh)不是「各家在干什么」;工作台自检起的会话(selfcheck)舞台、会话列表、「执行」都不数,这里也不数。
 */
import { appendFile, mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { SessionRecord, SessionStore } from './sessions.ts'
import { isHisSession } from '../running.ts'
import { localDayOf } from '../todayTodos.ts'

/** 干活期间多久记一次心跳(秒)。 */
export const ACTIVITY_BEAT_SEC = 5 * 60
/** 手动补一笔认的来源(窗口型、没有会话记录文件的那几家)。 */
export const ACTIVITY_MANUAL_SOURCES = ['ima'] as const
/** 自动进账的来源(有会话记录文件的那几家)。Gemini 本期不接;以后接往这里加一个字,结构不动。 */
export const ACTIVITY_SESSION_SOURCES: readonly string[] = ['claude', 'codex', 'kimi']

function tracked(record: SessionRecord): boolean {
  return ACTIVITY_SESSION_SOURCES.includes(record.agent) && isHisSession(record)
}

export interface ActivitySegment {
  key: string
  source: string
  session_id?: string
  project: string
  /** Unix 秒。 */
  start: number
  end: number
  /** 此刻还在干活(end = 现在)。 */
  ongoing: boolean
  /** 「在做的事」一句(沿用会话 activity 的人话)。 */
  activity?: string
  /** 手动补的(如实原则:与自动段分得开)。 */
  manual?: true
}

type LedgerLine =
  | { t: 'start', key: string, source: string, session_id: string, project: string, at: number, activity?: string }
  | { t: 'still' | 'end', key: string, at: number, activity?: string }
  | { t: 'manual', key: string, source: string, project: string, start: number, end: number, activity: string }

/** 一天的行 → 段(纯函数)。`openKeys` = 此刻还开着的段(画到 nowSec)。认不出的行跳过。 */
export function foldSegments(lines: readonly string[], nowSec: number, openKeys: ReadonlySet<string>): ActivitySegment[] {
  const byKey = new Map<string, ActivitySegment & { closed: boolean }>()
  for (const text of lines) {
    let line: LedgerLine
    try { line = JSON.parse(text) as LedgerLine }
    catch { continue }
    if (line === null || typeof line !== 'object' || typeof line.key !== 'string') continue
    if (line.t === 'manual') {
      if (typeof line.start !== 'number' || typeof line.end !== 'number') continue
      byKey.set(line.key, { key: line.key, source: line.source, project: line.project, start: line.start, end: line.end, ongoing: false, activity: line.activity, manual: true, closed: true })
      continue
    }
    if (line.t === 'start') {
      byKey.set(line.key, {
        key: line.key, source: line.source, session_id: line.session_id, project: line.project, start: line.at, end: line.at,
        ongoing: false, ...(line.activity === undefined ? {} : { activity: line.activity }), closed: false,
      })
      continue
    }
    const seg = byKey.get(line.key)
    if (seg === undefined || seg.closed || (line.t !== 'still' && line.t !== 'end')) continue
    seg.end = Math.max(seg.end, line.at)
    if (line.activity !== undefined) seg.activity = line.activity
    if (line.t === 'end') seg.closed = true
  }
  return [...byKey.values()]
    .map(({ closed, ...seg }) => (!closed && openKeys.has(seg.key) ? { ...seg, end: Math.max(seg.end, nowSec), ongoing: true } : seg))
    .sort((a, b) => a.start - b.start)
}

export interface ActivityLedger {
  /** 会话表变了 / 每一拍:进出「在干活」记开始 / 结束,干活期间到点记心跳。不抛,写盘排队。 */
  observe(store: SessionStore, nowSec: number): void
  /** 手动补一笔(窗口型来源)。 */
  addManual(input: { source: string, project: string, start: number, end: number, activity: string }): Promise<ActivitySegment>
  /** 某一天(本机日期 YYYY-MM-DD)的段,按开始时刻排。 */
  day(date: string, nowSec: number): Promise<ActivitySegment[]>
  /**
   * 此刻还开着的段(不分哪一天开的;end = nowSec,带最新那句在做的事)。「现在」一行用(2026-11-30 v7 首验):
   * 挂在事项上的会话只从执行对账那一路进 `/state.sessions`,对账核不到来源时那条整条看不见,`agents` 的数却还在 ——
   * 台账跟的是会话表本身,这里给得出它此刻在做什么。只在内存里(重启后等会话表重新报上来再有)。
   */
  current(nowSec: number): ActivitySegment[]
  /** 有台账的那几天(新的在前)。 */
  days(): Promise<string[]>
  /** 等排着的写盘落完(用例与收尾用)。 */
  flush(): Promise<void>
}

export function createActivityLedger(opts: { dir: string }): ActivityLedger {
  /** 此刻开着的段:会话键 → 段键、记在哪一天、最后一次写到几点,外加「现在」一行要的那几格(哪家、哪条、项目、几点开的、最新那句)。 */
  const open = new Map<string, { key: string, day: string, lastAt: number, source: string, session_id: string, project: string, start: number, activity?: string }>()
  let queue: Promise<void> = Promise.resolve()
  const fileOf = (day: string): string => join(opts.dir, `${day}.jsonl`)
  const write = (day: string, line: LedgerLine): void => {
    queue = queue.then(async () => {
      await mkdir(opts.dir, { recursive: true })
      await appendFile(fileOf(day), `${JSON.stringify(line)}\n`, 'utf8')
    }).catch(() => undefined)
  }
  const dayOf = (sec: number): string => localDayOf(new Date(sec * 1000))

  return {
    observe(store, nowSec) {
      const records = Object.values(store).filter(tracked)
      for (const record of records) {
        const sessionKey = `${record.agent}:${record.session_id}`
        const current = open.get(sessionKey)
        const activity = record.activity?.line
        if (record.status === 'running') {
          if (current === undefined) {
            const at = Math.min(record.status_since, nowSec)
            const key = `${sessionKey}:${at}`
            const day = dayOf(at)
            open.set(sessionKey, {
              key, day, lastAt: at, source: record.agent, session_id: record.session_id, project: record.project, start: at,
              ...(activity === undefined ? {} : { activity }),
            })
            write(day, { t: 'start', key, source: record.agent, session_id: record.session_id, project: record.project, at, ...(activity === undefined ? {} : { activity }) })
          }
          else {
            // 最新那句随时跟上(「现在」一行读它);落盘仍按 5 分钟一拍的心跳。
            if (activity !== undefined) current.activity = activity
            if (nowSec - current.lastAt >= ACTIVITY_BEAT_SEC) {
              current.lastAt = nowSec
              write(current.day, { t: 'still', key: current.key, at: nowSec, ...(activity === undefined ? {} : { activity }) })
            }
          }
          continue
        }
        if (current !== undefined) {
          open.delete(sessionKey)
          const at = Math.max(current.lastAt, Math.min(record.status_since, nowSec))
          write(current.day, { t: 'end', key: current.key, at, ...(activity === undefined ? {} : { activity }) })
        }
      }
      // 会话表里整条没了(被收掉)的,当场收尾。
      const alive = new Set(records.map(record => `${record.agent}:${record.session_id}`))
      for (const [sessionKey, current] of open) {
        if (alive.has(sessionKey)) continue
        open.delete(sessionKey)
        write(current.day, { t: 'end', key: current.key, at: Math.max(current.lastAt, nowSec) })
      }
    },
    async addManual(input) {
      const key = `manual:${input.source}:${input.start}:${Math.random().toString(36).slice(2, 8)}`
      write(dayOf(input.start), { t: 'manual', key, source: input.source, project: input.project, start: input.start, end: input.end, activity: input.activity })
      await queue
      return { key, source: input.source, project: input.project, start: input.start, end: input.end, ongoing: false, activity: input.activity, manual: true }
    },
    async day(date, nowSec) {
      await queue
      let text = ''
      try { text = await readFile(fileOf(date), 'utf8') }
      catch { return [] }
      return foldSegments(text.split('\n').filter(line => line.trim() !== ''), nowSec, new Set([...open.values()].map(one => one.key)))
    },
    current(nowSec) {
      return [...open.values()].map(one => ({
        key: one.key, source: one.source, session_id: one.session_id, project: one.project,
        start: one.start, end: Math.max(one.lastAt, nowSec), ongoing: true,
        ...(one.activity === undefined ? {} : { activity: one.activity }),
      }))
    },
    async days() {
      await queue
      const { readdir } = await import('node:fs/promises')
      try {
        return (await readdir(opts.dir)).filter(name => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(name)).map(name => name.slice(0, 10)).sort().reverse()
      }
      catch { return [] }
    },
    async flush() { await queue },
  }
}
