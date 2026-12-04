// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { nodeSetupIo } from '../src/server/setup/io.ts'
import { repairProfileStore } from '../src/server/setup/profileStoreRecovery.ts'
async function fixture(run: (dir: string, io: ReturnType<typeof nodeSetupIo>) => Promise<void>) {
 const dir = await mkdtemp(join(tmpdir(), 'wb-store-recovery-'))
 await mkdir(join(dir, 'node_modules'))
 await writeFile(join(dir, 'node_modules/old'), 'working')
 await writeFile(join(dir, 'package.json'), '{"name":"user-profile"}')
 await writeFile(join(dir, 'pnpm-lock.yaml'), 'lockfileVersion: 9')
 try { await run(dir, nodeSetupIo()) } finally { await rm(dir, { recursive: true, force: true }) }
}
describe('profile store recovery', () => {
 it('rebuilds using pinned pnpm without changing manifest or lockfile', async () => fixture(async (dir, io) => {
  const calls: string[][] = [], notes: string[] = []
  io.exec = async cmd => { calls.push([...cmd]); await mkdir(join(dir, 'node_modules')); await writeFile(join(dir, 'node_modules/new'), 'rebuilt'); return { ok: true, code: 0, out: '' } }
  await repairProfileStore({ io, profileDir: dir, pnpmBin: '/bundled/pnpm', env: {}, timeoutMs: 5000, note: n => notes.push(n), log: () => {} })
  expect(calls[0]).toEqual(['/bundled/pnpm', 'install', '--frozen-lockfile', '--ignore-scripts'])
  expect(await readFile(join(dir, 'node_modules/new'), 'utf8')).toBe('rebuilt')
  expect(await readFile(join(dir, 'package.json'), 'utf8')).toBe('{"name":"user-profile"}')
  expect(await io.stat(join(dir, 'node_modules.install-backup'))).toBeUndefined()
  expect(notes.join('')).not.toMatch(/pnpm|profile|退出码/)
 }))
 it('restores the old dependency tree on rebuild failure', async () => fixture(async (dir, io) => {
  io.exec = async () => { await mkdir(join(dir, 'node_modules')); await writeFile(join(dir, 'node_modules/partial'), 'partial'); return { ok: false, code: 1, out: 'offline' } }
  await expect(repairProfileStore({ io, profileDir: dir, pnpmBin: '/bundled/pnpm', env: {}, timeoutMs: 5000, note: () => {}, log: () => {} })).rejects.toThrow('安装')
  expect(await readFile(join(dir, 'node_modules/old'), 'utf8')).toBe('working')
  expect(await io.stat(join(dir, 'node_modules/partial'))).toBeUndefined()
 }))
 it('does not overwrite a previous recovery backup', async () => fixture(async (dir, io) => {
  await mkdir(join(dir, 'node_modules.install-backup'))
  await writeFile(join(dir, 'node_modules.install-backup/previous'), 'keep')
  io.exec = async () => { throw new Error('must not run') }
  await expect(repairProfileStore({ io, profileDir: dir, pnpmBin: '/bundled/pnpm', env: {}, timeoutMs: 5000, note: () => {}, log: () => {} })).rejects.toThrow()
  expect(await readFile(join(dir, 'node_modules.install-backup/previous'), 'utf8')).toBe('keep')
 }))
})

it('keeps a failed repair budget across a new invocation', async () => fixture(async (dir, io) => {
 let calls = 0
 io.exec = async () => { calls++; return { ok: false, code: 1, out: 'offline' } }
 const options = { io, profileDir: dir, pnpmBin: '/pnpm', env: {}, timeoutMs: 1, note: () => {}, log: () => {} }
 await expect(repairProfileStore(options)).rejects.toThrow()
 await expect(repairProfileStore(options)).rejects.toThrow()
 expect(calls).toBe(1)
 expect(await readFile(join(dir, 'node_modules/old'), 'utf8')).toBe('working')
}))
it('restores an interrupted owned repair before allowing plugin installation', async () => fixture(async (dir, io) => {
 const { resumeProfileStoreRecovery } = await import('../src/server/setup/profileStoreRecovery.ts')
 await io.rename(join(dir, 'node_modules'), join(dir, 'node_modules.install-backup'))
 await mkdir(join(dir, 'node_modules'))
 await writeFile(join(dir, 'node_modules/partial'), 'incomplete')
 await writeFile(join(dir, '.install-store-recovery.json'), JSON.stringify({ version: 1, phase: 'rebuilding' }))
 await resumeProfileStoreRecovery(io, dir)
 expect(await readFile(join(dir, 'node_modules/old'), 'utf8')).toBe('working')
 expect(await io.stat(join(dir, 'node_modules/partial'))).toBeUndefined()
}))
it('refuses corrupt recovery records without deleting anything', async () => fixture(async (dir, io) => {
 const { resumeProfileStoreRecovery } = await import('../src/server/setup/profileStoreRecovery.ts')
 await writeFile(join(dir, '.install-store-recovery.json'), '{')
 await expect(resumeProfileStoreRecovery(io, dir)).rejects.toThrow()
 expect(await readFile(join(dir, 'node_modules/old'), 'utf8')).toBe('working')
}))

it('a fresh Node process cannot reset an unresolved repair budget', async () => fixture(async (dir, io) => {
 const { execFile } = await import('node:child_process')
 const { promisify } = await import('node:util')
 await writeFile(join(dir, '.install-store-recovery.json'), JSON.stringify({ version: 1, phase: 'rolled_back' }))
 const moduleURL = new URL('../src/server/setup/profileStoreRecovery.ts', import.meta.url).href
 const ioURL = new URL('../src/server/setup/io.ts', import.meta.url).href
 const script = `
  import {repairProfileStore} from ${JSON.stringify(moduleURL)};
  import {nodeSetupIo} from ${JSON.stringify(ioURL)};
  const io=nodeSetupIo(); io.exec=async()=>{throw new Error('unexpected command')};
  try { await repairProfileStore({io,profileDir:${JSON.stringify(dir)},pnpmBin:'/unused',env:{},timeoutMs:1,note:()=>{},log:()=>{}}); process.exit(1) }
  catch(error) { if(error.code!=='INSTALLER_RECOVERY_MANUAL') throw error; console.log('budget retained') }
 `
 const result = await promisify(execFile)(process.execPath, ['--input-type=module', '-e', script])
 expect(result.stdout).toContain('budget retained')
 expect(await readFile(join(dir, 'node_modules/old'), 'utf8')).toBe('working')
}))
