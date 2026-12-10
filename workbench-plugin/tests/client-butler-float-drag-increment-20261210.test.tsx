/**
 * 浮窗拖拽的回锚校验只在「这一帧的增量」上比(2026-12-10)。
 *
 * 真机故障:拖动悬浮球,球不受方向控制乱飞,最后被夹在屏幕边缘;开发的机器上
 * 直接飞出可视区「一拖就消失」。病根在 2026-11-21 那笔回锚校验:它拿「当前渲染
 * 位置 + 从按下算起的总位移」当期望值,而渲染位置本身已经含着之前每一帧的位移
 * ——拖过 24px 容差后每一帧都误判「锚点失效」,把总位移再叠加一遍,落点按平方
 * 速度飞离指针。
 *
 * jsdom 不做布局,所以这里用「mock 的 rect 跟着 onMove 落点走」来模拟真实浏览器
 * 的渲染回路——上一帧写进去的 pos,下一帧 getBoundingClientRect 量得到。
 *
 * 回归断言:连续拖拽时,落点始终跟着指针走(线性),不许加速飞离。
 */
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Butler, type ButlerProps } from '../src/client/Butler.tsx'

afterEach(cleanup)

function props(over: Partial<ButlerProps> = {}): ButlerProps {
  return {
    conclusions: [],
    corner: 'br',
    min: true,
    narrowForced: false,
    paused: false,
    testRinging: false,
    onToggleMin: vi.fn(),
    onMove: vi.fn(),
    onResize: vi.fn(),
    onPause: vi.fn(),
    onTestRing: vi.fn(),
    onDismissBrief: vi.fn(),
    onAsk: vi.fn(async () => true),
    onCancelWatch: vi.fn(),
    ...over,
  }
}

function fakeRect(left: number, top: number, size = 96): DOMRect {
  return {
    left, top, width: size, height: size,
    x: left, y: top,
    right: left + size, bottom: top + size,
    toJSON: () => ({}),
  } as DOMRect
}

const BALL_LABEL = /事务官.*(展开|\(点一下展开\))/

describe('浮窗连续拖拽(2026-12-10 拖动乱飞)', () => {
  it('渲染位置随落点更新时:落点跟指针线性走,不加速飞离', () => {
    const onMove = vi.fn()
    render(<Butler {...props({ onMove })} />)
    const ball = screen.getByLabelText(BALL_LABEL)
    const aside = ball.closest('aside')
    expect(aside).not.toBeNull()

    // 模拟真实浏览器:每一次 onMove 写进去的落点,下一次量 rect 就是它。
    let rect = fakeRect(400, 300)
    const spy = vi.spyOn(aside as Element, 'getBoundingClientRect').mockImplementation(() => rect)
    const applyLastPos = (): void => {
      const pos = onMove.mock.calls.at(-1)![0] as { x_pct: number, y_pct: number }
      rect = fakeRect((pos.x_pct / 100) * 1024, (pos.y_pct / 100) * 768)
    }

    fireEvent.pointerDown(ball, { clientX: 430, clientY: 350, pointerId: 1, button: 0, isPrimary: true })
    // 每次右下移动 30px,连走四帧。指针隐含落点:420,450,480,510(x)/320,350,380,410(y)。
    const steps: ReadonlyArray<readonly [number, number]> = [[450, 370], [480, 400], [510, 430], [540, 460]]
    for (const [x, y] of steps) {
      fireEvent.pointerMove(ball, { clientX: x, clientY: y, pointerId: 1 })
      applyLastPos()
    }

    // 最终落点必须停在指针隐含位置(510, 410)一带;按总位移误叠加的旧写法会
    // 飞到 640/768 开外(62.5%/70%+)。
    const pos = onMove.mock.calls.at(-1)![0] as { x_pct: number, y_pct: number }
    expect(pos.x_pct).toBeGreaterThan(45)
    expect(pos.x_pct).toBeLessThan(55)
    expect(pos.y_pct).toBeGreaterThan(48)
    expect(pos.y_pct).toBeLessThan(60)
    spy.mockRestore()
  })
})
