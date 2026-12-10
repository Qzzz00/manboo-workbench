// @vitest-environment node
import { it, expect } from 'vitest'
import { mkdtemp, mkdir, writeFile, symlink, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
const exec = promisify(execFile)
it('does not accept an interrupted Node extraction just because node starts', async () => {
 const dir = await mkdtemp(join(tmpdir(), 'wb-stage0-resume-'))
 const resources = join(dir, 'resources'), dsh = join(dir, '.dsh'), marker = join(dir, 'kernel-ran')
 try {
  await mkdir(join(resources, 'kernel'), { recursive: true })
  await mkdir(join(dsh, 'node/bin'), { recursive: true })
  await symlink(process.execPath, join(dsh, 'node/bin/node'))
  await writeFile(join(resources, 'node-source.env'), 'NODE_VERSION=24\nNODE_TARBALL_NAME=test.tgz\nNODE_SHA256=test\nNODE_URLS=""\nMIN_NODE_MAJOR=20\n')
  await writeFile(join(resources, 'kernel/install-from-bundle.mjs'), `import {writeFileSync} from 'node:fs';writeFileSync(${JSON.stringify(marker)},'ran')`)
  const args = [fileURLToPath(new URL('../../deploy/installer/stage0.sh', import.meta.url)), '--home', dir, '--dsh-home', dsh, '--resources', resources, '--json']
  await expect(exec('/bin/bash', args, { env: { ...process.env, WORKBENCH_INSTALL_LOG: join(dir, 'install.log') } })).rejects.toThrow()
  await expect(stat(marker)).rejects.toThrow()
  await mkdir(join(dsh, 'node/lib/node_modules/npm/bin'), { recursive: true })
  await writeFile(join(dsh, 'node/lib/node_modules/npm/bin/npm-cli.js'), 'console.log("test fixture")')
  await exec('/bin/bash', args, { env: { ...process.env, WORKBENCH_INSTALL_LOG: join(dir, 'install.log') } })
  expect((await stat(marker)).isFile()).toBe(true)
 } finally { await rm(dir, { recursive: true, force: true }) }
})
