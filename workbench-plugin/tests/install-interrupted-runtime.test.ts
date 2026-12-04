// @vitest-environment node
import { expect, it } from 'vitest'
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { nodeSetupIo } from '../src/server/setup/io.ts'
import { resumeInterruptedRuntime } from '../src/server/setup/install.ts'
it('restores the existing rollback tree before a restarted installation can build again', async () => {
 const dir = await mkdtemp(join(tmpdir(), 'wb-runtime-resume-'))
 const io = nodeSetupIo(), current = join(dir, 'runtime'), previous = join(dir, 'runtime-prev')
 try {
  await mkdir(join(previous, 'node_modules/@deepseek-ai/dsh/lib'), { recursive: true })
  await writeFile(join(previous, 'node_modules/@deepseek-ai/dsh/lib/bin.js'), 'old runtime')
  await resumeInterruptedRuntime(io, current, previous)
  expect(await readFile(join(current, 'node_modules/@deepseek-ai/dsh/lib/bin.js'), 'utf8')).toBe('old runtime')
  expect(await io.stat(previous)).toBeUndefined()
  await mkdir(previous)
  await writeFile(join(previous, 'keep'), 'previous')
  await resumeInterruptedRuntime(io, current, previous)
  expect(await readFile(join(previous, 'keep'), 'utf8')).toBe('previous')
 } finally { await rm(dir, { recursive: true, force: true }) }
})
it('keeps an unverified rollback tree and stops instead of destroying it', async () => {
 const dir = await mkdtemp(join(tmpdir(), 'wb-runtime-resume-'))
 try {
  const io = nodeSetupIo(), previous = join(dir, 'runtime-prev')
  await mkdir(previous); await writeFile(join(previous, 'keep'), 'keep')
  await expect(resumeInterruptedRuntime(io, join(dir, 'runtime'), previous)).rejects.toThrow()
  expect(await readFile(join(previous, 'keep'), 'utf8')).toBe('keep')
 } finally { await rm(dir, { recursive: true, force: true }) }
})
