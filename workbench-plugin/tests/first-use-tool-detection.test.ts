import { expect, it } from 'vitest'
import { resolveAgentCli } from '../src/server/agentDispatch.ts'
import { findCodexBinary } from '../src/server/engine/adapters/codex.ts'
import { createCliLoginProbe } from '../src/server/agentCapsIo.ts'

it('finds the existing bundle layout in user Applications and uses the same resolver for protocol execution', () => {
  const bin = '/Users/fixture/Applications/Codex.app/Contents/Resources/codex-cli/bin/codex'
  const exists = (file: string) => file === bin
  expect(resolveAgentCli('codex', { home: '/Users/fixture', pathEnv: '/usr/bin', exists })).toMatchObject({ found: true, bin })
  expect(findCodexBinary('/usr/bin', exists, '/Users/fixture')).toBe(bin)
})
it('distinguishes an unusable binary and a timed out detection from missing login', async () => {
  const binOf = () => '/fixture/codex'
  const broken = createCliLoginProbe({ binOf, exec: async () => ({ code: null, stdout: '', stderr: '', failure: 'launch' }) })
  const timeout = createCliLoginProbe({ binOf, exec: async () => ({ code: null, stdout: '', stderr: '', failure: 'timeout' }) })
  expect(await broken('codex')).toMatchObject({ login: 'unknown', executable: false })
  expect(await timeout('codex')).toMatchObject({ login: 'unknown', executable: true, note: expect.stringContaining('超时') })
})
