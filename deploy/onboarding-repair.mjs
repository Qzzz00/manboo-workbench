import { realpathSync } from 'node:fs'
import { mkdir, readFile, writeFile, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { removeOwnedPreviewBlock } from '../workbench-plugin/src/server/setup/previewProfile.mjs'

const digest = text => createHash('sha256').update(text).digest('hex')
const paths = root => ({
  patch: join(root, 'profiles/web/cordis.patch.yml'),
  package: join(root, 'profiles/web/node_modules/@ben/dsh-workbench/package.json'),
  folder: join(root, 'workbench-repair/onboarding-session'),
})
async function atomic(file, text) {
  const temp = `${file}.repair-${process.pid}`
  try { await writeFile(temp, text, { mode: 0o600, flag: 'wx' }); await rename(temp, file) }
  finally { await rm(temp, { force: true }) }
}
export async function inspect(root) {
  const p = paths(root)
  const version = JSON.parse(await readFile(p.package, 'utf8')).version
  const before = await readFile(p.patch, 'utf8')
  const after = removeOwnedPreviewBlock(before)
  // 此修复包只针对已核实的完整版本；不把真正 Preview 的执行边界解开。
  if (version !== '0.4.193') throw new Error('此修复包只适用于已核实的 0.4.193 完整版本；当前版本未改动。')
  if (/^\s*- id:\s*agent-loop\s*$/m.test(after) || after.includes('Workbench Mac Preview execution boundary')) {
    throw new Error('检测到非标准的执行模块配置，需要维护侧检查；未改动。')
  }
  return { ...p, version, before, after, needed: before !== after }
}
async function locked(root, fn) {
  const folder = paths(root).folder
  await mkdir(folder, { recursive: true, mode: 0o700 })
  const lock = join(folder, 'running')
  try { await mkdir(lock, { mode: 0o700 }) }
  catch { throw new Error('另一个修复正在进行，或上次修复被中断。请勿重复运行，交由维护侧检查。') }
  try { return await fn(folder) }
  finally { await rm(lock, { recursive: true, force: true }) }
}
export async function repair(root, runtime) {
  return locked(root, async folder => {
    const state = await inspect(root)
    await runtime.preflight()
    if (!state.needed) return { repaired: false, connected: await runtime.connect(), version: state.version }
    const backup = `profile-${Date.now()}.bak`
    await writeFile(join(folder, backup), state.before, { mode: 0o600, flag: 'wx' })
    const receipt = { version: state.version, backup, before: digest(state.before), after: digest(state.after) }
    await atomic(join(folder, 'receipt.json'), JSON.stringify(receipt))
    if (await readFile(state.patch, 'utf8') !== state.before) throw new Error('配置在检查后发生变化，未覆盖，请维护侧检查。')
    await atomic(state.patch, state.after)
    try {
      await runtime.restart()
      await runtime.ready()
    } catch {
      if (await readFile(state.patch, 'utf8') !== state.after) throw new Error('服务未恢复，且配置发生变化；备份已保存，未覆盖新改动。')
      await atomic(state.patch, state.before)
      try { await runtime.restart() } catch { /* 原配置已还原；不把服务启动失败报成成功。 */ }
      throw new Error('服务未能恢复，已自动还原修复前配置；请把结果交给维护侧。')
    }
    let connected = false
    try { connected = await runtime.connect() } catch { /* 配置修复和模型接通是两项独立结果。 */ }
    return { repaired: true, connected, version: state.version }
  })
}
export async function rollback(root, runtime) {
  return locked(root, async folder => {
    const p = paths(root)
    const receipt = JSON.parse(await readFile(join(folder, 'receipt.json'), 'utf8'))
    if (!/^profile-\d+\.bak$/.test(receipt.backup)) throw new Error('备份记录无效，未改动。')
    const installed = JSON.parse(await readFile(p.package, 'utf8')).version
    if (installed !== receipt.version) throw new Error('安装版本已经变化，不能还原旧版本的配置；未改动。')
    const current = await readFile(p.patch, 'utf8')
    const saved = await readFile(join(folder, receipt.backup), 'utf8')
    if (digest(current) !== receipt.after || digest(saved) !== receipt.before) throw new Error('配置或备份已发生变化，未覆盖，请维护侧检查。')
    await runtime.preflight()
    await atomic(p.patch, saved)
    await runtime.restart()
    await runtime.ready()
    return { restored: true }
  })
}

// Node fetch 直连回环，不经系统代理；只读取必要字段，不输出配置和凭据。
const base = 'http://127.0.0.1:8791'
async function request(path, post = false) {
  const response = await fetch(`${base}${path}`, { signal: AbortSignal.timeout(8000),
    ...(post ? { method: 'POST', headers: { 'content-type': 'application/json', Origin: base }, body: '{}' } : {}) })
  let body
  try { body = await response.json() } catch { body = {} }
  return { status: response.status, body }
}
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
export async function syncOfficialCredential(root, status, runtimeRoot = join(root, 'runtime')) {
  if (status.mode !== 'own' || !['https://api.deepseek.com', 'https://api.deepseek.com/v1'].includes(status.own_base_url?.replace(/\/+$/, ''))) return false
  const saved = JSON.parse(await readFile(join(root, 'workbench/credentials.json'), 'utf8'))
  const key = saved.keys?.deepseek
  if (typeof key !== 'string' || key.trim() === '') throw new Error('工作台尚未保存模型凭据，本次不能自动恢复。')
  // 使用已安装 DSH 的官方存储服务，遵守文件锁、格式、权限和热加载规则。
  const { createRequire } = await import('node:module')
  const require = createRequire(join(runtimeRoot, 'package.json'))
  const { Context } = await import(pathToFileURL(require.resolve('@deepseek-ai/cordis')).href)
  const { LocalCredentialProvider } = await import(pathToFileURL(require.resolve('@deepseek-ai/dsh-credentials-local')).href)
  const ctx = new Context()
  const fiber = ctx.plugin(LocalCredentialProvider, { path: join(root, '.credentials.yaml'), watch: false })
  try {
    await fiber
    const current = await ctx.credentials.resolve('DEEPSEEK_API_KEY')
    if (current?.value === key) return false
    if (current?.value) throw new Error('两处模型凭据不同，已保留现有配置，需要维护侧核对。')
    await ctx.credentials.set('DEEPSEEK_API_KEY', key)
    if ((await ctx.credentials.resolve('DEEPSEEK_API_KEY'))?.value !== key) throw new Error('模型凭据同步尚未生效。')
    return true
  } finally { await fiber.dispose() }
}

export async function waitForReply(sessionId, read = request, pause = sleep, attempts = 45) {
  const deadline = Date.now() + 90_000
  for (let i = 0; i < attempts && Date.now() < deadline; i++) {
    const view = await read('/onboarding/turns?after=0')
    if (view.status !== 200) return false
    const body = view.body
    if (body.session_id === sessionId) {
      if (body.failed || body.ended) return false
      // /turns 的种子标记也可能来自模型照念；真实回合必须有服务器序号与时间，界面 seed 不算。
      const replied = body.turns?.some(t => t.role === 'assistant' && t.kind !== 'error'
        && t.seq > 0 && typeof t.at === 'string' && typeof t.text === 'string' && t.text.trim())
      if (replied && body.busy === false) return true
    }
    if (i < attempts - 1) await pause(2000)
  }
  return false
}
export function localRuntime(root = join(homedir(), '.dsh')) {
  const label = `gui/${process.getuid()}/ai.deepseek.dsh`
  return {
    async preflight() {
      execFileSync('/bin/launchctl', ['print', label], { stdio: 'ignore' })
      const preview = await request('/preview/status')
      if (preview.status !== 404) throw new Error('运行中的服务不是已核实的完整版本，未改动。')
      const state = await request('/state')
      if (state.status !== 200 || !Array.isArray(state.body.sessions)) throw new Error('无法确认工作台状态，未改动。')
      if (state.body.sessions.some(s => s.agent === 'dsh' && ['running', 'waiting'].includes(s.status))) throw new Error('工作台还有正在执行或等待确认的任务；请完成后再运行修复。')
    },
    async restart() { execFileSync('/bin/launchctl', ['kickstart', '-k', label], { stdio: 'ignore' }) },
    async ready() {
      for (let i = 0; i < 45; i++) {
        await sleep(2000)
        try { if ((await request('/onboarding')).status === 200) return } catch { /* 等待服务重启。 */ }
      }
      throw new Error('服务未恢复')
    },
    async connect() {
      const model = await request('/model')
      if (model.status !== 200) return false
      await syncOfficialCredential(root, model.body)
      // 已安装运行时的凭据文件由 watcher 热加载；新会话前留出其去抖窗口。
      await sleep(1000)
      const detail = await request('/onboarding')
      if (detail.status !== 200) return false
      if (detail.body.done) throw new Error('引导已完成，无需重新运行引导修复。')
      // 后端会识别上一条失败会话，按已保存进度创建新的会话，不代答用户的问题。
      const opened = await request('/onboarding/session', true)
      if (opened.status !== 200 || typeof opened.body.session_id !== 'string' || !opened.body.session_id.trim()) return false
      return await waitForReply(opened.body.session_id)
    },
  }
}

async function main() {
  const root = join(homedir(), '.dsh')
  const action = process.argv[2]
  if (action === '--check') {
    const s = await inspect(root)
    console.log(JSON.stringify({ version: s.version, repairNeeded: s.needed }))
    return
  }
  if (action !== '--repair' && action !== '--rollback') throw new Error('请选择修复或还原入口。')
  const result = action === '--repair' ? await repair(root, localRuntime()) : await rollback(root, localRuntime())
  console.log(result.restored ? '已还原修复前的配置。'
    : result.connected ? '已收到模型的真实回复，首次对话已恢复。版本未更换，已填写的内容保留。回到工作台即可继续；如果页面仍显示旧错误，重新提交刚才那句话。'
    : '修复检查已完成，但尚未收到模型的有效回复，不能确认恢复。版本和数据保留，请将此结果交给维护侧继续排查。')
  if (!result.restored && !result.connected) process.exitCode = 2
}
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  main().catch(error => {
    // 系统异常可能包含敏感路径或请求内容；界面只输出本文件定义的处理说明。
    const safe = /[\u4e00-\u9fff]/.test(error.message) ? error.message : '修复未完成。未更换版本；请将此结果交给维护侧检查。'
    console.error(safe)
    process.exitCode = 1
  })
}
