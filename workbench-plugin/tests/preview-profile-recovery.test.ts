// @vitest-environment node
import { expect, it } from 'vitest'
import { renderProfilePatch } from '../src/server/setup/install.ts'
it('完整版本安装清理自己遗留的 Preview 禁用块，并保留用户配置', () => {
  const extra = '- id: custom\n  config:\n    enabled: true\n'
  const out = renderProfilePatch('# Workbench Mac Preview execution boundary\n- id: agent-loop\n  disabled: true\n' + extra)
  expect(out).not.toContain('Workbench Mac Preview execution boundary')
  expect(out).not.toContain('id: agent-loop')
  expect(out).toContain(extra)
  expect(renderProfilePatch(out)).toBe(out)
})
it('用户自行禁用不擅自解除', () => {
  const row = '- id: agent-loop\n  disabled: true\n'
  expect(renderProfilePatch(row)).toContain(row)
})
