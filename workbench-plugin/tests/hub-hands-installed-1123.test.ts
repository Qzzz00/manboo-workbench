// @vitest-environment node
/**
 * 2026-11-23(手机 @Claude 误报「这台电脑上没装」):
 *
 * 中枢的手状态(`hubHandsNow`)把「这家装没装」错绑在**命令行**探测(`agentCaps.cliFact`)上:
 * Claude 桌面端 2.1.330 起把 CLI 挪进版本目录底下的构建哈希子目录,旧探测探不到 → `found:false`
 * → `installed:false` → `handUsable` 一句「Claude 这台电脑上没装」——尽管 Claude App 明明装着、
 * 窗口那只手可用。Kimi(这台没装 Kimi Code CLI)同病。
 *
 * 钉住:命令行探不到、但 App 装着的那一家,`installed` 不许是 false,渲染文本里不许说「没装」。
 *
 * 2026-11-25 续(装机实测浮出,手机 @Claude 聊天派活误报「登录过期」):
 * 命令行探到了但从没登录过(`login:'no'` —— 桌面端的登录态不带给 CLI),中枢 `handUsable`
 * 把「命令行 login === 'no'」当整家不可用,聊天派活也拦。写代码的活选项表的 code 格已经拦了
 * (`code:false`),这一道对写代码是冗余、对聊天是误伤 —— 摘掉。
 * 钉住:命令行没登录、但窗口手可用的那一家,手的行渲染「可用」,不说「登录过期了」。
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { WorkbenchServer } from '../src/server/http.ts'
import { startWorkbenchServer } from '../src/server/http.ts'
import { createWorkbenchService } from '../src/server/service.ts'
import { createTasksService } from '../src/server/tasks.ts'
import type { AgentCaps } from '../src/server/agentCaps.ts'
import type { HubHand } from '../src/server/hub/context.ts'

const NOW_SEC = Math.floor(Date.parse('2026-11-23T02:00:00.000Z') / 1000)
const started: WorkbenchServer[] = []
const dirs: string[] = []
afterEach(async () => {
  while (started.length) await started.pop()?.close()
  while (dirs.length) rmSync(dirs.pop() as string, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
})

async function serve(cli: { found: boolean, login: 'unknown' | 'no' }): Promise<{ url: string }> {
  const dir = mkdtempSync(join(tmpdir(), 'wb-hub-hands-'))
  dirs.push(dir)
  let n = 0
  const tasks = createTasksService({ file: join(dir, 'tasks.json'), now: () => NOW_SEC, newId: () => `t-${String(++n).padStart(8, '0')}` })
  const fetchImpl = (async () => new Response(
    JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: '{"commands":[{"name":"chat","reply":"在呢"}]}' } }] }),
    { status: 200 },
  )) as never
  // Claude 在这台电脑上的事实现场(2026-11-23/25):命令行探测 found:false(哈希子目录那层事故)或
  // 探到但从没登录(login:'no'),但 App 装着。
  const agentCaps = {
    view: () => ({ agents: [], line: '' }),
    cellsOf: () => ({}),
    check: async () => ({ agents: [], line: '' }),
    pump: () => {},
    waitLogin: () => {},
    cliFact: (family: 'claude' | 'codex' | 'kimi') => (family === 'claude' ? cli : undefined),
    whenLoggedIn: () => () => {},
    stop: () => {},
  } as unknown as AgentCaps
  const server = await startWorkbenchServer({
    port: 0,
    service: createWorkbenchService({ now: () => NOW_SEC }),
    tickIntervalMs: 0,
    tasks,
    model: { endpoint: async () => ({ baseUrl: 'http://x/v1', key: 'k', model: 'm', ready: true }) } as never,
    fetchImpl,
    butlerSession: { open: async () => 'sess-hub', say: async () => true },
    appInstalled: family => family === 'claude',
    agentCaps,
  })
  started.push(server)
  return { url: server.url }
}

describe('中枢的手状态:命令行探不到 ≠ 这家没装', () => {
  it('Claude 命令行探不到、App 装着 → installed 不许是 false,也不许说成「没装」', async () => {
    const h = await serve({ found: false, login: 'unknown' })
    const res = await fetch(`${h.url}/butler/hub/context?entrance=phone&said=${encodeURIComponent('@Claude 查一下新加坡近 7 日天气')}`)
    expect(res.status).toBe(200)
    const got = await res.json() as { context: { hands: HubHand[] }, text: string }
    const claude = got.context.hands.find(one => one.family === 'claude')
    expect(claude).toBeDefined()
    expect(claude?.installed).not.toBe(false)
    expect(got.text).not.toContain('Claude 这台电脑上没装')
  })

  it('Claude 命令行探到但没登录(login:no)、App 装着 → 聊天活不拦:渲染「可用」,写代码的格如实 code:false', async () => {
    const h = await serve({ found: true, login: 'no' })
    const res = await fetch(`${h.url}/butler/hub/context?entrance=phone&said=${encodeURIComponent('@Claude 查一下新加坡近 7 日天气')}`)
    expect(res.status).toBe(200)
    const got = await res.json() as { context: { hands: HubHand[] }, text: string }
    const claude = got.context.hands.find(one => one.family === 'claude')
    expect(claude).toMatchObject({ installed: true, login: 'no', code: false })
    const line = got.text.split('\n').find(one => one.includes('「Claude」')) ?? ''
    expect(line).toContain('可用')
    expect(line).not.toContain('不可用')
    expect(got.text).not.toContain('Claude 登录过期了')
  })
})
