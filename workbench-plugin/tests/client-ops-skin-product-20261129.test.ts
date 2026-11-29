/**
 * ★ 2026-11-29 第二回合:自媒体模板的外观**完全照做产品**。
 *
 * 维护者原话:「按做产品的方式来设计交互，点击按钮要非常流畅, 感觉不到卡顿」。
 * 不要动态光效、不要自媒体配色,悬停 / 按压与做产品一致;消耗数据、余额 / 额度两格点名也要是产品布局的样子。
 *
 * 做产品模板没有皮肤 —— 所以「照做」的写法就是:起步层 `布局/ops.css` 还在(ops.json 仍指着它,
 * 落机时重新铺这一份,就把旧皮肤整份换掉),但**正文里一条规则都没有**。这一份钉:
 *
 * ① ops.css 去掉注释后是空的(光效、配色、悬停、按压一样都不剩);
 * ② ops.json 仍指着 ops.css;
 * ③ 浮窗那笔(138f36c:皮肤不许给 .ben-wb__butler 改 position)单钉一条,免得以后往这份皮肤里加规则时带回来;
 * ④ 流水线那一格(本体 `pipelineStyle.ts`)也只读做产品那套令牌:没有动画 / 变形 / 滤镜 / 渐变 / 外发光,
 *    过渡只有底色 / 字色 / 描边色,不超过 .15s(做产品的按钮 `wb-ui-btn` 是 .12s)。
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PIPELINE_STYLE } from '../src/client/pipelineStyle.ts'
import { TOPIC_DECK_STYLE } from '../src/client/topicDeckStyle.ts'
import { DESK_STYLE } from '../src/client/deskStyle.ts'
import { MONO_LIGHT, MONO_SCALE } from '../src/client/tokens.ts'
import { STARTER_LAYOUTS_DIR } from './helpers/starterLayer.ts'

const SKIN = readFileSync(join(STARTER_LAYOUTS_DIR, 'ops.css'), 'utf8')
const withoutComments = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, '')

describe('起步层 ops.css', () => {
  it('去掉注释后一条规则都没有', () => {
    expect(withoutComments(SKIN).trim()).toBe('')
  })

  it('ops.json 仍指着它(落机重新铺这一份,旧皮肤就整份换掉了)', () => {
    const layout = JSON.parse(readFileSync(join(STARTER_LAYOUTS_DIR, 'ops.json'), 'utf8')) as { skin?: unknown }
    expect(layout.skin).toBe('ops.css')
  })

  it('不碰事务官浮窗(138f36c 那笔不回退)', () => {
    expect(withoutComments(SKIN)).not.toContain('ben-wb__butler')
  })
})

describe('流水线那一格只用做产品那套令牌与反馈', () => {
  const body = withoutComments(PIPELINE_STYLE)

  it('没有动画、变形、滤镜、渐变', () => {
    expect(body).not.toMatch(/@keyframes|animation|(^|[^-])transform\s*:|filter\s*:|gradient\(/)
  })

  it('阴影只用来画选中那条下划线(inset),不做外发光', () => {
    for (const match of body.matchAll(/box-shadow\s*:\s*([^;}]+)/g)) {
      const value = (match[1] ?? '').trim()
      expect(value === 'none' || value.startsWith('inset'), value).toBe(true)
    }
  })

  it('过渡只有底色 / 字色 / 描边色,时长不超过 .15s', () => {
    for (const match of body.matchAll(/transition\s*:\s*([^;}]+)/g)) {
      for (const part of (match[1] ?? '').split(',')) {
        const [prop, duration] = part.trim().split(/\s+/)
        expect(['background-color', 'color', 'border-color'], part).toContain(prop)
        expect(Number.parseFloat(duration ?? '9'), part).toBeLessThanOrEqual(0.15)
      }
    }
  })

  it('读的变量全是做产品那套(Mono 色板 + 尺寸刻度 + 字号阶;「没办成」那一句的语义红同做产品)', () => {
    const allowed = new Set([
      ...Object.keys(MONO_LIGHT), ...Object.keys(MONO_SCALE),
      '--wb-t1', '--wb-t2', '--wb-t3', '--wb-t4', '--wb-t5',
      // monoStyle「外层几处没办成的那一句」:语义红保留(10-21 拍板),形状 左 2px 线 + soft 底。
      '--dsw-alias-state-error-primary',
    ])
    const read = [...body.matchAll(/var\((--[a-z0-9-]+)/g)].map(one => one[1] as string)
    expect(read.length).toBeGreaterThan(10)
    expect([...new Set(read.filter(name => !allowed.has(name)))]).toEqual([])
  })
})

describe('第三回合两格(今日待办 · 目标、AI 工具成本)同样只用做产品那套令牌与反馈', () => {
  const body = withoutComments(DESK_STYLE)
  it('没有动画、渐变、滤镜;变形只在组件里给金字塔(样式表里没有 transform:)', () => {
    expect(body).not.toMatch(/@keyframes|animation|(^|[^-])transform\s*:|filter\s*:|gradient\(/)
  })
  it('过渡只有底色 / 字色,不超过 .15s', () => {
    for (const match of body.matchAll(/transition\s*:\s*([^;}]+)/g)) {
      for (const part of (match[1] ?? '').split(',')) {
        const [prop, duration] = part.trim().split(/\s+/)
        expect(['background-color', 'color'], part).toContain(prop)
        expect(Number.parseFloat(duration ?? '9'), part).toBeLessThanOrEqual(0.15)
      }
    }
  })
  it('读的变量全是做产品那套(加「没办成」那一个语义红)', () => {
    const allowed = new Set([...Object.keys(MONO_LIGHT), ...Object.keys(MONO_SCALE), '--wb-t1', '--wb-t2', '--wb-t3', '--wb-t4', '--wb-t5', '--dsw-alias-state-error-primary'])
    const read = [...body.matchAll(/var\((--[a-z0-9-]+)/g)].map(one => one[1] as string)
    expect([...new Set(read.filter(name => !allowed.has(name)))]).toEqual([])
  })
})

/** 做产品「没办成」那一句的形状(monoStyle 外层那一组):左 2px 语义红线、soft 底。 */
const PRODUCT_ERROR_SHAPE = ['border-left: 2px solid var(--dsw-alias-state-error-primary)', 'background: var(--wb-soft)', 'color: var(--dsw-alias-state-error-primary)']

describe('「没办成」照做产品的醒目样子(2026-11-29:小灰字没人看见)', () => {
  it('指挥台里「没送进去」那一句(data-tone=failed)', () => {
    const rule = withoutComments(TOPIC_DECK_STYLE).match(/\.ben-wb__deck-said\[data-tone="failed"\]\s*\{([^}]*)\}/)?.[1] ?? ''
    for (const piece of PRODUCT_ERROR_SHAPE) expect(rule, piece).toContain(piece)
  })

  it('流水线弹层里「账号没改成」那一句', () => {
    const rule = withoutComments(PIPELINE_STYLE).match(/\.ben-wb__pipeline-account-err\s*\{([^}]*)\}/)?.[1] ?? ''
    for (const piece of PRODUCT_ERROR_SHAPE) expect(rule, piece).toContain(piece)
  })
})
