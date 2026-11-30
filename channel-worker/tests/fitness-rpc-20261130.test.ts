/**
 * 手机「健身打卡」(2026-11-30,工作台第七回合「魅力值」):与第六回合记账同一套机制 —— 出了家里局域网,
 * 手机经房间让 Mac 上的工人代办,白名单只放手机真用到的那几条。打卡页只写「打一次卡」,这一条进来;
 * 删一笔、改周计划、改目标都在电脑上做,手机不碰,照旧不放。8791 那边照旧按配对设备令牌判 trusted(门禁一行没动)。
 */
import { describe, expect, it } from 'vitest'
import { isAllowedRpcPath } from '../src/rpc.ts'

describe('房间白名单 · 手机健身打卡', () => {
  it('★ 打一次卡放行', () => {
    expect(isAllowedRpcPath('POST', '/desk/fitness/add')).toBe(true)
  })

  it('手机不碰的照旧不放:删一笔、周计划、目标;同一条路换成 GET 也不放', () => {
    expect(isAllowedRpcPath('POST', '/desk/fitness/remove')).toBe(false)
    expect(isAllowedRpcPath('POST', '/desk/fitness/plan')).toBe(false)
    expect(isAllowedRpcPath('POST', '/desk/fitness/goals')).toBe(false)
    expect(isAllowedRpcPath('GET', '/desk/fitness/add')).toBe(false)
  })
})
