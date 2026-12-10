import { useRef, useState } from 'react'
import type { Acquaintance } from '../../firstAcquaintance.ts'
import type { AgentCapsView } from '../../protocol.ts'
import { AcquaintanceMessage } from './AcquaintanceMessage.tsx'
import { FIRST_USE_STYLE } from './FirstUseStep.tsx'
import { ToolConnectionGuide, toolConnection } from './FirstUseGuidance.tsx'
import { executeAcquaintanceDraft, loginAgent, recheckFirstUseAgents, selectAcquaintanceNews } from './firstRunApi.ts'

export function AcquaintanceExperienceStep({ value, baseUrl, fetchImpl, caps, isolated, busy, onChange, onBack, onEnter, onSkip }: {
  value: Acquaintance
  baseUrl: string
  fetchImpl: typeof fetch
  caps?: AgentCapsView | undefined
  isolated: boolean
  busy: boolean
  onChange: (value: Acquaintance) => void
  onBack: () => Promise<void>
  onEnter: () => void
  onSkip: () => void
}) {
  const [checking, setChecking] = useState(false)
  const [localCaps, setLocalCaps] = useState<{ before: AgentCapsView | undefined, after: AgentCapsView }>()
  const [execution, setExecution] = useState<'closed' | 'choose' | 'codex' | 'claude'>('closed')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const flight = useRef(false)
  const { task_draft: draft, news_focus: selected = [], news_suggestions: suggestions = [] } = value.background
  const topics = [...new Set([...selected, ...suggestions.slice(0, 3)])]
  const [sent, setSent] = useState(false)

  async function act(work: () => Promise<void>) {
    if (flight.current) return
    flight.current = true
    setChecking(true)
    setError('')
    setNote('')
    try { await work() }
    catch (err) { setError(err instanceof Error ? err.message : '这一步暂时没完成，可以再试。') }
    finally { flight.current = false; setChecking(false) }
  }

  const updateNews = (next: string[], save: boolean) => void act(async () => {
    const result = await selectAcquaintanceNews(baseUrl, value.revision, next, save, fetchImpl)
    if (result.acquaintance) onChange(result.acquaintance)
  })
  const blocked = busy || checking
  const family = execution === 'claude' || execution === 'codex' ? execution : undefined
  const name = family === 'codex' ? 'Codex' : 'Claude'
  const connection = family && toolConnection(family, localCaps?.before === caps ? localCaps?.after ?? caps : caps, isolated)
  const recheck = (which: 'codex' | 'claude') => void act(async () => {
    const after = await recheckFirstUseAgents(baseUrl, fetchImpl, which)
    setLocalCaps({ before: caps, after })
  })
  return <section className="ben-wb__firstrun-step" aria-label={value.experience === 'morning' ? '早报关注方向' : '任务准备'}>
    {value.experience === 'morning' ? <>
      <p className="ben-wb__firstrun-hint">你选的方向会用于工作台的早报，之后也可以调整。</p>
      {topics.length > 0 && <div className="ben-wb__onb-topic-list" role="group" aria-label="可选方向">
        {topics.map(topic => <label key={topic}><input type="checkbox" checked={selected.includes(topic)} disabled={blocked}
          onChange={event => updateNews(event.target.checked ? [...selected, topic] : selected.filter(item => item !== topic), false)} /> {topic}</label>)}
      </div>}
      <div className="ben-wb__firstrun-row">
        <button type="button" className="ben-wb__firstrun-go" disabled={blocked || selected.length === 0 || value.news_saved} onClick={() => updateNews(selected, true)}>保存早报关注方向</button>
        <button type="button" className="ben-wb__firstrun-alt" disabled={checking} onClick={onSkip}>先跳过</button>
      </div>
      {value.news_saved && <p className="ben-wb__firstrun-hint" role="status">早报关注方向已保存。</p>}
    </> : <>
      {draft && <div className="ben-wb__acq-message" aria-label="当前任务草稿"><AcquaintanceMessage text={draft} /></div>}
      {draft && <div className="ben-wb__firstrun-row">
        <button type="button" className="ben-wb__firstrun-go" disabled={blocked} onClick={onEnter}>带着这份草稿进工作台</button>
        <button type="button" className="ben-wb__firstrun-alt" disabled={checking} aria-expanded={execution !== 'closed'}
          onClick={() => setExecution(execution === 'closed' ? 'choose' : 'closed')}>交给执行工具</button>
      </div>}
      {execution === 'choose' && <div className="ben-wb__firstrun-row" role="group" aria-label="选择执行工具">
        <button type="button" className="ben-wb__firstrun-alt" onClick={() => setExecution('codex')}>Codex</button>
        <button type="button" className="ben-wb__firstrun-alt" onClick={() => setExecution('claude')}>Claude</button>
      </div>}
      {family && connection && <div className="ben-wb__onb-tool">
        <style>{FIRST_USE_STYLE}</style>
        <strong>{name} · {connection.label}</strong>
        <p className="ben-wb__firstrun-hint">{connection.windowReason}</p>
        <p className="ben-wb__firstrun-hint">{connection.backgroundReason}</p>
        <div className="ben-wb__firstrun-row">
          <button type="button" className="ben-wb__firstrun-alt" disabled={checking} onClick={() => recheck(family)}>重新检测 {name}</button>
          <button type="button" className="ben-wb__firstrun-alt" disabled={checking} onClick={() => setExecution('choose')}>换一个工具</button>
          <button type="button" className="ben-wb__firstrun-alt" disabled={checking} onClick={() => setExecution('closed')}>继续整理草稿</button>
        </div>
        <ToolConnectionGuide family={family} connection={connection} isolated={isolated}
          onRecheck={() => recheck(family)} checking={checking} showRecheck={false} />
        {connection.signedOut && !isolated && <button type="button" className="ben-wb__firstrun-alt" disabled={checking}
          onClick={() => void act(async () => { setNote((await loginAgent(baseUrl, family, fetchImpl)).note ?? '') })}>连接 {name}</button>}
        {(connection.desktopReady || connection.backgroundReady) && draft && <button type="button" className="ben-wb__firstrun-alt"
          disabled={blocked || sent} onClick={() => void act(async () => {
            const result = await executeAcquaintanceDraft(baseUrl, family, fetchImpl)
            if (!result.ok) throw new Error(result.note ?? '这项执行工具暂未就绪，可以重新检测。')
            setSent(true)
            setNote(result.note ?? '任务已交给执行工具。')
          })}>交给 {name}</button>}
      </div>}
    </>}
    <button type="button" className="ben-wb__firstrun-alt" disabled={blocked} onClick={() => void act(onBack)}>返回两个入口</button>
    {note && <p className="ben-wb__firstrun-hint" role="status">{note}</p>}
    {error && <p className="ben-wb__firstrun-err" role="alert">{error}</p>}
  </section>
}
