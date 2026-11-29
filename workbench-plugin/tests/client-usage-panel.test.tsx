/**
 * 「消耗数据」那一格的面板 —— 2026-11-29 起这一份只剩 `formatTokens`。
 *
 * 2026-10-03 起自媒体模板的消耗数据是运营同学那一版(用户层起步层 `小组件/usage`),这份用例当年守的是她那一版。
 * 2026-11-29 第二回合,维护者点名「消耗数据、余额 / 额度也要是产品布局的样子」:起步层撤掉了那份小组件,
 * 自媒体模板与做产品看的是同一个 `UsagePanel.tsx`(见 client-usage-by-template)。守她那一版的用例随小组件一起撤了
 * (原文在 git 历史里:本文件 2026-11-28 及以前的版本)。
 *
 * 留下的是本体那一个量级收整 `formatTokens` —— 用户层小组件照样能从本体拿它(契约里 usage 那一组导出没变)。
 */
import { describe, expect, it } from 'vitest'
import { formatTokens } from '../src/client/UsagePanel.tsx'

describe('formatTokens(本体那一个;用户层小组件也从这里拿)', () => {
  it('按 B / M / K 收整,个位数直接写', () => {
    expect(formatTokens(6_600_000_000)).toBe('6.6B')
    expect(formatTokens(700_000_000)).toBe('700.0M')
    expect(formatTokens(1_200)).toBe('1.2K')
    expect(formatTokens(7)).toBe('7')
  })
})
