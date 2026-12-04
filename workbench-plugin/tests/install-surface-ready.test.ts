import { readFileSync } from 'node:fs'
// @vitest-environment node
import { expect, it } from 'vitest'
import { installSurfaceReady } from '../src/client/shell.ts'
it('does not hand off while initial account or first-use state is unresolved', () => {
 expect(installSurfaceReady({ loaded: false, stale: false, accountKnown: true, loginRequired: false, firstRun: false, phase: 'ready' })).toBe(false)
 expect(installSurfaceReady({ loaded: true, stale: false, accountKnown: false, loginRequired: false, firstRun: false, phase: 'ready' })).toBe(false)
 expect(installSurfaceReady({ loaded: true, stale: false, accountKnown: true, loginRequired: false, firstRun: undefined, phase: 'ready' })).toBe(false)
})
it('accepts a usable login, first-use or existing workbench without requiring a model', () => {
 for (const state of [{ loginRequired: true, firstRun: undefined, phase: 'loading' }, { loginRequired: false, firstRun: true, phase: 'loading' }, { loginRequired: false, firstRun: false, phase: 'ready' }]) {
  expect(installSurfaceReady({ loaded: true, stale: false, accountKnown: true, ...state })).toBe(true)
 }
 expect(installSurfaceReady({ loaded: true, stale: true, accountKnown: true, loginRequired: false, firstRun: false, phase: 'ready' })).toBe(false)
})

it('keeps native installer and shell handoff contracts identical', () => {
 const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
 expect(source('../../installer-app/Sources/InstallHandoff.swift')).toBe(source('../../workbench-app/Sources/InstallHandoff.swift'))
})
