// @vitest-environment node
/**
 * Claude 心跳(2026-11-30 第五回合 ②)。
 *
 * Kimi 真机查明:Claude 跑在 Claude 桌面 App 的沙盒虚拟机(Cowork 模式),会话锁在虚拟机镜像里,Mac 侧 `~/.claude`
 * 停在 11-24,文件层面读不到;虚拟机与 Mac 共享工作目录,8791 监听在所有网卡。于是让 Claude 自己在干活环境里
 * curl 一条:`POST /activity/external { source, state, activity?, project? }`。不碰任何云端接口、不抽凭据。
 *
 * 这一份钉:
 * - 台账:working 开一段(外部自报,带 `external` 标记,与手动补一笔、自动观察段分得开),再报 working 是心跳(同一段、最新那句跟上);
 *   waiting / done / idle 收段;
 * - 失联降级:working 超过 3 分钟没新心跳 → 现在那一格算失联(stale),那段画到最后一跳为止;再报 working 另开一段;
 * - waiting 本来就不会再跳(它停着等人),不按 3 分钟降级;
 * - 重启:台账里的段都在,最后报的那个状态读得回来;
 * - 端口:来源白名单(claude)、四态、一句话 ≤ 200;`/state.activity_external` 带着它(「现在」一行用);
 * - 身份闸:虚拟机里没有设备令牌 —— 这一条是第四个「不要设备令牌的非本机入口」,只认这一个路径、只认私有网段来的、
 *   每个地址每分钟限 30 次;别的路由照旧要令牌,公网地址照旧拒。
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { ActivityExternalView, WorkbenchState } from '../src/protocol.ts'
import { ACTIVITY_EXTERNAL_SOURCES, ACTIVITY_EXTERNAL_STALE_SEC, ACTIVITY_EXTERNAL_STATES, createActivityLedger } from '../src/server/activityLedger.ts'
import { createAppConfig } from '../src/server/appConfig.ts'
import { createPairingService } from '../src/server/devices.ts'
import type { WorkbenchServer } from '../src/server/http.ts'
import { startWorkbenchServer } from '../src/server/http.ts'
import type { MdnsAdvertiser } from '../src/server/mdns.ts'
import { createWorkbenchService } from '../src/server/service.ts'
import { localDayOf } from '../src/todayTodos.ts'

const dirs: string[] = []
const servers: WorkbenchServer[] = []
afterEach(async () => {
  while (servers.length) await servers.pop()?.close()
  while (dirs.length) rmSync(dirs.pop() as string, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
})

function tmp(): string {
  const dir = mkdtempSync(join(tmpdir(), 'wb-external-'))
  dirs.push(dir)
  return dir
}

/** 本机日历上 2026-11-30 10:00(不管跑用例的机器在哪个时区)。 */
const T0 = Math.floor(new Date(2026, 10, 30, 10, 0).getTime() / 1000)
const DAY = localDayOf(new Date(T0 * 1000))
const CLAUDE = { source: 'claude', project: '工作台修复' }

describe('台账 · 外部自报', () => {
  it('来源白名单与四态', () => {
    expect([...ACTIVITY_EXTERNAL_SOURCES]).toEqual(['claude'])
    expect([...ACTIVITY_EXTERNAL_STATES]).toEqual(['working', 'waiting', 'done', 'idle'])
    expect(ACTIVITY_EXTERNAL_STALE_SEC).toBe(180)
  })

  it('★ working 开一段(带外部自报标记);再报 working 是心跳:同一段、最新那句跟上;waiting 收段', async () => {
    const ledger = createActivityLedger({ dir: tmp() })
    ledger.external({ ...CLAUDE, state: 'working', activity: '写第五回合用例' }, T0)
    ledger.external({ ...CLAUDE, state: 'working', activity: '接 Codex 新库' }, T0 + 60)
    expect(ledger.externalNow(T0 + 90)).toEqual([expect.objectContaining({ source: 'claude', state: 'working', activity: '接 Codex 新库', project: '工作台修复', at: T0 + 60, since: T0, stale: false })])
    await ledger.flush()
    expect(await ledger.day(DAY, T0 + 90)).toEqual([expect.objectContaining({ source: 'claude', project: '工作台修复', start: T0, end: T0 + 90, ongoing: true, activity: '接 Codex 新库', external: true })])
    ledger.external({ ...CLAUDE, state: 'waiting', activity: '要不要放开局域网免令牌' }, T0 + 120)
    await ledger.flush()
    expect(await ledger.day(DAY, T0 + 200)).toEqual([expect.objectContaining({ start: T0, end: T0 + 120, ongoing: false, external: true })])
    expect(ledger.externalNow(T0 + 200)).toEqual([expect.objectContaining({ state: 'waiting', activity: '要不要放开局域网免令牌', stale: false })])
  })

  it('★ 失联降级:working 超过 3 分钟没新心跳 → stale,那段画到最后一跳;再报 working 另开一段', async () => {
    const ledger = createActivityLedger({ dir: tmp() })
    ledger.external({ ...CLAUDE, state: 'working', activity: '跑整包' }, T0)
    expect(ledger.externalNow(T0 + ACTIVITY_EXTERNAL_STALE_SEC)[0]?.stale).toBe(false)
    expect(ledger.externalNow(T0 + ACTIVITY_EXTERNAL_STALE_SEC + 1)[0]?.stale).toBe(true)
    await ledger.flush()
    expect(await ledger.day(DAY, T0 + 600)).toEqual([expect.objectContaining({ start: T0, end: T0, ongoing: false })])
    ledger.external({ ...CLAUDE, state: 'working', activity: '回来了' }, T0 + 900)
    await ledger.flush()
    const segments = await ledger.day(DAY, T0 + 960)
    expect(segments.map(one => [one.start, one.end, one.ongoing])).toEqual([[T0, T0, false], [T0 + 900, T0 + 960, true]])
  })

  // 第五回合补充(2026-11-30,心跳改 Mac 侧探测):探测端在哪一态都 60–90 秒保活一跳,所以哪一态都按 3 分钟算失联
  // (原来「waiting 不降级、挂 12 小时」是因为虚拟机里的 Claude 停着等人时不会再跳;现在 App 一关才不跳)。
  it('waiting 同样按 3 分钟降级(有保活就不会断);done / idle 收段', async () => {
    const ledger = createActivityLedger({ dir: tmp() })
    ledger.external({ ...CLAUDE, state: 'waiting', activity: '等他拍板' }, T0)
    expect(ledger.externalNow(T0 + 120)[0]).toMatchObject({ state: 'waiting', stale: false })
    expect(ledger.externalNow(T0 + 3600)[0]).toMatchObject({ state: 'waiting', stale: true })
    ledger.external({ ...CLAUDE, state: 'working' }, T0 + 3700)
    ledger.external({ ...CLAUDE, state: 'done' }, T0 + 3800)
    await ledger.flush()
    expect(await ledger.day(DAY, T0 + 4000)).toEqual([expect.objectContaining({ start: T0 + 3700, end: T0 + 3800, ongoing: false })])
    expect(ledger.externalNow(T0 + 4000)[0]).toMatchObject({ state: 'done' })
  })

  it('★ 重启:台账里的段都在,最后报的那个状态读得回来', async () => {
    const dir = tmp()
    const ledger = createActivityLedger({ dir })
    ledger.external({ ...CLAUDE, state: 'working', activity: '写交接' }, T0)
    // 中间照规矩跳一下(3 分钟内),不然这一段在 T0 之后就算失联、收在 T0。
    ledger.external({ ...CLAUDE, state: 'working', activity: '写交接' }, T0 + 150)
    ledger.external({ ...CLAUDE, state: 'waiting', activity: '等他看交接' }, T0 + 300)
    await ledger.flush()
    const again = createActivityLedger({ dir })
    await again.restore(T0 + 400)
    expect(again.externalNow(T0 + 400)).toEqual([expect.objectContaining({ source: 'claude', state: 'waiting', activity: '等他看交接' })])
    expect(await again.day(DAY, T0 + 400)).toEqual([expect.objectContaining({ start: T0, end: T0 + 300, external: true })])
  })
})

describe('POST /activity/external', () => {
  const LOOPBACK = '127.0.0.1'
  const VM = '192.168.64.2'
  const PUBLIC = '203.0.113.9'

  function fakeMdns(): MdnsAdvertiser {
    let on = false
    return { async start() { on = true }, async stop() { on = false }, active: () => on }
  }

  async function serve() {
    const dir = tmp()
    const remote = { address: LOOPBACK }
    const ledger = createActivityLedger({ dir: join(dir, 'activity') })
    const server = await startWorkbenchServer({
      port: 0,
      service: createWorkbenchService(),
      tickIntervalMs: 0,
      heartbeatMs: 0,
      activity: ledger,
      pairing: createPairingService({ file: join(dir, 'devices.json'), randomCode: () => '004217' }),
      lan: { config: createAppConfig({ file: join(dir, 'app.json') }), mdns: fakeMdns(), lanAddress: () => '10.0.0.2', name: '测试工作台', version: '0.0.0' },
      remoteAddress: () => remote.address,
    })
    servers.push(server)
    const call = async (path: string, init: { body?: unknown, from?: string } = {}) => {
      remote.address = init.from ?? LOOPBACK
      const res = await fetch(`${server.url}${path}`, {
        method: init.body === undefined ? 'GET' : 'POST',
        headers: init.body === undefined ? {} : { 'content-type': 'application/json' },
        ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
      })
      const text = await res.text()
      remote.address = LOOPBACK
      return { status: res.status, body: (text === '' ? {} : JSON.parse(text)) as Record<string, unknown> }
    }
    // 「允许手机在局域网访问」开着(真机 8791 监听在所有网卡,就是开着)。
    expect((await call('/lan', { body: { enabled: true } })).status).toBe(200)
    return { call }
  }

  it('★ 四条状态各打一遍:回 200,/state.activity_external 跟着变', async () => {
    const { call } = await serve()
    for (const state of ['working', 'waiting', 'done', 'idle']) {
      const res = await call('/activity/external', { body: { source: 'claude', state, activity: `现在是 ${state}`, project: '工作台修复' } })
      expect(res.status, state).toBe(200)
      const now = (await call('/state')).body as unknown as WorkbenchState
      expect(now.activity_external?.find((one: ActivityExternalView) => one.source === 'claude'), state).toMatchObject({ state, activity: `现在是 ${state}` })
    }
  })

  it('不收认不出的来源 / 状态、太长的那句(400)', async () => {
    const { call } = await serve()
    expect((await call('/activity/external', { body: { source: 'codex', state: 'working' } })).status).toBe(400)
    expect((await call('/activity/external', { body: { source: 'claude', state: 'busy' } })).status).toBe(400)
    expect((await call('/activity/external', { body: { source: 'claude', state: 'working', activity: '长'.repeat(201) } })).status).toBe(400)
  })

  it('★ 身份闸:虚拟机(私有网段、没有令牌)能报心跳;同一个地址别的路由照旧要令牌;公网地址照旧拒', async () => {
    const { call } = await serve()
    expect((await call('/activity/external', { body: { source: 'claude', state: 'working', activity: '从虚拟机来' }, from: VM })).status).toBe(200)
    expect((await call('/activity/manual', { body: { source: 'ima', start: T0, activity: 'x' }, from: VM })).status).toBe(401)
    expect((await call('/state', { from: VM })).status).toBe(401)
    expect((await call('/activity/external', { body: { source: 'claude', state: 'working' }, from: PUBLIC })).status).toBe(401)
  })

  it('同一个地址每分钟最多 30 跳(第 31 跳 429)', async () => {
    const { call } = await serve()
    for (let i = 0; i < 30; i += 1) {
      expect((await call('/activity/external', { body: { source: 'claude', state: 'working' }, from: VM })).status).toBe(200)
    }
    expect((await call('/activity/external', { body: { source: 'claude', state: 'working' }, from: VM })).status).toBe(429)
  })
})
