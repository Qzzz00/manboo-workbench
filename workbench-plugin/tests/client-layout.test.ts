import { describe, expect, it } from 'vitest'
import {
  BUTLER_FLING_ARTIFACT_X_MAX_PCT, butlerPosOf,
  DEFAULT_LAYOUT, FIXED_MODULES, moveModule, resetLayout, resizeModule, toggleHidden,
  withButlerPos,
} from '../src/client/layout.ts'

describe('moveModule', () => {
  it('把模块往前挪一位，order 随之交换', () => {
    // 默认布局:projects(0) / usage(1) / quota(2) / slot(3) / notes(4) / files(5)
    // ——A3 起 sessions 退休;2026-08-25 起 usage 与项目区并排在顶部行、余额独立成模块,
    // 同日组件条退休换成底部并排的随手记 + 系统文件夹。slot 往前挪一位换的是 quota。
    const next = moveModule(DEFAULT_LAYOUT, 'slot', -1)

    expect(next.modules.find(m => m.id === 'slot')?.order).toBe(2)
    expect(next.modules.find(m => m.id === 'quota')?.order).toBe(3)
    expect(next.modules.find(m => m.id === 'projects')?.order).toBe(0)
    expect(next.modules.find(m => m.id === 'usage')?.order).toBe(1)
    expect(next.modules.find(m => m.id === 'notes')?.order).toBe(4)
    expect(next.modules.find(m => m.id === 'files')?.order).toBe(5)
  })

  it('已在最前时再往前挪，原样返回（不折返、不循环）', () => {
    const next = moveModule(DEFAULT_LAYOUT, 'projects', -1)

    expect(next).toBe(DEFAULT_LAYOUT)
  })

  it('已在最后时再往后挪，原样返回（不折返、不循环）', () => {
    const next = moveModule(DEFAULT_LAYOUT, 'files', 1)

    expect(next).toBe(DEFAULT_LAYOUT)
  })

  it.each(FIXED_MODULES)('对不可改模块 %s 调用，原样返回（不可改清单第 1/4 条,代码层排除）', (id) => {
    expect(moveModule(DEFAULT_LAYOUT, id, 1)).toBe(DEFAULT_LAYOUT)
  })
})

describe('resizeModule', () => {
  it('在范围内正常加减', () => {
    const next = resizeModule(DEFAULT_LAYOUT, 'notes', 5)

    expect(next.modules.find(m => m.id === 'notes')?.basis_pct).toBe(29)
  })

  it('clamp 到上限 70', () => {
    const next = resizeModule(DEFAULT_LAYOUT, 'projects', 100)

    expect(next.modules.find(m => m.id === 'projects')?.basis_pct).toBe(70)
  })

  it('clamp 到下限 8（A3 默认值 54 减到底也不会跌破合法区间）', () => {
    const next = resizeModule(DEFAULT_LAYOUT, 'slot', -50)

    expect(next.modules.find(m => m.id === 'slot')?.basis_pct).toBe(8)
  })

  it.each(FIXED_MODULES)('对不可改模块 %s 调用，原样返回', (id) => {
    expect(resizeModule(DEFAULT_LAYOUT, id, 10)).toBe(DEFAULT_LAYOUT)
  })
})

describe('toggleHidden', () => {
  it('收起再展开，来回是幂等的', () => {
    const hidden = toggleHidden(DEFAULT_LAYOUT, 'notes')
    expect(hidden.modules.find(m => m.id === 'notes')?.hidden).toBe(true)

    const shown = toggleHidden(hidden, 'notes')
    expect(shown.modules.find(m => m.id === 'notes')?.hidden).toBe(false)
  })

  it.each(FIXED_MODULES)('对不可改模块 %s 调用，原样返回', (id) => {
    expect(toggleHidden(DEFAULT_LAYOUT, id)).toBe(DEFAULT_LAYOUT)
  })
})

describe('resetLayout', () => {
  it('恢复默认布局，多次调用结果一致（幂等）', () => {
    expect(resetLayout()).toEqual(DEFAULT_LAYOUT)
    expect(resetLayout()).toEqual(resetLayout())
  })

  it('返回深拷贝，不与 DEFAULT_LAYOUT 共享引用（浅层原地改不该污染常量）', () => {
    const next = resetLayout()

    expect(next).not.toBe(DEFAULT_LAYOUT)
    expect(next.modules[0]).not.toBe(DEFAULT_LAYOUT.modules[0])
  })

  it('调用方原地改返回值，不影响 DEFAULT_LAYOUT', () => {
    const next = resetLayout()
    next.butler.min = true

    expect(DEFAULT_LAYOUT.butler.min).toBe(false)
  })
})

describe('butlerPosOf 甩飞坏存档治愈(2026-11-25)', () => {
  // 11-21「单击甩飞」(4e2ef71)把落点写到屏幕左边缘(三次复现 x≈1~4%);锚点校验防住了
  // 新甩飞,但旧存档里的坏落点还在把球钉在左边缘「一点就消失」。读档时横坐标撞签名带
  // (<BUTLER_FLING_ARTIFACT_X_MAX_PCT)按「没有落点」处理,落点回 CSS 角落规则。
  it('现网真值:projects.json 里那份 landscape.butler_pos(0.3125, 67.43)读出来是「没有落点」', () => {
    const flung = withButlerPos(DEFAULT_LAYOUT, 'landscape', { x_pct: 0.3125, y_pct: 67.43 })
    // 写路径一字不动(什么值都照存),治愈只在读路径发生、不落盘(2026-10-28 那条规矩);
    // 用户下次拖动写下新落点,坏值自然被盖掉。
    expect(flung.landscape?.butler_pos).toEqual({ x_pct: 0.3125, y_pct: 67.43 })
    expect(butlerPosOf(flung, 'landscape')).toBeUndefined()
  })

  it('签名带边界:带内(含上沿以内)治掉,带上之外的原样返回', () => {
    const inBand = withButlerPos(DEFAULT_LAYOUT, 'landscape', { x_pct: BUTLER_FLING_ARTIFACT_X_MAX_PCT - 0.01, y_pct: 50 })
    expect(butlerPosOf(inBand, 'landscape')).toBeUndefined()
    const parked = withButlerPos(DEFAULT_LAYOUT, 'landscape', { x_pct: BUTLER_FLING_ARTIFACT_X_MAX_PCT, y_pct: 50 })
    expect(butlerPosOf(parked, 'landscape')).toEqual({ x_pct: BUTLER_FLING_ARTIFACT_X_MAX_PCT, y_pct: 50 })
  })

  it('竖屏同一条规矩(两个方向共用同一份拖拽代码,同一个事故类)', () => {
    const portraitFlung = withButlerPos(DEFAULT_LAYOUT, 'portrait', { x_pct: 1, y_pct: 40 })
    expect(butlerPosOf(portraitFlung, 'portrait')).toBeUndefined()
  })

  it('负值是垃圾数据,一并按签名带治', () => {
    const junk = withButlerPos(DEFAULT_LAYOUT, 'landscape', { x_pct: -3, y_pct: 50 })
    expect(butlerPosOf(junk, 'landscape')).toBeUndefined()
  })

  it('带外的正常落点不受影响:横竖屏各读各的,原样返回', () => {
    const both = withButlerPos(
      withButlerPos(DEFAULT_LAYOUT, 'landscape', { x_pct: 70, y_pct: 30 }),
      'portrait', { x_pct: 50, y_pct: 50 },
    )
    expect(butlerPosOf(both, 'landscape')).toEqual({ x_pct: 70, y_pct: 30 })
    expect(butlerPosOf(both, 'portrait')).toEqual({ x_pct: 50, y_pct: 50 })
    // 缺席依旧是缺席(横屏没存过就走 CSS 角落),这条老行为不因治愈改变。
    expect(butlerPosOf(DEFAULT_LAYOUT, 'landscape')).toBeUndefined()
  })
})

/*
 * 2026-10-13:这里原来有一整个 describe('hoistedAlerts（收起补偿,spec §4："收起必有通知"）'),
 * 逐条钉着"projects 收起 → 项目名上浮""widgets 收起不再上浮磁盘告警""sessions 不再上浮"。
 * 最后那一支(projects)也退休了,函数本身一起删了 —— 维护者看着真机截图问「顶部这个黄色框
 * 是啥意思」,那个框画的就是它的输出:一条琥珀描边里只有一个项目名。退休的理由、以及"要让
 * 收起的信号继续说话该接在哪儿",记在 src/client/layout.ts 原 hoistedAlerts 那一处。
 *
 * 新事实由 tests/client-hoisted-alert-bar-gone-20261013.test.tsx 钉:同样的那一刻
 * (项目区收起 + DDL 过期 + 另一个 stale)渲染出来的屏幕上**没有那条横条**,而"把它展开"
 * 那颗键原样在。放在那一份而不是这一份:它是"屏幕上有没有"的事,这一份只管布局纯函数。
 */
