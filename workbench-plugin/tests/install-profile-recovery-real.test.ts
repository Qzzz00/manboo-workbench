// @vitest-environment node
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { expect, it } from 'vitest'
import { nodeSetupIo } from '../src/server/setup/io.ts'
import { hasProfileStoreMismatch, repairProfileStore } from '../src/server/setup/profileStoreRecovery.ts'
import { LOCKED_PNPM_VERSION } from '../src/server/setup/paths.ts'
import { dshNode } from './support/dshRuntime.ts'
const node = dshNode()
const pnpm = join(homedir(), '.dsh/node/bin/pnpm')
const dsh = join(process.env.WB_DSH_RUNTIME ?? join(homedir(), '.dsh/runtime'), 'node_modules/@deepseek-ai/dsh/lib/bin.js')
it.skipIf(!existsSync(pnpm) || !existsSync(dsh))('real DSH: stale store → recovery → successful add without changing user configuration', async () => {
 const dir = await mkdtemp(join(tmpdir(), 'wb-real-store-regression-'))
 const profile = join(dir, 'profiles/web')
 const env = { HOME: dir, DSH_HOME: dir, PATH: `${dirname(node)}:/usr/bin:/bin`, CI: 'true' }
 try {
  await mkdir(profile, { recursive: true }); await mkdir(join(dir, 'package'))
  await writeFile(join(dir, 'package/package.json'), JSON.stringify({ name: 'wb-store-fixture', version: '1.0.0', main: 'index.js' }))
  await writeFile(join(dir, 'package/index.js'), 'module.exports = function () {}')
  await writeFile(join(profile, 'package.json'), JSON.stringify({ name: 'wb-profile', private: true }))
  execFileSync('/usr/bin/tar', ['-czf', join(dir, 'fixture.tgz'), '-C', dir, 'package'])
  expect(execFileSync(pnpm, ['--version'], { env, encoding: 'utf8' }).trim()).toBe(LOCKED_PNPM_VERSION)
  execFileSync(pnpm, ['add', join(dir, 'fixture.tgz'), '--offline', '--ignore-scripts', '--store-dir', join(dir, 'old-store')], { cwd: profile, env, stdio: 'pipe' })
  const config = await readFile(join(profile, 'package.json'), 'utf8')
  const args = [dsh, 'plugin', '--profile', 'web', 'add', join(dir, 'fixture.tgz')]
  let failed = false
  try { execFileSync(node, args, { cwd: dir, env, stdio: 'pipe', timeout: 30_000 }) }
  catch (error) { const e = error as { stdout?: Buffer, stderr?: Buffer }; failed = hasProfileStoreMismatch(String(e.stdout) + String(e.stderr)) }
  expect(failed).toBe(true)
  await repairProfileStore({ io: nodeSetupIo(), profileDir: profile, pnpmBin: pnpm, env, timeoutMs: 30_000, note: () => {}, log: () => {} })
  execFileSync(node, args, { cwd: dir, env, stdio: 'pipe', timeout: 30_000 })
  expect(await readFile(join(profile, 'package.json'), 'utf8')).toBe(config)
  expect(execFileSync(node, ['-e', 'console.log(typeof require("wb-store-fixture"))'], { cwd: profile, env, encoding: 'utf8' }).trim()).toBe('function')
 } finally { await rm(dir, { recursive: true, force: true }) }
}, 90_000)
