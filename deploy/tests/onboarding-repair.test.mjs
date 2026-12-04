import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { repair, rollback, inspect } from '../onboarding-repair.mjs'
const block = '# Workbench Mac Preview execution boundary\n- id: agent-loop\n  disabled: true\n'
async function fixture(fn, version = '0.4.193') {
  const root = await mkdtemp(join(tmpdir(), 'onboarding-repair-'))
  const profile = join(root, 'profiles/web')
  await mkdir(join(profile, 'node_modules/@ben/dsh-workbench'), { recursive: true })
  await writeFile(join(profile, 'node_modules/@ben/dsh-workbench/package.json'), JSON.stringify({ version }))
  await writeFile(join(profile, 'cordis.patch.yml'), block + '- id: custom\n  config:\n    value: unchanged\n')
  const runtime = { preflight: async () => {}, restart: async () => {}, ready: async () => {}, connect: async () => true }
  try { await fn({ root, profile, runtime, original: await readFile(join(profile, 'cordis.patch.yml'), 'utf8') }) }
  finally { await rm(root, { recursive: true, force: true }) }
}
test('只清理自有块、保留版本，备份可回退，重复运行不重复重启', () => fixture(async f => {
  let restarts = 0; f.runtime.restart = async () => { restarts++ }
  const result = await repair(f.root, f.runtime)
  assert.equal(result.connected, true)
  assert.equal((await inspect(f.root)).version, '0.4.193')
  assert.equal(await readFile(join(f.profile, 'cordis.patch.yml'), 'utf8'), f.original.replace(block, ''))
  await repair(f.root, f.runtime); assert.equal(restarts, 1)
  await rollback(f.root, f.runtime)
  assert.equal(await readFile(join(f.profile, 'cordis.patch.yml'), 'utf8'), f.original)
}))
test('真正 Preview 版本不解除限制', () => fixture(async f => {
  await assert.rejects(repair(f.root, f.runtime), /版本/)
  assert.equal(await readFile(join(f.profile, 'cordis.patch.yml'), 'utf8'), f.original)
}, '0.4.197-preview.6'))
test('手工禁用、未知变体不修改', () => fixture(async f => {
  for (const text of ['- id: agent-loop\n  disabled: true\n', block.replace('  disabled: true', '  disabled: true\n  config: {}')]) {
    await writeFile(join(f.profile, 'cordis.patch.yml'), text)
    await assert.rejects(repair(f.root, f.runtime), /配置/)
    assert.equal(await readFile(join(f.profile, 'cordis.patch.yml'), 'utf8'), text)
  }
}))
test('服务恢复失败自动还原配置', () => fixture(async f => {
  f.runtime.ready = async () => { throw new Error('test') }
  await assert.rejects(repair(f.root, f.runtime), /还原/)
  assert.equal(await readFile(join(f.profile, 'cordis.patch.yml'), 'utf8'), f.original)
}))
test('预检失败不修改文件', () => fixture(async f => {
  f.runtime.preflight = async () => { throw new Error('busy') }
  await assert.rejects(repair(f.root, f.runtime), /busy/)
  assert.equal(await readFile(join(f.profile, 'cordis.patch.yml'), 'utf8'), f.original)
}))
test('修复后会话仍失败不得声称对话恢复', () => fixture(async f => {
  f.runtime.connect = async () => false
  const result = await repair(f.root, f.runtime)
  assert.equal(result.connected, false)
  assert.equal(result.repaired, true)
}))
test('回退不覆盖修复后的用户改动', () => fixture(async f => {
  await repair(f.root, f.runtime)
  await writeFile(join(f.profile, 'cordis.patch.yml'), '# user change\n')
  await assert.rejects(rollback(f.root, f.runtime), /变化/)
  assert.equal(await readFile(join(f.profile, 'cordis.patch.yml'), 'utf8'), '# user change\n')
}))
test('安装版本已变化时禁止用旧备份回退', () => fixture(async f => {
  await repair(f.root, f.runtime)
  const current = await readFile(join(f.profile, 'cordis.patch.yml'), 'utf8')
  await writeFile(join(f.profile, 'node_modules/@ben/dsh-workbench/package.json'), JSON.stringify({ version: '0.4.198' }))
  await assert.rejects(rollback(f.root, f.runtime), /版本/)
  assert.equal(await readFile(join(f.profile, 'cordis.patch.yml'), 'utf8'), current)
}))
test('通过符号链接启动仍执行主入口，不静默退出', async () => {
  const { symlink } = await import('node:fs/promises')
  const { spawnSync } = await import('node:child_process')
  const { fileURLToPath } = await import('node:url')
  const root = await mkdtemp(join(tmpdir(), 'repair-entry-'))
  try {
    const link = join(root, 'repair.mjs')
    await symlink(fileURLToPath(new URL('../onboarding-repair.mjs', import.meta.url)), link)
    const result = spawnSync(process.execPath, [link, '--invalid'], { encoding: 'utf8' })
    assert.equal(result.status, 1)
    assert.match(result.stderr, /请选择修复或还原入口/)
  } finally { await rm(root, { recursive: true, force: true }) }
})
test('只有会话ID但尚无真实回复，不能报成功', async () => {
  const { waitForReply } = await import('../onboarding-repair.mjs')
  const result = await waitForReply('s1', async () => ({ status: 200, body: { session_id: 's1', busy: true, turns: [] } }), async () => {}, 2)
  assert.equal(result, false)
})
test('种子句不是模型回复；错误回合立即失败', async () => {
  const { waitForReply } = await import('../onboarding-repair.mjs')
  for (const body of [
    { session_id: 's1', turns: [{ role: 'assistant', kind: 'seed', text: '预设问题' }] },
    { session_id: 's1', failed: true, turns: [{ role: 'assistant', kind: 'error', text: '失败' }] },
  ]) assert.equal(await waitForReply('s1', async () => ({ status: 200, body }), async () => {}, 1), false)
})
test('同一会话有真实回复且回合结束才通过', async () => {
  const { waitForReply } = await import('../onboarding-repair.mjs')
  assert.equal(await waitForReply('s1', async () => ({ status: 200, body: { session_id: 's1', busy: false, turns: [{ seq: 1, at: '2026-11-18T10:00:00Z', role: 'assistant', text: '真实回复' }] } }), async () => {}, 1), true)
})
test('使用真实DSH存储服务补齐缺失凭据，保留其他字段与0600权限', { skip: !process.env.DSH_REPAIR_RUNTIME }, () => fixture(async f => {
  const { syncOfficialCredential } = await import('../onboarding-repair.mjs')
  const { stat } = await import('node:fs/promises')
  await mkdir(join(f.root, 'workbench'))
  await writeFile(join(f.root, 'workbench/credentials.json'), JSON.stringify({ keys: { deepseek: 'test-local-only' } }))
  const file = join(f.root, '.credentials.yaml')
  await writeFile(file, 'version: 1\nrefs:\n  OTHER: preserved\n', { mode: 0o600 })
  const status = { mode: 'own', own_base_url: 'https://api.deepseek.com/v1' }
  assert.equal(await syncOfficialCredential(f.root, status, process.env.DSH_REPAIR_RUNTIME), true)
  assert.match(await readFile(file, 'utf8'), /OTHER: preserved/)
  assert.equal((await stat(file)).mode & 0o777, 0o600)
  assert.equal(await syncOfficialCredential(f.root, status, process.env.DSH_REPAIR_RUNTIME), false)
  await writeFile(join(f.root, 'workbench/credentials.json'), JSON.stringify({ keys: { deepseek: 'another-test-value' } }))
  await assert.rejects(syncOfficialCredential(f.root, status, process.env.DSH_REPAIR_RUNTIME), /两处模型凭据不同/)
}))
test('非官方端点不写入官方凭据通道', () => fixture(async f => {
  const { syncOfficialCredential } = await import('../onboarding-repair.mjs')
  assert.equal(await syncOfficialCredential(f.root, { mode: 'own', own_base_url: 'https://example.test/v1' }), false)
}))
