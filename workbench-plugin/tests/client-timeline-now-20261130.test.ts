/**
 * 「现在」一行第五回合(2026-11-30):Codex 与 Claude 从「读不到」变成真实三态(空闲 / 在干活 / 在等他)。
 *
 * - 三态口径:做完了(done)、被停下(interrupted)都是空闲 —— 维护者要的是「状态对」,不要第四种字;真出错才写「出错了」;
 * - 在做的事读不到时退回会话标题(Codex 新库只有标题级元数据,不读正文);
 * - Claude 自报(`/state.activity_external`):在干活写它报的那句 + 几分钟;在等你给红点、写它等的是什么(点开只看这句,
 *   不给答的入口 —— 单向自报,答不了就不假装能答);做完 / 空闲 → 空闲;**超过 3 分钟没新心跳 → 读不到**(不假装还在跑);
 * - 本机看得见的会话照旧为准(它在等你时带着「等你确认」的键)。
 */
import { describe, expect, it } from 'vitest'
import type { ActivityExternalView, AgentView, SessionView } from '../src/protocol.ts'
import { TIMELINE_COPY, nowCells } from '../src/client/timelineModel.ts'

const NOW = Math.floor(new Date(2026, 10, 30, 11, 0).getTime() / 1000)
const iso = (sec: number): string => new Date(sec * 1000).toISOString()

function session(agent: string, id: string, over: Partial<SessionView> = {}): SessionView {
  return { agent, session_id: id, project: '工作台修复', status: 'running', elapsed_sec: 0, unread: false, updated_at: iso(NOW), ...over } as SessionView
}
function agent(id: string, over: Partial<AgentView> = {}): AgentView {
  return { id, connected: true, online: true, running: 0, waiting: 0, ...over } as AgentView
}
function external(over: Partial<ActivityExternalView> & { state: ActivityExternalView['state'] }): ActivityExternalView {
  return { source: 'claude', at: NOW - 30, since: NOW - 12 * 60, stale: false, ...over }
}
const AGENTS = [agent('kimi'), agent('codex'), agent('claude', { connected: false, online: false })]
const cellOf = (cells: ReturnType<typeof nowCells>, source: string) => cells.find(one => one.source === source)

describe('三态口径', () => {
  it('★ 做完了 / 被停下 → 空闲;真出错才写「出错了」', () => {
    const cells = nowCells([
      session('kimi', 'k-1', { status: 'done', unread: true }),
      session('codex', 'c-1', { status: 'error', reason: 'interrupted' }),
      session('claude', 's-1', { status: 'error' }),
    ], new Set(), { agents: [agent('kimi'), agent('codex'), agent('claude')], nowSec: NOW })
    expect(cells.slice(0, 3).map(one => one.text)).toEqual(['空闲', '空闲', '出错了'])
  })

  it('★ 在做的事读不到 → 退回会话标题(Codex 新库只有标题级元数据)', () => {
    const cells = nowCells([session('codex', 'c-2', { elapsed_sec: 7 * 60, title: '修时间带' })], new Set(), { agents: AGENTS, nowSec: NOW })
    expect(cellOf(cells, 'codex')?.text).toBe('修时间带 7分钟')
  })
})

describe('Claude 自报', () => {
  it('★ 在干活:写它报的那句 + 从开工算起几分钟(agents 里 Claude 没接上也一样)', () => {
    const cells = nowCells([], new Set(), { agents: AGENTS, external: [external({ state: 'working', activity: '写第五回合用例' })], nowSec: NOW })
    expect(cellOf(cells, 'claude')).toMatchObject({ text: '写第五回合用例 12分钟', waiting: false })
  })

  it('★ 超过 3 分钟没新心跳:读不到(不假装还在跑),悬停说明是心跳断了', () => {
    const cells = nowCells([], new Set(), { agents: AGENTS, external: [external({ state: 'working', activity: '跑整包', at: NOW - 181, stale: true })], nowSec: NOW })
    expect(cellOf(cells, 'claude')).toMatchObject({ text: TIMELINE_COPY.unread, waiting: false, tip: TIMELINE_COPY.staleTip })
  })

  it('★ 在等你:红点 + 它等的是什么;点开只看这句(report),没有「等你确认」的键', () => {
    const cells = nowCells([], new Set(), { agents: AGENTS, external: [external({ state: 'waiting', activity: '要不要放开局域网免令牌' })], nowSec: NOW })
    const claude = cellOf(cells, 'claude')
    expect(claude).toMatchObject({ text: '在等你:要不要放开局域网免令…', waiting: true, report: '要不要放开局域网免令牌', external: true })
    expect(claude?.askKey).toBeUndefined()
  })

  it('做完 / 空闲 → 空闲;没自报过、本机也读不到 → 读不到(照旧)', () => {
    for (const state of ['done', 'idle'] as const) {
      expect(cellOf(nowCells([], new Set(), { agents: AGENTS, external: [external({ state })], nowSec: NOW }), 'claude')?.text, state).toBe('空闲')
    }
    expect(cellOf(nowCells([], new Set(), { agents: AGENTS, external: [], nowSec: NOW }), 'claude')?.text).toBe(TIMELINE_COPY.unread)
  })

  it('本机看得见的会话在等你:以它为准(带「等你确认」的键);自报在干活排在后面', () => {
    const cells = nowCells(
      [session('claude', 's-9', { status: 'waiting', ask: { kind: 'choose', question: '选哪个', since: iso(NOW), by: 'rules' } })],
      new Set(['session:claude/s-9']),
      { agents: [agent('claude', { waiting: 1 })], external: [external({ state: 'working', activity: '写代码' })], nowSec: NOW },
    )
    expect(cellOf(cells, 'claude')).toMatchObject({ text: '在等你选', waiting: true, askKey: 'session:claude/s-9' })
  })
})
