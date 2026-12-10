import { useId, useRef, useState } from 'react'
import {
  ACQUAINTANCE_EXPERIENCE_LABELS, acquaintanceRecommendation, canOfferAcquaintanceExperience,
  continuousConsentPending, acquaintanceConsentPending, type Acquaintance, type AcquaintanceExperience,
} from '../../firstAcquaintance.ts'
import { acquaintanceConsent, chooseExperience, sayOnboarding } from './firstRunApi.ts'

const experienceDescriptions: Record<AcquaintanceExperience, string> = {
  morning: '告诉我你感兴趣的方向，我会帮你留意值得关注的资讯。',
  delegate: '把你正在做的事情交给我，我们一起往前推进。',
}

const ranges: Record<string, string> = {
  claude: '~/.claude/projects/*/memory/ 中的 Markdown 记忆、~/.claude/CLAUDE.md 和工作目录的 CLAUDE.md',
  codex: '~/.codex/memories/ 中的 Markdown 记忆、~/.codex/AGENTS.md',
  kimi: '~/.kimi/memory/ 和 ~/Library/Application Support/Kimi/memory/ 中的 Markdown 记忆、~/.kimi/AGENTS.md',
}
export function AcquaintanceActions({ value, baseUrl, fetchImpl, onRefresh, onChosen, onMorning }: {
  value: Acquaintance, baseUrl: string, fetchImpl: typeof fetch, onRefresh: () => Promise<void>, onChosen: () => void, onMorning?: () => void | Promise<void>
}) {
  const families = value.memory_sources ?? []
  const detailsId = useId()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const inFlight = useRef(false)
  async function act(work: () => Promise<void>) {
    if (inFlight.current) return
    inFlight.current = true; setBusy(true); setError('')
    try { await work() } catch (err) { setError(err instanceof Error ? err.message : '刚才没能保存，请再试一次。') }
    finally { inFlight.current = false; setBusy(false) }
  }
  async function consent(kind: 'once' | 'continuous', allowed: boolean) {
    await act(async () => {
      const result = await acquaintanceConsent(baseUrl, kind, allowed, fetchImpl)
      if (!result.ok) throw new Error('刚才没能读取资料。可以重试，也可以先继续。')
      await onRefresh()
      await sayOnboarding(baseUrl, kind === 'once' ? (allowed ? '可以，看看吧' : '暂时不用') : (allowed ? '好，以后也帮我跟进' : '这次就好'), fetchImpl)
    })
  }
  const names = families.map(one => one.label).join('、')
  const askOnce = acquaintanceConsentPending(value)
  const askContinuous = continuousConsentPending(value)
  const experiences: AcquaintanceExperience[] = acquaintanceRecommendation(value.background) === 'morning'
    ? ['morning', 'delegate'] : ['delegate', 'morning']
  const choose = (path: AcquaintanceExperience) => { void act(async () => {
    await chooseExperience(baseUrl, path, fetchImpl, true)
    if (path === 'morning') await onMorning?.()
    else onChosen()
  }) }
  if (value.experience === 'morning') return null
  return <section className="ben-wb__firstrun-step" aria-label="接着一起工作">
    {askOnce && <>
      {value.memory_check !== 'ready' && <p className="ben-wb__firstrun-hint">暂时没能确认有哪些工作资料，可以先不读取，接着聊。</p>}
      {families.length > 0 && <p className="ben-wb__firstrun-sub">我发现你之前用 {names} 保存过一些工作资料。可以让我看看吗？这样你就不用从头介绍了。</p>}
      <p className="ben-wb__firstrun-hint">仅读取本次，不读取聊天记录。资料可能包含其他项目的内容，整理时可能发送给你所使用的 AI 模型。</p>
      <details className="ben-wb__firstrun-hint"><summary>会看哪些资料？</summary>
        {families.map(one => <p key={one.family}>{one.label}：发现 {one.count} 份。{ranges[one.family] ?? '本机记忆及规则文件'}。</p>)}
        <p>范围为 Claude、Codex、Kimi 保存在本机的记忆和规则文件；不按项目或来源筛选，不读取聊天正文或数据库。本次同意不包含持续更新。</p>
      </details>
      <div className="ben-wb__firstrun-row">
        <button className="ben-wb__firstrun-go" disabled={busy || families.length === 0} onClick={() => { void consent('once', true) }}>{value.once === 'failed' || value.once === 'reading' ? '再试一次' : '可以，看看吧'}</button>
        <button className="ben-wb__firstrun-alt" disabled={busy} onClick={() => { void consent('once', false) }}>暂时不用</button>
      </div>
    </>}
    {askContinuous && <details className="ben-wb__firstrun-hint"><summary>以后也帮我跟进资料更新</summary>
      <p className="ben-wb__firstrun-sub">以后也需要我在日常工作整理时检查资料更新吗？这样下次一起工作时，就能接着新的进展继续。</p>
      <p className="ben-wb__firstrun-hint">默认关闭。可能涉及其他项目的资料，整理时可能发送给你使用的 AI 模型。不读取聊天记录，你可以随时关闭。</p>
      <details className="ben-wb__firstrun-hint"><summary>了解范围和关闭方式</summary>
        <p>在开工汇报前及下班整理时，检查 Claude、Codex、Kimi 的本机记忆和规则文件，包括之后新增的资料；不是实时跟踪。与本次读取分别授权，不按项目或来源筛选。</p>
        {Object.entries(ranges).map(([family, range]) => <p key={family}>{range}</p>)}
        <p>在设置 → 体检与修复 → 各家 Agent 的记忆中关闭。关闭后停止后续读取，已经读取的资料会保留。</p>
      </details>
      <div className="ben-wb__firstrun-row">
        <button className="ben-wb__firstrun-go" disabled={busy} onClick={() => { void consent('continuous', true) }}>好，以后也帮我跟进</button>
        <button className="ben-wb__firstrun-alt" disabled={busy} onClick={() => { void consent('continuous', false) }}>这次就好</button>
      </div>
    </details>}
    {canOfferAcquaintanceExperience(value) && <div className="ben-wb__onb-experiences" role="group" aria-label="选择首次体验">
      {experiences.map(path => <div key={path}>
        <button type="button" className="ben-wb__firstrun-go" disabled={busy} aria-describedby={detailsId + path}
          onClick={() => choose(path)}>{ACQUAINTANCE_EXPERIENCE_LABELS[path]}</button>
        <p className="ben-wb__firstrun-hint" id={detailsId + path}>{path === 'delegate'
          ? (value.background.task_example ?? value.background.task ?? value.background.proposal ?? experienceDescriptions.delegate)
          : (value.background.news_example ?? value.background.news_focus?.[0] ?? experienceDescriptions.morning)}</p>
      </div>)}
    </div>}
    {error && <p className="ben-wb__firstrun-err" role="alert">{error}</p>}
  </section>
}
