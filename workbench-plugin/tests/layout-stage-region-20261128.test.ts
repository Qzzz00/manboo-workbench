/**
 * 横屏中间大区可以归一格模板声明的模块(`region: 'stage'`,2026-11-28 自媒体布局重建)。
 *
 * 维护者拍板的边界:**只加不减**。做产品模板的排布里没有任何一格带 `stage`,
 * 它走的每一个纯函数结果必须与改动前逐字相同(最后一组钉这个)。
 * 自媒体模板用它把「内容流水线」放进中间大区,窗口槽改成按需切换。
 */
import { describe, expect, it } from 'vitest'
import type { LayoutModule, WorkbenchLayout } from '../src/protocol.ts'
import { LANDSCAPE_MODULE_REGIONS, LANDSCAPE_REGIONS, LAYOUT_MODULE_IDS } from '../src/protocol.ts'
import { DEFAULT_MODULE_TITLES, PRODUCT_TEMPLATE } from '../src/templates.ts'
import {
  DEFAULT_LANDSCAPE_MODULES, canMoveLandscape, landscapeArrangement, landscapeStageModuleId,
  moveLandscapeModule, reorderWidget, swapModules, toggleHidden,
} from '../src/client/layout.ts'
import { addMissingTemplateModules, TEMPLATE_ADDED_MODULE_IDS } from '../src/server/templateStore.ts'
import { contractText, parseLayoutTemplate } from '../src/server/userLayer.ts'

function landscapeLayout(modules: LayoutModule[]): WorkbenchLayout {
  return { modules: [], butler: { corner: 'br', min: false }, landscape: { modules } }
}

const OPS_LIKE: LayoutModule[] = [
  { id: 'slot', order: 0, basis_pct: 70, row: 0, col: 0, width_pct: 64 },
  { id: 'pipeline', order: 1, basis_pct: 70, row: 0, col: 0, width_pct: 64, region: 'stage' },
  { id: 'projects', order: 2, basis_pct: 70, row: 0, col: 1, width_pct: 36, hidden: true },
  { id: 'review', order: 3, basis_pct: 30, row: 0, col: 1, region: 'side', side_pct: 60 },
  { id: 'publish', order: 4, basis_pct: 30, row: 0, col: 1, region: 'side', side_pct: 40 },
  { id: 'notes', order: 5, basis_pct: 26, row: 1, width_pct: 40, region: 'deck' },
  { id: 'files', order: 6, basis_pct: 26, row: 1, width_pct: 60, region: 'deck' },
]

describe('协议:pipeline 进白名单,stage 是只给存档用的第三个区域', () => {
  it('pipeline 是合法模块 id,有默认标题「内容流水线」', () => {
    expect(LAYOUT_MODULE_IDS as readonly string[]).toContain('pipeline')
    expect(DEFAULT_MODULE_TITLES.pipeline).toBe('内容流水线')
  })

  it('存档里的 region 认三种;「挪区」动作(电话 / 一句话改布局)仍只认 side / deck', () => {
    expect([...LANDSCAPE_MODULE_REGIONS]).toEqual(['deck', 'side', 'stage'])
    expect([...LANDSCAPE_REGIONS]).toEqual(['deck', 'side'])
  })
})

describe('client/layout.ts:stage 那一格', () => {
  it('landscapeArrangement 把 stage 那一格单拎出来,不混进右侧栏或底部一排', () => {
    const got = landscapeArrangement(landscapeLayout(OPS_LIKE))
    expect(got.stage.map(m => m.id)).toEqual(['pipeline'])
    expect(got.side.map(m => m.id)).toEqual(['projects', 'review', 'publish'])
    expect(got.deck.map(m => m.id)).toEqual(['notes', 'files'])
  })

  it('landscapeStageModuleId:看得见的第一格 stage;收起了就是没有(中间大区回给窗口槽)', () => {
    const layout = landscapeLayout(OPS_LIKE)
    expect(landscapeStageModuleId(layout)).toBe('pipeline')
    expect(landscapeStageModuleId(toggleHidden(layout, 'pipeline', 'landscape'))).toBeUndefined()
  })

  it('不止一格写了 stage:只认第一格,其余的按底部一排摆(一格都不会凭空消失)', () => {
    const got = landscapeArrangement(landscapeLayout([
      ...OPS_LIKE,
      { id: 'today', order: 7, basis_pct: 26, row: 1, region: 'stage' },
    ]))
    expect(got.stage.map(m => m.id)).toEqual(['pipeline'])
    expect(got.deck.map(m => m.id)).toEqual(['notes', 'files', 'today'])
  })

  it('stage 那一格上下箭头都不动(同窗口槽,钉在中间大区)', () => {
    const layout = landscapeLayout(OPS_LIKE)
    expect(canMoveLandscape(layout, 'pipeline', -1)).toBe(false)
    expect(canMoveLandscape(layout, 'pipeline', 1)).toBe(false)
    expect(moveLandscapeModule(layout, 'pipeline', -1)).toBe(layout)
  })

  it('一句话「换位置」碰到 stage 那一格:原样返回(换位会把中间大区换给别的格)', () => {
    const layout = landscapeLayout(OPS_LIKE)
    expect(swapModules(layout, 'pipeline', 'notes', 'landscape')).toBe(layout)
    expect(swapModules(layout, 'review', 'pipeline', 'landscape')).toBe(layout)
  })

  it('拖 stage 那一格的头去底部 / 右栏:不动(它不在那两排里,硬塞进去写回时会出现两份)', () => {
    const layout = landscapeLayout(OPS_LIKE)
    expect(reorderWidget(layout, 'landscape', 'pipeline', { id: null, region: 'deck' })).toBe(layout)
    expect(reorderWidget(layout, 'landscape', 'pipeline', { id: 'review', region: 'side' })).toBe(layout)
  })

  it('挪别的格(底部 → 右侧栏)时,stage 那一格原样留着,一个字段都不丢', () => {
    const layout = landscapeLayout(OPS_LIKE)
    const moved = moveLandscapeModule(layout, 'notes', -1)
    const modules = moved.landscape?.modules ?? []
    expect(modules.find(m => m.id === 'pipeline')).toMatchObject({ region: 'stage', width_pct: 64, basis_pct: 70 })
    expect(landscapeArrangement(moved).side.map(m => m.id)).toEqual(['projects', 'review', 'publish', 'notes'])
  })
})

describe('读路径补格:模板后来才加的 pipeline 也补', () => {
  it('TEMPLATE_ADDED_MODULE_IDS 含 today、pipeline 与 aicost(第三回合)', () => {
    // 2026-11-30 第七回合:魅力值(fitness)同样是模板后来才加的格子,老布局缺它时读路径按模板补。
    expect([...TEMPLATE_ADDED_MODULE_IDS]).toEqual(['today', 'pipeline', 'aicost', 'fitness'])
  })

  it('老布局缺 pipeline、模板有:插在模板里它前一格(窗口槽)后面,带着 region stage', () => {
    const stored: LayoutModule[] = [
      { id: 'slot', order: 0, basis_pct: 70 },
      { id: 'projects', order: 1, basis_pct: 70 },
      { id: 'notes', order: 2, basis_pct: 24, region: 'deck' },
    ]
    const next = addMissingTemplateModules(stored, OPS_LIKE)
    expect(next.map(m => m.id)).toEqual(['slot', 'pipeline', 'projects', 'notes'])
    expect(next[1]).toMatchObject({ id: 'pipeline', region: 'stage', order: 1 })
  })

  it('做产品模板没有 pipeline:一格不补,原样返回', () => {
    const stored = PRODUCT_TEMPLATE.landscape.map(m => ({ ...m }))
    expect(addMissingTemplateModules(stored, PRODUCT_TEMPLATE.landscape)).toBe(stored)
  })
})

describe('用户层布局格式(契约第 1 版,只加不减)', () => {
  const layoutJson = (region: string): string => JSON.stringify({
    contract: 1, id: 'demo', name: '演示', tagline: '一句', project_word: '账号', project_empty_line: '空',
    portrait: [{ id: 'pipeline', order: 0, row: 0, basis_pct: 100 }],
    landscape: [
      { id: 'slot', order: 0, row: 0, basis_pct: 70 },
      { id: 'pipeline', order: 1, row: 0, basis_pct: 70, region },
    ],
  })

  it('region "stage" 解析得过,原样带进模板', async () => {
    const parsed = await parseLayoutTemplate('demo', layoutJson('stage'))
    if (!parsed.ok) throw new Error(parsed.view.problem)
    expect(parsed.template.landscape[1]).toMatchObject({ id: 'pipeline', region: 'stage' })
  })

  it('认不出的 region 照旧指出来,说清认哪三种', async () => {
    const parsed = await parseLayoutTemplate('demo', layoutJson('middle'))
    expect(parsed.ok).toBe(false)
    if (!parsed.ok) expect(parsed.view.problem).toContain('"stage"')
  })

  it('契约.md 写明 stage 是什么(派去改用户层的 agent 读的就是它)', () => {
    const text = contractText('/tmp/用户层')
    expect(text).toContain('"stage"')
    expect(text).toContain('中间大区')
  })
})

describe('做产品模板:一个字没变', () => {
  it('横屏默认排布里没有任何一格带 stage,排布结果与改动前相同', () => {
    const layout = landscapeLayout(DEFAULT_LANDSCAPE_MODULES.map(m => ({ ...m })))
    const got = landscapeArrangement(layout)
    expect(got.stage).toEqual([])
    expect(got.side.map(m => m.id)).toEqual(['projects'])
    expect(got.deck.map(m => m.id)).toEqual(['usage', 'quota', 'notes', 'files'])
    expect(landscapeStageModuleId(layout)).toBeUndefined()
  })

  it('挪格子写回的数组与改动前逐字一致(stage 分支不改变没有 stage 的排布)', () => {
    const layout = landscapeLayout(DEFAULT_LANDSCAPE_MODULES.map(m => ({ ...m })))
    const moved = moveLandscapeModule(layout, 'notes', -1)
    expect(moved.landscape?.modules).toEqual([
      { id: 'slot', order: 0, basis_pct: 70, row: 0, col: 0, width_pct: 64 },
      { id: 'projects', order: 1, basis_pct: 70, row: 0, col: 1, width_pct: 36, side_pct: 50 },
      { id: 'notes', order: 2, basis_pct: 24, row: 1, width_pct: 25, region: 'side', side_pct: 25 },
      { id: 'usage', order: 3, basis_pct: 24, row: 1, width_pct: 25, region: 'deck' },
      { id: 'quota', order: 4, basis_pct: 24, row: 1, width_pct: 25, region: 'deck' },
      { id: 'files', order: 5, basis_pct: 24, row: 1, width_pct: 25, region: 'deck' },
    ])
  })

  it('PRODUCT_TEMPLATE 整份逐字等于这一份(改到它就红)', () => {
    expect(PRODUCT_TEMPLATE).toEqual({
      id: 'product',
      name: '做产品',
      tagline: '写代码、带 Agent、盯仓库和额度 —— 现在这一套就是它。',
      project_word: '项目',
      project_empty_line: '还没有项目。引导里会帮你扫描已有的,或者从零建第一个。',
      project_source: 'git',
      portrait: [
        { id: 'projects', order: 0, basis_pct: 34, row: 0, col: 0, width_pct: 60 },
        { id: 'usage', order: 1, basis_pct: 22, row: 0, col: 1, width_pct: 40 },
        { id: 'quota', order: 2, basis_pct: 12, row: 0, col: 1, width_pct: 40 },
        { id: 'slot', order: 3, basis_pct: 42, row: 1 },
        { id: 'notes', order: 4, basis_pct: 24, row: 2, width_pct: 40 },
        { id: 'files', order: 5, basis_pct: 24, row: 2, width_pct: 60 },
      ],
      landscape: [
        { id: 'slot', order: 0, basis_pct: 70, row: 0, col: 0, width_pct: 64 },
        { id: 'projects', order: 1, basis_pct: 70, row: 0, col: 1, width_pct: 36 },
        { id: 'usage', order: 2, basis_pct: 24, row: 1, width_pct: 25 },
        { id: 'quota', order: 3, basis_pct: 24, row: 1, width_pct: 25 },
        { id: 'notes', order: 4, basis_pct: 24, row: 1, width_pct: 25 },
        { id: 'files', order: 5, basis_pct: 24, row: 1, width_pct: 25 },
      ],
      module_titles: {},
      apps: [],
      folders: [],
      files: [],
      board_lanes: [],
      onboarding: {},
    })
  })
})
