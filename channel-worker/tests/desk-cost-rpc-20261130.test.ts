/**
 * 手机「记账」(2026-11-30 工作台第六回合「账户余额与手机记账」):出了家里局域网,手机经房间让 Mac 上的工人代办。
 *
 * 白名单的规矩是「只放手机现在真的用到的那几条」(rpc.ts 那张表的文件头):手机记账页要记一笔、删一笔,
 * 这两条进来;周 / 月目标、今日待办的手排顺序手机不碰,照旧不放。8791 那边照旧按配对设备令牌判 trusted
 * (工人是降权代办,转发时带设备 id,见 rpc.ts 文件头 ②)—— 8791 的门禁一行没动。
 * 维护者 2026-11-30 拍板:加这两条(不加的话手机只在家里局域网能记)。
 */
import { describe, expect, it } from 'vitest'
import { isAllowedRpcPath } from '../src/rpc.ts'

describe('房间白名单 · 手机记账', () => {
  it('★ 记一笔、删一笔放行', () => {
    expect(isAllowedRpcPath('POST', '/desk/cost/add')).toBe(true)
    expect(isAllowedRpcPath('POST', '/desk/cost/remove')).toBe(true)
  })

  it('手机不碰的照旧不放:周 / 月目标、今日待办手排顺序;同一条路换成 GET 也不放', () => {
    expect(isAllowedRpcPath('POST', '/desk/goals')).toBe(false)
    expect(isAllowedRpcPath('POST', '/desk/order')).toBe(false)
    expect(isAllowedRpcPath('GET', '/desk/cost/add')).toBe(false)
    expect(isAllowedRpcPath('POST', '/desk/cost/add/x')).toBe(false)
  })
})
