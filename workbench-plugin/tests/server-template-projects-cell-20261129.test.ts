// @vitest-environment node
/**
 * 项目区那一格装什么(2026-11-29 自媒体布局第四回合 E:协作区收编)。
 *
 * 模板 JSON 加一个可省字段 `projects_cell`:写 `"timeline"` = 项目区那一格换成「项目时间带」
 * (旧协作区全部功能收进那一格的「展开完整协作区」);不写 = 项目区照旧。接口只加不减,contract 还是 1。
 *
 * 为什么要一个字段,而不是按模板 id 或标题判:
 * - 按 id(非「做产品」就换):重建前那一份运营排布(冻结的夹具,id 也是 ops)和她自己写的模板会被一起换掉;
 * - 按标题(「项目时间带」):标题他能一句话改掉(`layout.titles` 盖在模板标题上),一改名那一格就变回去 ——
 *   显示的字不能当开关。
 * 起步层 ops.json 写了它;做产品那一份没有。界面只认 `/state.template.projects_cell`。
 */
import { describe, expect, it } from 'vitest'
import { contractText, parseLayoutTemplate } from '../src/server/userLayer.ts'
import { templateStateView } from '../src/server/templateStore.ts'
import { PRODUCT_TEMPLATE } from '../src/templates.ts'
import { loadLegacyOpsLayoutTemplate, loadStarterLayoutTemplate } from './helpers/starterLayer.ts'

function layoutJson(patch: Record<string, unknown> = {}): string {
  return JSON.stringify({
    contract: 1,
    id: 'demo',
    portrait: [{ id: 'projects', order: 0, row: 0, basis_pct: 50 }],
    landscape: [{ id: 'projects', order: 0, row: 0, basis_pct: 70, col: 1, width_pct: 36 }],
    ...patch,
  })
}

describe('模板字段 projects_cell', () => {
  it('★ 写 "timeline":解析出来带着它,/state.template 也带着它', async () => {
    const parsed = await parseLayoutTemplate('demo', layoutJson({ projects_cell: 'timeline' }))
    if (!parsed.ok) throw new Error(parsed.view.problem)
    expect(parsed.template.projects_cell).toBe('timeline')
    expect(templateStateView(parsed.template, { hasBackup: false }).projects_cell).toBe('timeline')
  })

  it('不写:没有这一格(项目区照旧)', async () => {
    const parsed = await parseLayoutTemplate('demo', layoutJson())
    if (!parsed.ok) throw new Error(parsed.view.problem)
    expect(parsed.template.projects_cell).toBeUndefined()
    expect('projects_cell' in templateStateView(parsed.template, { hasBackup: false })).toBe(false)
  })

  it('写了认不出的值:那一份模板坏了,说清只认 "timeline"', async () => {
    const parsed = await parseLayoutTemplate('demo', layoutJson({ projects_cell: 'board' }))
    expect(parsed.ok).toBe(false)
    if (!parsed.ok) expect(parsed.view.problem).toContain('"timeline"')
  })

  it('★ 起步层 ops.json 写了 timeline;做产品那一份、重建前那一份运营排布都没有', async () => {
    expect((await loadStarterLayoutTemplate()).projects_cell).toBe('timeline')
    expect(PRODUCT_TEMPLATE.projects_cell).toBeUndefined()
    expect(templateStateView(PRODUCT_TEMPLATE, { hasBackup: false }).projects_cell).toBeUndefined()
    expect((await loadLegacyOpsLayoutTemplate()).projects_cell).toBeUndefined()
  })

  it('契约.md 写明这一格怎么用(派去改用户层的 agent 读的就是它)', () => {
    const text = contractText('/tmp/用户层')
    expect(text).toContain('projects_cell')
    expect(text).toContain('项目时间带')
  })
})
