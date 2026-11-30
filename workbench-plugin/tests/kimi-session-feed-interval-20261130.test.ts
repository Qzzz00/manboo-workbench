// @vitest-environment node
/**
 * Kimi 状态延时收紧(2026-11-30 第五回合 ③;维护者真机体感:「干完了还显示在进程中」)。
 *
 * 根因:Kimi 桌面版没有 hook,kimiSessionFeed 定时读 kimi-agent 的两份 JSON,原来默认 60 秒一轮 ——
 * 状态切换最坏晚一分钟,窗口槽与「现在」一行都跟着慢。每一轮只是读两份小 JSON,开销可忽略;
 * 维护者拍板默认降到 10 秒一轮(仍是这一处获准的定时读,别处不得拿它当先例)。
 * 这一份钉:默认间隔常量不回到 60 秒级;不传间隔时,干完 10 秒内就报出来。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { KimiSessionFeedDeps } from '../src/server/kimiSessionFeed.ts'
import { KIMI_POLL_INTERVAL_MS, startKimiSessionFeed } from '../src/server/kimiSessionFeed.ts'

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

const NOW_SEC = 1_795_000_000
const KEY = 'agent:main:main:conversation:6fd4128b-688c-44e9-9194-50a13cc8d783'
const ID = '6fd4128b-688c-44e9-9194-50a13cc8d783'

function deps(store: { statuses: Record<string, unknown>, usage: Record<string, unknown> }): KimiSessionFeedDeps {
  return { readStatuses: async () => ({ ...store.statuses }), readContextUsage: async () => ({ ...store.usage }) }
}

describe('Kimi 扫描间隔', () => {
  it('★ 默认 10 秒一轮;不许回到 60 秒级(验收:干完到「现在」一行变空闲 ≤ 15 秒)', () => {
    expect(KIMI_POLL_INTERVAL_MS).toBe(10_000)
    expect(KIMI_POLL_INTERVAL_MS).toBeLessThanOrEqual(15_000)
  })

  it('★ 不传间隔:在跑 → 干完,10 秒内报出 done', async () => {
    const store = {
      statuses: { [KEY]: 'running' } as Record<string, unknown>,
      usage: { [KEY]: { updatedAt: new Date((NOW_SEC - 60) * 1000).toISOString() } } as Record<string, unknown>,
    }
    const applyEvent = vi.fn()
    const feed = startKimiSessionFeed(deps(store), { applyEvent, now: () => NOW_SEC })
    await vi.advanceTimersByTimeAsync(0)
    expect(applyEvent).toHaveBeenLastCalledWith(expect.objectContaining({ session_id: ID, type: 'running' }))
    store.statuses[KEY] = 'completed'
    store.usage[KEY] = { updatedAt: new Date((NOW_SEC - 5) * 1000).toISOString() }
    await vi.advanceTimersByTimeAsync(KIMI_POLL_INTERVAL_MS)
    expect(applyEvent).toHaveBeenLastCalledWith(expect.objectContaining({ session_id: ID, type: 'done' }))
    feed.stop()
  })
})
