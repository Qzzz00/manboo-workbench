/** 首次有用沿用服务端的实际结果；电脑引导只试早报与文字活，通话能力保留供之后使用。 */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  FIRST_TRY_ASK, FIRST_USE_SAY, MAIN_PATH_TITLES, mainPathLine,
  type DoorView, type FirstUsePathView, type FirstUseView, type MainPath, type MorningPartState,
} from '../../mainPaths.ts'
import type { AgentCapsView, ButlerView } from '../../protocol.ts'
import { PodcastSetupGuide, ToolConnectionGuide, podcastConnection, toolConnection } from './FirstUseGuidance.tsx'
import { manageFirstUseVoice, readFirstUseVoice, recheckFirstUseAgents, loginAgent, sayToButler, setFirstTry, tryFirstUse } from './firstRunApi.ts'

const morningPartLabels: Record<MorningPartState, [string, 'ready' | 'error' | 'missing' | 'unknown']> = {
  unconfigured: ['未配置', 'missing'], disabled: ['未开启', 'missing'],
  not_requested: ['未请求', 'unknown'], failed: ['获取失败', 'error'],
  partial: ['部分成功', 'error'], success: ['获取成功', 'ready'], unknown: ['暂无记录', 'unknown'],
}

function MorningSource({ name, state }: { name: string, state: MorningPartState }) {
  const [label, tone] = morningPartLabels[state]
  return <div className="ben-wb__firstuse-line"><span>{name}</span><ReviewStatus state={tone}>{label}</ReviewStatus></div>
}

/** 事务官第一次开口那一句(与 `FirstRunFlow.tsx` 的 `FIRST_RUN_HELLO` 同一句;那边从这里取,免得两份)。 */
export const FIRST_RUN_HELLO = '你好,很高兴认识你,我是你的专属事务官。'

export const FIRST_USE_STYLE = `
.ben-wb__firstuse-list{list-style:none;margin:6px 0 0;padding:0;display:flex;flex-direction:column;gap:10px;width:min(460px,100%);text-align:left}
.ben-wb__firstuse-row{display:flex;flex-direction:column;gap:6px;padding:6px 0}
.ben-wb__firstuse-row[data-current="true"]{color:var(--dsw-alias-label-primary,#ecebe6)}
.ben-wb__firstuse-head{display:flex;justify-content:space-between;gap:8px;font-size:13px;color:var(--dsw-alias-label-primary,#ecebe6)}
.ben-wb__firstuse-state{font-size:12px;color:var(--dsw-alias-label-tertiary,#9a9890)}
.ben-wb__firstuse-row[data-state="ok"] .ben-wb__firstuse-state{color:var(--dsw-alias-state-success-primary,#7cc796)}
.ben-wb__firstuse-door{margin:0;font-size:12px;line-height:1.55;color:var(--dsw-alias-label-secondary,#c9c7bf)}
.ben-wb__firstuse-row audio{width:100%;height:30px}
.ben-wb__onb .ben-wb__firstrun-step.ben-wb__firstuse-review{width:100%;min-height:0;align-items:stretch;gap:0;text-align:left;color:var(--dsw-alias-label-primary)}
.ben-wb__firstuse-scroll{min-height:0;overflow-y:auto;scrollbar-gutter:stable both-edges;overscroll-behavior:contain;padding:0 8px 8px}
.ben-wb__firstuse-intro{text-align:center;padding:0 0 16px}
.ben-wb__onb .ben-wb__firstuse-intro .ben-wb__firstrun-ttl{font-size:clamp(21px,3.2vw,26px);font-weight:650;line-height:1.3}
.ben-wb__firstuse-review p{margin:4px 0 0;font-size:13px;line-height:1.5;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}
.ben-wb__firstuse-group+.ben-wb__firstuse-group{margin-top:14px}
.ben-wb__firstuse-review .ben-wb__firstuse-group-title{font-size:13px;font-weight:600;color:var(--dsw-alias-label-secondary);margin:0 0 6px}
.ben-wb__firstuse-card{background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);border-radius:12px;padding:0 14px;min-width:0}
.ben-wb__firstuse-card>div,.ben-wb__firstuse-card>section{padding:9px 0}
.ben-wb__firstuse-card>*+*{border-top:1px solid var(--dsw-alias-border-l1)}
.ben-wb__firstuse-line{display:flex;align-items:center;flex-wrap:wrap;gap:4px 10px;min-width:0}
.ben-wb__firstuse-review h3,.ben-wb__firstuse-name{margin:0;font-size:15px;line-height:1.35;font-weight:600}
.ben-wb__firstuse-status{font-size:12px;line-height:1.4;overflow-wrap:anywhere;color:var(--dsw-alias-label-secondary)}
.ben-wb__firstuse-status[data-state=ready]{color:var(--dsw-alias-state-success-primary)}
.ben-wb__firstuse-status[data-state=error]{color:var(--dsw-alias-state-warn-label,var(--dsw-alias-label-primary))}
.ben-wb__firstuse-status[data-state=unknown]{color:var(--dsw-alias-label-tertiary)}
.ben-wb__firstuse-history{color:var(--dsw-alias-label-tertiary);font-size:12px}
.ben-wb__firstuse-tools{margin-top:7px;padding:0 9px;border-radius:8px;background:var(--dsw-alias-bg-layer-2)}
.ben-wb__firstuse-tool{padding:6px 0;min-width:0}
.ben-wb__firstuse-tool+.ben-wb__firstuse-tool{border-top:1px solid var(--dsw-alias-border-l1)}
.ben-wb__firstuse-tool .ben-wb__firstuse-name{min-width:4.5em;font-size:14px}
.ben-wb__onb .ben-wb__firstuse-review .ben-wb__firstuse-secondary{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;min-height:30px;margin:0;padding:4px 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:7px;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;line-height:1.4;cursor:pointer;max-width:100%}
.ben-wb__onb .ben-wb__firstuse-review .ben-wb__firstuse-action-slot{margin-inline-start:auto}
.ben-wb__onb .ben-wb__firstuse-review .ben-wb__firstuse-secondary:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover);text-decoration:none}
.ben-wb__firstuse-review :is(button,summary,input):focus-visible,.ben-wb__firstuse-scroll:focus-visible{outline:2px solid var(--dsw-alias-label-primary);outline-offset:2px}
.ben-wb__firstuse-scroll:focus-visible{outline-offset:-2px}
.ben-wb__firstuse-review summary.ben-wb__firstuse-secondary{list-style:none}
.ben-wb__firstuse-review summary.ben-wb__firstuse-secondary::-webkit-details-marker{display:none}
.ben-wb__firstuse-review .ben-wb__firstuse-guide[open]{width:100%;margin-top:5px}
.ben-wb__firstuse-guide-body{padding:6px 0 4px}
.ben-wb__firstuse-guide-body .ben-wb__firstuse-line{margin-top:6px}
.ben-wb__firstuse-guide-body a{font-size:13px;color:inherit;text-decoration:underline;text-underline-offset:3px}
.ben-wb__firstuse-guide-body a:focus-visible{outline:2px solid var(--dsw-alias-label-primary);outline-offset:2px}
.ben-wb__firstuse-footer>p{margin:0 0 6px}
.ben-wb__firstuse-review audio{width:100%;height:32px;margin-top:5px}
.ben-wb__firstuse-footer{flex:none;padding:10px 8px 0;border-top:1px solid var(--dsw-alias-border-l1);text-align:center}
.ben-wb__onb .ben-wb__firstuse-footer .ben-wb__firstrun-go{width:100%;border-radius:9px;min-height:42px}
.ben-wb__firstuse-footer .ben-wb__firstuse-other{display:flex;justify-content:center;align-items:center;flex-wrap:wrap;gap:2px 10px;margin-top:4px}
.ben-wb__firstuse-footer .ben-wb__firstuse-other p{margin:0;font-size:12px;color:var(--dsw-alias-label-secondary)}
.ben-wb__onb .ben-wb__firstuse-footer .ben-wb__firstrun-alt{padding:4px 5px;font-size:12px}
@media(max-width:480px){
 .ben-wb__firstuse-card{padding-inline:9px}
 .ben-wb__firstuse-scroll,.ben-wb__firstuse-footer{padding-inline:4px}
 .ben-wb__onb .ben-wb__firstuse-review .ben-wb__firstuse-action-slot{margin-inline-start:0}
}
.ben-wb__firstuse-lead{margin:0;font-size:12.5px;color:var(--dsw-alias-label-tertiary,#9a9890)}
`

/** 五问前那一问。答了那一件排第一;「都行,你定」= 按早报 → 交代 → 电话。 */
export function FirstTryStep({ baseUrl, fetchImpl, onAnswered }: {
  baseUrl: string
  fetchImpl: typeof fetch
  onAnswered: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function pick(path: MainPath | '都行'): Promise<void> {
    setBusy(true)
    setError(null)
    try {
      await setFirstTry(baseUrl, path, fetchImpl)
      onAnswered()
    }
    catch (err) {
      setError(err instanceof Error ? err.message : '没记上')
    }
    finally {
      setBusy(false)
    }
  }
  return (
    <section className="ben-wb__firstrun-step" aria-label="想先试哪一件">
      <h1 className="ben-wb__firstrun-ttl ben-wb__onb-sr">事务官</h1>
      {/* 先打招呼再问(2026-10-21 隔离实例真机:一上来就问,像没头没脑)。 */}
      <p className="ben-wb__firstrun-say">{FIRST_RUN_HELLO}</p>
      <p className="ben-wb__firstrun-sub">{FIRST_TRY_ASK}</p>
      <div className="ben-wb__firstrun-row">
        <button type="button" className="ben-wb__firstrun-go" disabled={busy} onClick={() => { void pick('morning') }}>早报</button>
        <button type="button" className="ben-wb__firstrun-go" disabled={busy} onClick={() => { void pick('delegate') }}>交代一件事</button>
      </div>
      <button type="button" className="ben-wb__firstrun-alt" disabled={busy} onClick={() => { void pick('都行') }}>都行,你定</button>
      {error !== null && <p className="ben-wb__firstrun-err" role="alert">{error}</p>}
    </section>
  )
}

/** 这一屏的标题与底下那一行(引导的最后一步;几件通了)。 */
export const FIRST_USE_TITLE = '最后一步:三件事各试一次'
export function firstUseLead(view: FirstUseView): string {
  const ok = view.paths.filter(one => one.state === 'ok').length
  return `通了 ${ok} / ${view.paths.length}。都通了就进工作台;哪件没通,底下写着缺什么、怎么补。`
}

/** 第一次有用那一屏现在说哪一句:三样都成说收尾;否则说排在最前、还没成的那一件。 */
export const FIRST_USE_MISSING = '这件事还没做成。先补齐下面说明的条件，再重试。'
export function firstUseLine(view: FirstUseView): string {
  if (view.closed_at !== undefined) return FIRST_USE_SAY.closing
  const current = currentPath(view)
  return current?.state === 'missing' ? FIRST_USE_MISSING : current?.say ?? FIRST_USE_SAY.closing
}

/**
 * 现在轮到哪一件:先挑还没试 / 正在试的;缺一道门的那件不占着(2026-10-21 隔离实例真机:排第一的交代缺登录,
 * 早报与电话就一直点不了)。它的门与那颗键照样摆在它那一行里,门补上了它就回到「还没试」。
 * 那一句话与「当前这一件」只认这一处(真机上两处各算一遍,话说的是交代、能点的是电话)。
 */
export function currentPath(view: FirstUseView): FirstUsePathView | undefined {
  if (view.closed_at !== undefined) return undefined
  return view.paths.find(one => one.state === 'todo' || one.state === 'trying') ?? view.paths.find(one => one.state !== 'ok')
}

export function FirstUseStep({ view: sourceView, baseUrl, fetchImpl, onFinish, onPair, desktopOnly = false, suggestedTask, accountMode, caps, butler, modelFailed, onConfigureModel, onDevices, duringAcquaintance = false, preparingTask = false }: {
  view: FirstUseView
  desktopOnly?: boolean
  duringAcquaintance?: boolean
  preparingTask?: boolean
  accountMode?: 'local' | 'cloud' | 'unknown'
  caps?: AgentCapsView | undefined
  butler?: ButlerView | undefined
  modelFailed?: boolean
  onConfigureModel?: () => void
  onDevices?: () => void
  suggestedTask?: string | undefined
  baseUrl: string
  fetchImpl: typeof fetch
  /** 进工作台(写旗子)。 */
  onFinish: () => void
  /** 「去配对」:回到配对那一屏,配上了再回来。缺席 = 只说一句怎么办。 */
  onPair?: () => void
}) {
  const view = desktopOnly ? { ...sourceView, paths: sourceView.paths.filter(one => one.path !== 'call') } : sourceView
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [draft, setDraft] = useState(suggestedTask ?? '')
  const [agentCheck, setAgentCheck] = useState<'codex' | 'claude' | 'both' | null>(null)
  const [voiceCheck, setVoiceCheck] = useState(false)
  const [checkedAgents, setCheckedAgents] = useState<{ previous: AgentCapsView | undefined, current: AgentCapsView }>()
  const [checkedVoice, setCheckedVoice] = useState<{
    previous: ButlerView | undefined
    previousReadiness: FirstUseView['readiness']
    current: Awaited<ReturnType<typeof readFirstUseVoice>>
  }>()
  const currentCaps = checkedAgents && checkedAgents.previous === caps ? checkedAgents.current : caps
  const currentVoice = checkedVoice && checkedVoice.previous === butler && checkedVoice.previousReadiness === sourceView.readiness
    ? checkedVoice.current : undefined
  const desktopProbeStarted = useRef(false)
  const shouldProbeDesktop = desktopOnly && Object.values(caps?.desktop_checks ?? {}).some(check => check.status === 'unverified')
  useEffect(() => {
    if (!shouldProbeDesktop || caps?.checking || desktopProbeStarted.current) return
    desktopProbeStarted.current = true
    setAgentCheck('both')
    void recheckFirstUseAgents(baseUrl, fetchImpl).then(current => {
      if (Array.isArray(current?.agents)) setCheckedAgents({ previous: caps, current })
    }).catch(() => {
      // 仍可手动检测；自动探查失败不覆盖已有结果。
    }).finally(() => setAgentCheck(null))
  }, [baseUrl, caps, fetchImpl, shouldProbeDesktop])
  const draftEdited = useRef(false)
  useEffect(() => { if (!draftEdited.current) setDraft(suggestedTask ?? '') }, [suggestedTask])
  const closed = view.closed_at !== undefined
  const current = currentPath(view)
  // 每件都成了、或者没成的那几件缺哪道门写清了,才给先进工作台。
  const canLeave = !closed && view.paths.every(one => one.state === 'ok' || one.state === 'missing')

  async function act(run: () => Promise<string | undefined>): Promise<void> {
    setBusy(true)
    setError(null)
    try {
      const said = await run()
      setNote(said ?? null)
    }
    catch (err) {
      setError(err instanceof Error ? err.message : '这一下没成')
    }
    finally {
      setBusy(false)
    }
  }
  const tryIt = (path: MainPath, text?: string): Promise<void> => act(async () => {
    const result = await tryFirstUse(baseUrl, path, text, fetchImpl)
    if (!result.ok) throw new Error(result.note ?? (result.door === 'ai_login' ? '请先连接一个执行工具，再重试。' : '刚才没能完成，可重新检测后再试。'))
    if (path === 'delegate') setDraft('')
    return result.note
  })
  const sayIt = (): Promise<void> => act(async () => {
    const text = draft.trim()
    if (text === '') return '先说一句你要我盯的事'
    const result = await sayToButler(baseUrl, text, fetchImpl)
    setDraft('')
    return result.note ?? '记下了。'
  })

  if (desktopOnly) {
    const readiness = view.readiness
    const model = modelFailed ? 'error' : readiness?.model ?? 'unknown'
    const morning = view.paths.find(one => one.path === 'morning')
    const delegate = view.paths.find(one => one.path === 'delegate')
    const stateLabel = { ready: '已就绪', missing: '待配置', error: '当前连接异常', unknown: '暂时无法确认' } as const
    const modelLabel = model === 'ready' ? '已连接，AI 对话可用' : stateLabel[model]
    const isolated = readiness?.login_unavailable
    const voiceReadiness = currentVoice ? currentVoice.readiness : readiness
    const voiceService = currentVoice?.butler ?? butler
    const voiceSetup = duringAcquaintance && voiceReadiness
      ? { model: voiceReadiness.model, morning: 'unknown' as const, voice: voiceReadiness.voice,
          ...(voiceReadiness.podcast_enabled === undefined ? {} : { podcast_enabled: voiceReadiness.podcast_enabled }) }
      : voiceReadiness
    const podcast = podcastConnection(voiceService, voiceSetup)
    const text = readiness?.morning ?? 'unknown'
    const parts = readiness?.morning_parts
    const podcastPart = duringAcquaintance ? undefined : voiceReadiness?.morning_parts?.podcast
    const reportLabel = parts?.report === 'success' ? '工作汇报已生成'
      : parts?.report === 'partial' ? '工作汇报已生成，未能打开对话'
      : parts?.report === 'failed' ? '工作汇报生成失败'
      : parts?.report === undefined ? stateLabel[text] : `工作汇报${morningPartLabels[parts.report][0]}`
    const reportTone = parts === undefined ? text : morningPartLabels[parts.report][1]
    const podcastLabel = podcastPart === undefined ? podcast.label
      : podcastPart === 'success' ? (voiceReadiness?.podcast_available ? '已有音频' : '外部播客已就绪')
      : podcastPart === 'partial' ? '已有文字稿，音频未生成'
      : podcastPart === 'failed' ? (voiceReadiness?.podcast_issue === 'synthesis' ? podcast.label : '生成失败')
      : morningPartLabels[podcastPart][0]
    const connections = { codex: toolConnection('codex', currentCaps, Boolean(isolated)), claude: toolConnection('claude', currentCaps, Boolean(isolated)) }
    const taskReady = Object.values(connections).some(connection => connection.desktopReady || connection.backgroundReady)
    const login = (family: string) => { void act(async () => (await loginAgent(baseUrl, family, fetchImpl)).note) }
    const recheck = (family?: 'codex' | 'claude') => {
      if (agentCheck !== null || currentCaps?.checking) return
      desktopProbeStarted.current = true
      setAgentCheck(family ?? 'both')
      void act(async () => {
        try {
          const current = await recheckFirstUseAgents(baseUrl, fetchImpl, family)
          if (Array.isArray(current?.agents)) setCheckedAgents({ previous: caps, current })
          return '检测已更新。'
        }
        finally { setAgentCheck(null) }
      })
    }
    const recheckVoice = () => {
      setVoiceCheck(true)
      void act(async () => {
        try {
          const current = await readFirstUseVoice(baseUrl, fetchImpl)
          setCheckedVoice({ previous: butler, previousReadiness: sourceView.readiness, current })
          return '语音状态已更新。'
        }
        finally { setVoiceCheck(false) }
      })
    }
    const manageVoice = (action: 'open' | 'start') => { void act(async () => {
      await manageFirstUseVoice(baseUrl, action, fetchImpl)
      return action === 'open' ? '已打开语音配置。' : '已请求启动语音服务。启动后可重新检测。'
    }) }
    return (
      <section className="ben-wb__firstrun-step ben-wb__firstuse-review" aria-label="首次体验与能力检查">
        <style>{FIRST_USE_STYLE}</style>
        <div className="ben-wb__firstuse-scroll" role="region" aria-label="当前能力" tabIndex={0}>
          <header className="ben-wb__firstuse-intro">
            <h1 className="ben-wb__firstrun-ttl">{model === 'ready' ? '我们可以开始了' : '查看可用功能'}</h1>
            <p>{model === 'ready' ? '初步认识已结束，可以按需开启更多功能。' : '初步认识已结束。AI 对话需要可用的模型连接。'}</p>
          </header>

          <section className="ben-wb__firstuse-group" aria-label="基础能力">
            <h2 className="ben-wb__firstuse-group-title">基础能力</h2>
            <div className="ben-wb__firstuse-card">
              <div className="ben-wb__firstuse-line">
                <span className="ben-wb__firstuse-name">{accountMode === 'local' ? '本机账号' : accountMode === 'cloud' ? '云端账号' : '账号模式'}</span>
                <ReviewStatus state={accountMode === 'local' || accountMode === 'cloud' ? 'ready' : 'unknown'}>
                  {accountMode === 'local' || accountMode === 'cloud' ? '已就绪' : '暂时无法确认'}
                </ReviewStatus>
              </div>
              <div className="ben-wb__firstuse-line">
                <span className="ben-wb__firstuse-name">基础 AI 模型与对话</span>
                <ReviewStatus state={model}>{modelLabel}</ReviewStatus>
                {model !== 'ready' && onConfigureModel && <ReviewButton trailing onClick={onConfigureModel}>配置模型</ReviewButton>}
              </div>
            </div>
          </section>

          <section className="ben-wb__firstuse-group" aria-label="扩展能力">
            <h2 className="ben-wb__firstuse-group-title">扩展能力</h2>
            <div className="ben-wb__firstuse-card">
              <section aria-label="扩展任务执行">
                <div className="ben-wb__firstuse-line">
                  <h3>交代一件事</h3>
                  {view.prefer === 'delegate' && <ReviewStatus>推荐先试</ReviewStatus>}
                  <ReviewButton trailing disabled={busy || agentCheck !== null || currentCaps?.checking === true} onClick={() => recheck()}>重新检测</ReviewButton>
                </div>
                <p>连接 Codex 或 Claude 其中一个，即可体验任务派发与执行。{delegate?.oks ? <> <span className="ben-wb__firstuse-history">曾体验成功</span></> : null}</p>
                <div className="ben-wb__firstuse-tools">
                  {(['codex', 'claude'] as const).map(family => {
                    const name = family === 'codex' ? 'Codex' : 'Claude'
                    const checking = agentCheck === family || agentCheck === 'both'
                      || (agentCheck === null && currentCaps?.checking === true)
                    const loginPending = currentCaps?.login_wait?.family === family
                    const connection = connections[family]
                    const guideKey = connection.backgroundReady ? 'ready' : connection.desktopReady ? 'desktop-ready' : 'setup'
                    return <div className="ben-wb__firstuse-tool" key={family}>
                      <div className="ben-wb__firstuse-line">
                        <span className="ben-wb__firstuse-name">{name}</span>
                        <ReviewStatus state={checking ? 'unknown' : connection.tone}>
                          {checking ? '正在检测' : loginPending ? '等待登录完成' : connection.label}
                        </ReviewStatus>
                        {connection.signedOut && !isolated && <ReviewButton trailing disabled={busy || checking || loginPending}
                          onClick={() => login(family)}>连接 {name}</ReviewButton>}
                        <ToolConnectionGuide key={guideKey} family={family} connection={connection} isolated={Boolean(isolated)}
                          onRecheck={() => recheck(family)} checking={busy || agentCheck !== null || currentCaps?.checking === true} />
                      </div>
                      <p>{connection.summary}</p>
                    </div>
                  })}
                </div>
                {(taskReady || preparingTask) && delegate && <PathActions one={delegate} callMode={view.call_mode} busy={busy} draft={draft} dispatchAvailable={taskReady}
                  onDraft={value => { draftEdited.current = true; setDraft(value) }} onTry={value => { void tryIt('delegate', value) }} onSay={() => {}} />}
                {delegate?.door?.door === 'other' && <p>{delegate.door.text}</p>}
              </section>

              <section aria-label="文字早报">
                <div className="ben-wb__firstuse-line">
                  <h3>文字早报</h3>
                  {!duringAcquaintance && <ReviewStatus state={reportTone}>{morning?.state === 'trying' ? '正在整理…' : reportLabel}</ReviewStatus>}
                  {!duringAcquaintance && view.prefer === 'morning' && <ReviewStatus>推荐先试</ReviewStatus>}
                  {!duringAcquaintance && morning && model === 'ready' && <ReviewButton trailing disabled={busy || morning.state === 'trying'} onClick={() => { void tryIt('morning') }}>
                    {(parts === undefined ? text === 'error' : parts.report === 'failed') ? '重试文字早报' : '出一份早报'}
                  </ReviewButton>}
                </div>
                {duringAcquaintance ? <p>进入工作台后，可以生成早报，查看与你关注的工作和话题相关的资讯。</p>
                  : parts === undefined ? <p>{text === 'error' ? '暂时缺少这次早报的来源明细。' : '内容取决于当前模型、搜索及资讯来源。'}
                  {(readiness?.text_experienced ?? Boolean(morning?.oks)) && <> <span className="ben-wb__firstuse-history">曾体验成功</span></>}
                </p> : <>
                  <MorningSource name="通用 AI 资讯" state={parts.aihot} />
                  <MorningSource name="项目相关资讯" state={parts.projects} />
                </>}
              </section>

              <section aria-label="语音播客">
                <div className="ben-wb__firstuse-line">
                  <h3>语音播客</h3>
                  <ReviewStatus state={voiceCheck ? 'unknown' : podcastPart === undefined ? podcast.tone : morningPartLabels[podcastPart][1]}>
                    {voiceCheck ? '正在检测' : podcastLabel}
                  </ReviewStatus>
                  <PodcastSetupGuide key={voiceService?.tts?.ready ? 'configured' : 'setup'} accountMode={accountMode}
                    butler={voiceService} model={model} readiness={voiceSetup} isolated={Boolean(isolated)}
                    onRecheck={recheckVoice} onManage={manageVoice} checking={busy} />
                </div>
                <p>{duringAcquaintance ? '连接语音服务后，可以在工作台听早报。'
                  : podcastPart === 'disabled' ? '文字早报仍可使用。'
                  : voiceReadiness?.morning_parts?.podcastExternal && !voiceReadiness.podcast_available ? '已取得外部播客，可在资讯页查看。'
                  : podcastPart === 'not_requested' ? '语音已配置，尚未生成播客。' : podcast.summary}</p>
                {!duringAcquaintance && voiceReadiness?.podcast_available && <audio controls preload="none"
                  src={`${baseUrl}/feed/podcast${voiceReadiness.podcast_date ? '?date=' + encodeURIComponent(voiceReadiness.podcast_date) : ''}`}
                  aria-label="已有的播客" />}
              </section>
            </div>
          </section>
        </div>
        <footer className="ben-wb__firstuse-footer">
          {note !== null && <p role="status">{note}</p>}
          {error !== null && <p className="ben-wb__firstrun-err" role="alert">{error}</p>}
          <button type="button" className="ben-wb__firstrun-go" onClick={onFinish}>进入工作台</button>
          <div className="ben-wb__firstuse-other">
            <p>以上扩展配置均可稍后完成。</p>
            {onDevices && <button type="button" className="ben-wb__firstrun-alt" onClick={onDevices}>连接手机或座机（可选）</button>}
          </div>
        </footer>
      </section>
    )
  }

  return (
    <section className="ben-wb__firstrun-step" aria-label="第一次有用">
      <style>{FIRST_USE_STYLE}</style>
      {/* 看得见的标题(2026-10-21 维护者在预览台上:「扫码之后第一页这个是什么鬼」—— 没说这一屏在干什么)。 */}
      <h1 className="ben-wb__firstrun-ttl">{FIRST_USE_TITLE}</h1>
      <p className="ben-wb__firstuse-lead">{firstUseLead(view)}</p>
      <p className="ben-wb__firstrun-say">{firstUseLine(view)}</p>
      <ol className="ben-wb__firstuse-list" aria-label="三件事">
        {view.paths.map(one => (
          <li key={one.path} className="ben-wb__firstuse-row" data-path={one.path} data-state={one.state} data-current={current?.path === one.path}>
            <div className="ben-wb__firstuse-head">
              <span>{MAIN_PATH_TITLES[one.path]}</span>
              <span className="ben-wb__firstuse-state">{mainPathLine(one.state, one.door)}</span>
            </div>
            {one.path === 'morning' && one.state === 'ok' && (
              // 播客能点(设计稿:卡出现、播客能放):今天那一期就在 `/feed/podcast`。
              <audio controls preload="none" src={`${baseUrl}/feed/podcast`} aria-label="今天的播客" />
            )}
            {one.state === 'missing' && one.door !== undefined && (
              <>
                <DoorRow door={one.door} busy={busy} onLogin={family => act(async () => (await loginAgent(baseUrl, family, fetchImpl)).note)} {...(onPair === undefined ? {} : { onPair })} />
              </>
            )}
            {current?.path === one.path && one.state !== 'missing' && (
              <PathActions
                one={one}
                callMode={view.call_mode}
                busy={busy}
                draft={draft}
                onDraft={text => { draftEdited.current = true; setDraft(text) }}
                onTry={(text) => { void tryIt(one.path, text) }}
                onSay={() => { void sayIt() }}
              />
            )}
          </li>
        ))}
      </ol>
      {note !== null && <p className="ben-wb__firstrun-hint" role="status">{note}</p>}
      {closed && (
        <div className="ben-wb__firstrun-row">
          <button type="button" className="ben-wb__firstrun-go" onClick={onFinish}>进工作台</button>
        </div>
      )}
      {canLeave && (
        <button type="button" className="ben-wb__firstrun-alt" onClick={onFinish}>先进工作台,没成的那件卡上接着</button>
      )}
      {error !== null && <p className="ben-wb__firstrun-err" role="alert">{error}</p>}
    </section>
  )
}

function ReviewStatus({ state, children }: { state?: string, children: ReactNode }) {
  return <span className="ben-wb__firstuse-status" data-state={state}>{children}</span>
}

function ReviewButton({ trailing, disabled, onClick, children }: {
  trailing?: boolean
  disabled?: boolean
  onClick: () => void
  children: ReactNode
}) {
  return <button type="button" className={`ben-wb__firstrun-alt ben-wb__firstuse-secondary${trailing ? ' ben-wb__firstuse-action-slot' : ''}`}
    disabled={disabled} onClick={onClick}>{children}</button>
}

/** 一件主路此刻能点的那几下。 */
function PathActions({ one, callMode, busy, draft, onDraft, onTry, onSay, dispatchAvailable = true }: {
  one: FirstUsePathView
  callMode: FirstUseView['call_mode']
  dispatchAvailable?: boolean
  busy: boolean
  draft: string
  onDraft: (text: string) => void
  onTry: (text?: string) => void
  onSay: () => void
}) {
  const trying = one.state === 'trying'
  if (one.path === 'morning') {
    return (
      <div className="ben-wb__firstrun-row">
        <button type="button" className="ben-wb__firstrun-go" disabled={busy || trying} onClick={() => onTry()}>出一份早报</button>
        {trying && <span className="ben-wb__firstrun-hint">在整理,一分钟上下…</span>}
      </div>
    )
  }
  if (one.path === 'delegate') {
    return (
      <>
        <div className="ben-wb__firstrun-row ben-wb__onb-field">
          <input
            className="ben-wb__firstrun-input"
            aria-label="交代一件事"
            placeholder="挑一件你手上的事"
            value={draft}
            onChange={event => onDraft(event.target.value)}
          />
          <button type="button" className="ben-wb__firstrun-go" disabled={!dispatchAvailable || busy || trying || draft.trim() === ''} onClick={() => onTry(draft.trim())}>交给它</button>
        </div>
        {dispatchAvailable && <button type="button" className="ben-wb__firstrun-alt" disabled={busy || trying} onClick={() => onTry()}>没想好,介绍一下这个项目</button>}
        {trying && <p className="ben-wb__firstrun-hint">派出去了,等它交回来(结果会写在那张卡上,手机上也看得到)。</p>}
      </>
    )
  }
  if (callMode === 'desk') {
    return (
      <div className="ben-wb__firstrun-row ben-wb__onb-field">
        <input
          className="ben-wb__firstrun-input"
          aria-label="对事务官说一句"
          placeholder="比如:周五提醒我交报销"
          value={draft}
          onChange={event => onDraft(event.target.value)}
        />
        <button type="button" className="ben-wb__firstrun-go" disabled={busy || draft.trim() === ''} onClick={onSay}>记下</button>
      </div>
    )
  }
  return (
    <>
      <p className="ben-wb__firstrun-hint">接起来我先介绍自己,再问你有什么要我盯的;你说一件,我记成一张事项。</p>
      <div className="ben-wb__firstrun-row">
        <button type="button" className="ben-wb__firstrun-go" disabled={busy} onClick={() => onTry()}>我这就拨</button>
        {trying && <span className="ben-wb__firstrun-hint">等你打过来…</span>}
      </div>
    </>
  )
}

/** 缺哪道门:一句怎么办 + 能一颗键修的给键(登录 Claude / Codex、去配对)。 */
export function DoorRow({ door, busy, onLogin, onPair }: {
  door: DoorView
  busy: boolean
  onLogin: (family: string) => void
  onPair?: () => void
}) {
  return (
    <>
      <p className="ben-wb__firstuse-door">{door.text}</p>
      {door.fixes.some(fix => fix.kind === 'login_cli' || (fix.kind === 'pair' && onPair !== undefined)) && (
        <div className="ben-wb__firstrun-row">
          {door.fixes.map(fix => fix.kind === 'login_cli' && fix.family !== undefined
            ? <button key={fix.label} type="button" className="ben-wb__firstrun-alt" disabled={busy} onClick={() => onLogin(fix.family as string)}>{fix.label}</button>
            : fix.kind === 'pair' && onPair !== undefined
              ? <button key={fix.label} type="button" className="ben-wb__firstrun-alt" disabled={busy} onClick={onPair}>{fix.label}</button>
              : null)}
        </div>
      )}
    </>
  )
}
