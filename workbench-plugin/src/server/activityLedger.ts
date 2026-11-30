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
 *
 * **外部自报**(2026-11-30 第五回合 ②,`POST /activity/external`):Claude 在 Claude 桌面 App 的沙盒虚拟机里干活,
 * 会话文件读不到,由它自己报 working / waiting / done / idle。working 开一段(start 行带 `external: true`,与手动补的、
 * 自动观察的分得开),再报 working 是心跳(still 行);别的状态收段(end 行)。每一次自报另记一条
 * `{t:'state', source, state, at, activity?, project?}`(折段时跳过),重启后据此读回「它最后报的是什么」。
 * **失联**:在干活却超过 {@link ACTIVITY_EXTERNAL_STALE_SEC} 秒没新心跳 → 那段不再算开着(画到最后一跳为止),
 * 「现在」一行写「读不到」;等人(waiting)本来就不会再跳,只在超过 12 小时后才算失联。
 */
import { appendFile, mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { ActivityExternalView } from '../protocol.ts'
import type { SessionRecord, SessionStore } from './sessions.ts'
import { UNKNOWN_PROJECT } from './sessions.ts'
import { isHisSession } from '../running.ts'
import { localDayOf } from '../todayTodos.ts'

/** 干活期间多久记一次心跳(秒)。 */
export const ACTIVITY_BEAT_SEC = 5 * 60
/** 手动补一笔认的来源(窗口型、没有会话记录文件的那几家)。 */
export const ACTIVITY_MANUAL_SOURCES = ['ima'] as const
/** 自动进账的来源(有会话记录文件的那几家)。Gemini 本期不接;以后接往这里加一个字,结构不动。 */
export const ACTIVITY_SESSION_SOURCES: readonly string[] = ['claude', 'codex', 'kimi']

/** 外部自报认的来源(会话文件读不到、由它自己报的那几家)。 */
export const ACTIVITY_EXTERNAL_SOURCES = ['claude'] as const
/** 外部自报的四态。 */
export const ACTIVITY_EXTERNAL_STATES = ['working', 'waiting', 'done', 'idle'] as const
/** 在干活却这么久(秒)没新心跳 → 失联(读不到),那段画到最后一跳。 */
export const ACTIVITY_EXTERNAL_STALE_SEC = 3 * 60
/** 停着等人超过这么久(秒)→ 也算失联(那边多半已经关了,红点不该一直亮着)。 */
export const ACTIVITY_EXTERNAL_WAIT_MAX_SEC = 12 * 3600

function tracked(record: SessionRecord): boolean {
  return ACTIVITY_SESSION_SOURCES.includes(record.agent) && isHisSession(record)
}

/** 一家外部自报此刻的样子(内存里;重启从当天台账的 state 行读回)。 */
interface ExternalEntry {
  state: ActivityExternalView['state']
  activity?: string
  project?: string
  /** 最后一跳。 */
  at: number
  since: number
  /** 在干活时开着的那一段:段键、记在哪一天的账里。 */
  key?: string
  day?: string
}

function externalStale(entry: ExternalEntry, nowSec: number): boolean {
  if (entry.state === 'working') return nowSec - entry.at > ACTIVITY_EXTERNAL_STALE_SEC
  if (entry.state === 'waiting') return nowSec - entry.at > ACTIVITY_EXTERNAL_WAIT_MAX_SEC
  return false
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
  /** 外部自报的(它自己 curl 报上来的,不是工作台观察到的)。 */
  external?: true
}

type LedgerLine =
  | { t: 'start', key: string, source: string, session_id?: string, project: string, at: number, activity?: string, external?: true }
  | { t: 'still' | 'end', key: string, at: number, activity?: string }
  | { t: 'manual', key: string, source: string, project: string, start: number, end: number, activity: string }
  | { t: 'state', source: string, state: ActivityExternalView['state'], at: number, activity?: string, project?: string }

/** 一天的行 → 段(纯函数)。`openKeys` = 此刻还开着的段(画到 nowSec)。认不出的行跳过。 */
export function foldSegments(lines: readonly string[], nowSec: number, openKeys: ReadonlySet<string>): ActivitySegment[] {
  const byKey = new Map<string, ActivitySegment & { closed: boolean }>()
  for (const text of lines) {
    let line: LedgerLine
    try { line = JSON.parse(text) as LedgerLine }
    catch { continue }
    // 自报状态那一行不是段(重启读回最后状态用),折段时跳过。
    if (line === null || typeof line !== 'object' || line.t === 'state' || typeof line.key !== 'string') continue
    if (line.t === 'manual') {
      if (typeof line.start !== 'number' || typeof line.end !== 'number') continue
      byKey.set(line.key, { key: line.key, source: line.source, project: line.project, start: line.start, end: line.end, ongoing: false, activity: line.activity, manual: true, closed: true })
      continue
    }
    if (line.t === 'start') {
      byKey.set(line.key, {
        key: line.key, source: line.source, ...(line.session_id === undefined ? {} : { session_id: line.session_id }),
        project: line.project, start: line.at, end: line.at,
        ongoing: false, ...(line.activity === undefined ? {} : { activity: line.activity }),
        ...(line.external === true ? { external: true as const } : {}), closed: false,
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
  /**
   * 外部自报一次(2026-11-30 第五回合 ②):working 开段 / 心跳,waiting · done · idle 收段;回此刻那一家的样子。
   * 调用方负责校验来源与状态(白名单在 http.ts 路由里)。
   */
  external(input: { source: string, state: ActivityExternalView['state'], activity?: string, project?: string }, nowSec: number): ActivityExternalView
  /** 外部自报的那几家此刻什么状态(含是否失联)。 */
  externalNow(nowSec: number): ActivityExternalView[]
  /** 起服务时从当天的台账读回外部自报的最后状态(已经有新自报的那家不覆盖)。 */
  restore(nowSec: number): Promise<void>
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
  /** 外部自报那几家此刻的样子。 */
  const externals = new Map<string, ExternalEntry>()
  const viewOf = (source: string, entry: ExternalEntry, nowSec: number): ActivityExternalView => ({
    source, state: entry.state,
    ...(entry.activity === undefined ? {} : { activity: entry.activity }),
    ...(entry.project === undefined ? {} : { project: entry.project }),
    at: entry.at, since: entry.since, stale: externalStale(entry, nowSec),
  })
  /** 此刻还开着的段键:会话那几家的 + 外部自报里在干活、没失联的。 */
  const openKeysAt = (nowSec: number): Set<string> => {
    const keys = new Set([...open.values()].map(one => one.key))
    for (const entry of externals.values()) {
      if (entry.state === 'working' && entry.key !== undefined && !externalStale(entry, nowSec)) keys.add(entry.key)
    }
    return keys
  }

  return {
    observe(store, nowSec) {
      const records = Object.values(store).filter(tracked)
      for (const record of records) {
        const sessionKey = `${record.agent}:${record.session_id}`
        const current = open.get(sessionKey)
        // 在做的事读不到时退回会话标题(Codex 新库只有标题级元数据;2026-11-30 第五回合)。
        const activity = record.activity?.line ?? record.title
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
      return foldSegments(text.split('\n').filter(line => line.trim() !== ''), nowSec, openKeysAt(nowSec))
    },
    external(input, nowSec) {
      const { source, state } = input
      const activity = input.activity?.trim() === '' ? undefined : input.activity?.trim()
      const project = input.project?.trim() === '' ? undefined : input.project?.trim()
      const prev = externals.get(source)
      write(dayOf(nowSec), {
        t: 'state', source, state, at: nowSec,
        ...(activity === undefined ? {} : { activity }), ...(project === undefined ? {} : { project }),
      })
      const prevOpen = prev !== undefined && prev.state === 'working' && prev.key !== undefined && prev.day !== undefined
        ? { key: prev.key, day: prev.day, stale: externalStale(prev, nowSec) }
        : undefined
      if (state === 'working' && prev !== undefined && prevOpen !== undefined && !prevOpen.stale) {
        // 心跳:同一段,最新那句跟上。
        write(prevOpen.day, { t: 'still', key: prevOpen.key, at: nowSec, ...(activity === undefined ? {} : { activity }) })
        const next: ExternalEntry = {
          ...prev, at: nowSec,
          ...(activity === undefined ? {} : { activity }), ...(project === undefined ? {} : { project }),
        }
        externals.set(source, next)
        return viewOf(source, next, nowSec)
      }
      // 上一段还开着:失联的收在最后一跳,没失联的收在这一刻。收段那一行不带这一句(那是新状态的话,不是这段在做的事)。
      if (prevOpen !== undefined && prev !== undefined) write(prevOpen.day, { t: 'end', key: prevOpen.key, at: prevOpen.stale ? prev.at : nowSec })
      if (state === 'working') {
        const key = `ext:${source}:${nowSec}`
        const day = dayOf(nowSec)
        const segmentProject = project ?? prev?.project ?? UNKNOWN_PROJECT
        write(day, { t: 'start', key, source, project: segmentProject, at: nowSec, ...(activity === undefined ? {} : { activity }), external: true })
        const next: ExternalEntry = {
          state, at: nowSec, since: nowSec, key, day,
          ...(activity === undefined ? {} : { activity }), project: segmentProject,
        }
        externals.set(source, next)
        return viewOf(source, next, nowSec)
      }
      const keepProject = project ?? prev?.project
      const next: ExternalEntry = {
        state, at: nowSec, since: prev !== undefined && prev.state === state ? prev.since : nowSec,
        ...(activity === undefined ? {} : { activity }), ...(keepProject === undefined ? {} : { project: keepProject }),
      }
      externals.set(source, next)
      return viewOf(source, next, nowSec)
    },
    externalNow(nowSec) {
      return [...externals.entries()].map(([source, entry]) => viewOf(source, entry, nowSec))
    },
    async restore(nowSec) {
      await queue
      let text = ''
      try { text = await readFile(fileOf(dayOf(nowSec)), 'utf8') }
      catch { return }
      const last = new Map<string, { state: ActivityExternalView['state'], at: number, since: number, activity?: string, project?: string }>()
      const openSeg = new Map<string, { source: string, key: string, at: number, start: number }>()
      for (const raw of text.split('\n')) {
        if (raw.trim() === '') continue
        let line: LedgerLine
        try { line = JSON.parse(raw) as LedgerLine }
        catch { continue }
        if (line === null || typeof line !== 'object') continue
        if (line.t === 'state' && typeof line.source === 'string' && typeof line.at === 'number') {
          const before = last.get(line.source)
          last.set(line.source, {
            state: line.state, at: line.at, since: before !== undefined && before.state === line.state ? before.since : line.at,
            ...(line.activity === undefined ? {} : { activity: line.activity }), ...(line.project === undefined ? {} : { project: line.project }),
          })
          continue
        }
        if (line.t === 'start' && line.external === true) { openSeg.set(line.key, { source: line.source, key: line.key, at: line.at, start: line.at }); continue }
        if ((line.t === 'still' || line.t === 'end') && openSeg.has(line.key)) {
          if (line.t === 'end') openSeg.delete(line.key)
          else (openSeg.get(line.key) as { at: number }).at = Math.max((openSeg.get(line.key) as { at: number }).at, line.at)
        }
      }
      const day = dayOf(nowSec)
      for (const [source, state] of last) {
        if (externals.has(source)) continue
        const seg = state.state === 'working' ? [...openSeg.values()].filter(one => one.source === source).at(-1) : undefined
        externals.set(source, {
          state: state.state,
          at: seg === undefined ? state.at : Math.max(seg.at, state.at),
          since: seg === undefined ? state.since : seg.start,
          ...(state.activity === undefined ? {} : { activity: state.activity }),
          ...(state.project === undefined ? {} : { project: state.project }),
          ...(seg === undefined ? {} : { key: seg.key, day }),
        })
      }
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
