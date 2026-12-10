import type { SetupIo } from './io.ts'

interface RecoveryOptions {
  io: SetupIo
  profileDir: string
  pnpmBin: string
  env: Record<string, string>
  timeoutMs: number
  note: (text: string) => void
  log: (text: string) => void
}

/** A store mismatch is a local installation conflict, not a registry outage. */
export function hasProfileStoreMismatch(output: string): boolean {
  return /\bERR_PNPM_UNEXPECTED_STORE\b/.test(output)
}

export class ProfileRecoveryError extends Error { readonly code = 'INSTALLER_RECOVERY_MANUAL' }

type RecoveryPhase = 'rebuilding' | 'repaired' | 'rolled_back'
const recordPath = (dir: string): string => `${dir}/.install-store-recovery.json`
async function readRecovery(io: SetupIo, dir: string): Promise<RecoveryPhase | undefined> {
  const raw = await io.readFile(recordPath(dir))
  if (raw === undefined) return undefined
  try {
    const state = JSON.parse(raw) as { version?: number, phase?: RecoveryPhase }
    if (state.version === 1 && ['rebuilding', 'repaired', 'rolled_back'].includes(state.phase ?? '')) return state.phase
  } catch { /* Unknown ownership must not authorize removing a dependency tree. */ }
  throw new ProfileRecoveryError('上次安装的恢复记录无法确认。请查看问题信息并联系支持，原有文件未改动。')
}
async function saveRecovery(io: SetupIo, dir: string, phase: RecoveryPhase): Promise<void> {
  const path = recordPath(dir)
  await io.writeFile(`${path}.tmp`, JSON.stringify({ version: 1, phase }), 0o600)
  if (!(await io.rename(`${path}.tmp`, path)).ok) throw new ProfileRecoveryError('无法保存安装恢复记录，已停止自动处理。请联系支持。')
}
/** Resume only our own interrupted rebuild, retaining its consumed recovery budget. */
export async function resumeProfileStoreRecovery(io: SetupIo, dir: string): Promise<void> {
  const phase = await readRecovery(io, dir)
  const modules = `${dir}/node_modules`, backup = `${modules}.install-backup`
  if (await io.stat(backup)) {
    if (phase !== 'rebuilding') throw new ProfileRecoveryError('上次安装的恢复文件仍在，已停止安装。请查看问题信息并联系支持。')
    await io.rmrf(modules)
    if (!(await io.rename(backup, modules)).ok) throw new ProfileRecoveryError('上次安装未能恢复，原有文件仍保留在本机。请联系支持。')
    await saveRecovery(io, dir, 'rolled_back')
  }
  else if (phase === 'rebuilding') {
    // The rename may not have started, or rollback finished before the record write.
    if (!await io.stat(modules)) throw new ProfileRecoveryError('安装恢复未完成。请查看问题信息并联系支持。')
    await saveRecovery(io, dir, 'rolled_back')
  }
}
/** Only a successful real plugin-add resolves the incident and resets its budget. */
export async function completeProfileStoreRecovery(io: SetupIo, dir: string): Promise<void> {
  if (await readRecovery(io, dir) !== undefined) await io.rmrf(recordPath(dir))
}

/** Rebuild only generated dependencies; preserve the profile and keep rollback until verified. */
export async function repairProfileStore(o: RecoveryOptions): Promise<void> {
  await resumeProfileStoreRecovery(o.io, o.profileDir)
  if (await readRecovery(o.io, o.profileDir) !== undefined) {
    throw new ProfileRecoveryError('已尝试自动处理，但安装仍未完成。请查看问题信息并联系支持，无需反复重试。')
  }
  const modules = `${o.profileDir}/node_modules`
  const backup = `${modules}.install-backup`
  if (await o.io.stat(backup)) {
    throw new ProfileRecoveryError('上次安装的恢复记录仍在，已保留原有文件。请联系支持人员协助恢复。')
  }
  if (!await o.io.stat(modules) || !await o.io.readFile(`${o.profileDir}/pnpm-lock.yaml`)) {
    throw new ProfileRecoveryError('安装记录不完整，无法安全恢复。请联系支持人员协助处理。')
  }
  await saveRecovery(o.io, o.profileDir, 'rebuilding')
  o.note('正在修复之前的安装，请稍候。完成后会自动继续。')
  const moved = await o.io.rename(modules, backup)
  if (!moved.ok) {
    o.log(`Cannot back up profile dependencies: ${moved.message}`)
    throw new ProfileRecoveryError('暂时无法保存原有安装，未改动已有文件。请关闭其他安装窗口后再试。')
  }
  try {
    const result = await o.io.exec([o.pnpmBin, 'install', '--frozen-lockfile', '--ignore-scripts'], {
      cwd: o.profileDir, env: { ...o.env, CI: 'true' }, timeoutMs: o.timeoutMs, onLine: o.log,
    })
    if (!result.ok) {
      o.log(result.out)
      throw new ProfileRecoveryError('自动修复未能完成，已恢复原有安装。请稍后继续安装；若仍失败，请联系支持人员。')
    }
    if (!await o.io.stat(modules)) throw new ProfileRecoveryError('安装检查未通过，已恢复原有安装。请联系支持人员。')
  }
  catch (error) {
    await o.io.rmrf(modules)
    const restored = await o.io.rename(backup, modules)
    if (!restored.ok) {
      o.log(`Cannot restore profile dependencies: ${restored.message}`)
      throw new ProfileRecoveryError('安装恢复未完成，原有文件已保留。请联系支持人员协助恢复。')
    }
    await saveRecovery(o.io, o.profileDir, 'rolled_back')
    throw error
  }
  await o.io.rmrf(backup)
  await saveRecovery(o.io, o.profileDir, 'repaired')
  o.note('已修复之前的安装，正在继续。')
}
