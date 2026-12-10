import { useEffect, useRef, useState } from 'react'
import { SetActions, SetBtn, SetErr, SetLead, SetMsg, SetRow, SetSection } from './settings/setKit.tsx'
import { Rungs } from './ui/index.tsx'
import { connectModel, connectionLabel, fetchModelStatus, modelSourceLine, reissueModelToken, usageExhausted, usageLines, usagePercent, type ModelMode, type ModelStatusView } from './model.ts'

export interface ModelPanelProps {
  baseUrl: string
  fetchImpl?: typeof fetch
  readClipboard?: () => Promise<string>
  onConnected?: (status: ModelStatusView) => void
}
export const MODEL_NO_RELAY_LINE = '连接自己的 AI 服务，默认使用 DeepSeek。无需注册 Manboo 账号，费用由你自己的服务商账户承担。'

/** 设置和首次使用共用同一套连接流程，草稿不会在失焦时写入当前配置。 */
export function ModelPanel({ baseUrl, fetchImpl, onConnected, readClipboard }: ModelPanelProps) {
  const [status, setStatus] = useState<ModelStatusView>()
  const [selected, setSelected] = useState<ModelMode>('own')
  const [base, setBase] = useState('')
  const [model, setModel] = useState('')
  const [key, setKey] = useState('')
  const [clipboardKey, setClipboardKey] = useState<string>()
  const [advanced, setAdvanced] = useState(false)
  const [phase, setPhase] = useState<'idle' | 'verify' | 'activate'>('idle')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const abort = useRef<AbortController>()
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    void fetchModelStatus(baseUrl, fetchImpl).then(next => {
      if (!mounted.current) return
      setStatus(next); setSelected(next.relay_configured === false ? 'own' : next.mode)
      setBase(next.own_base_url); setModel(next.own_model)
      setAdvanced(!!next.own_base_url && !/^https:\/\/api\.deepseek\.com(?:\/v1)?\/?$/.test(next.own_base_url))
    })
    return () => { mounted.current = false; abort.current?.abort() }
  }, [baseUrl, fetchImpl])
  useEffect(() => {
    if (selected !== 'own' || advanced) return
    let active = true
    const probe = () => {
      const read = readClipboard ?? (() => navigator.clipboard.readText())
      void Promise.resolve().then(read).then(text => {
        if (active) setClipboardKey(/^sk-[^\s]{8,}$/.test(text.trim()) ? text.trim() : undefined)
      }).catch(() => { /* 权限不足时保留普通粘贴，不打断配置。 */ })
    }
    probe(); window.addEventListener('focus', probe); document.addEventListener('visibilitychange', probe)
    return () => { active = false; window.removeEventListener('focus', probe); document.removeEventListener('visibilitychange', probe) }
  }, [selected, advanced, readClipboard])
  async function pasteKey() {
    try {
      const value = clipboardKey ?? await (readClipboard ?? (() => navigator.clipboard.readText()))()
      if (!value.trim()) throw new Error()
      setKey(value.trim()); setClipboardKey(undefined); setError('')
    } catch { setError('没有读到密钥。请点击输入框，使用粘贴快捷键，或重新复制后再试。') }
  }
  async function connect(repair = false) {
    const controller = new AbortController(); abort.current = controller
    setPhase(repair ? 'activate' : 'verify'); setError(''); setMessage('')
    try {
      if (repair) {
        const repaired = await reissueModelToken(baseUrl, fetchImpl)
        if (mounted.current) setStatus(repaired.status)
        controller.signal.throwIfAborted()
        if (mounted.current) setPhase('verify')
      }
      const next = await connectModel(baseUrl, { mode: selected,
        ...(selected === 'own' ? { ...(key.trim() ? { key: key.trim() } : {}),
          ...(base.trim() ? { own_base_url: base.trim() } : {}), ...(model.trim() ? { own_model: model.trim() } : {}) } : {}),
      }, { signal: controller.signal, onActivating: () => { if (mounted.current) setPhase('activate') } }, fetchImpl)
      if (!mounted.current) return
      setStatus(next.status); setKey(''); setClipboardKey(undefined); setMessage(`连接成功。${modelSourceLine(next.status)}`)
      window.dispatchEvent(new Event('manboo-model-changed'))
      onConnected?.(next.status)
    } catch (err) {
      if (!mounted.current) return
      if (controller.signal.aborted) setMessage('已取消验证，原有服务未改变。')
      else setError(err instanceof Error && err.name !== 'TypeError' ? err.message : '暂时连不上服务，请检查网络后重试。')
    } finally { if (mounted.current) setPhase('idle') }
  }
  if (!status) return <SetSection id="ben-wb-model" title="模型服务"><SetMsg>正在检查已有连接…</SetMsg></SetSection>
  if (status.unavailable) return <SetSection id="ben-wb-model" title="模型服务"><SetErr>当前版本暂不支持模型配置，请更新工作台。</SetErr></SetSection>
  const busy = phase !== 'idle'
  const usage = status.mode === 'relay' ? status.usage : undefined
  return <SetSection id="ben-wb-model" title="模型服务" aside={connectionLabel(status, selected)}>
    <SetLead>{status.ready ? modelSourceLine(status) : status.relay_configured === false ? MODEL_NO_RELAY_LINE : '选择事务官使用的 AI 服务。连接成功后会明确显示服务来源和费用归属。'}</SetLead>
    {status.relay_configured !== false && <>
      <SetRow title="使用 Manboo 提供的服务" sub={`${connectionLabel(status, 'relay')} · 使用 Manboo 服务额度；以实际可用额度为准。`}>
        <input type="checkbox" aria-label="使用 Manboo 提供的服务" checked={selected === 'relay'} disabled={busy} onChange={e => setSelected(e.target.checked ? 'relay' : 'own')} />
      </SetRow>
      <SetRow title="连接自己的 AI 服务" sub={`${connectionLabel(status, 'own')} · 无需 Manboo 账号，费用由自己的服务商账户承担。`}>
        <SetBtn kind="text" disabled={busy} aria-pressed={selected === 'own'} onClick={() => setSelected('own')}>{selected === 'own' ? '已选择' : '选择'}</SetBtn>
      </SetRow>
    </>}
    {selected === 'own' && <div className="ben-wb__srow-more">
      <p className="ben-wb__smsg">已有 API Key？直接粘贴到下面。没有的话，<a href="https://platform.deepseek.com/api_keys" target="_blank" rel="noreferrer">前往 DeepSeek 开放平台获取</a>。</p>
      <details className="ben-wb__sfold"><summary>如何获取 API Key？</summary><p className="ben-wb__smsg">① 在 DeepSeek 开放平台注册或登录。② 按平台提示完成所需认证。③ 进入「API keys」创建密钥，复制后回到这里粘贴。这里需要 API Key，不是登录密码。</p></details>
      <div className="ben-wb__sform"><input type="password" autoComplete="off" spellCheck={false} aria-label="模型服务的密钥" placeholder={status.own_key_configured ? '已保存密钥；留空继续使用，粘贴新密钥可更换' : '粘贴 DeepSeek API Key'} value={key} disabled={busy} onChange={e => { setKey(e.target.value); setClipboardKey(undefined) }} /><SetBtn kind="text" disabled={busy} onClick={() => { void pasteKey() }}>{clipboardKey ? '检测到 API Key，填入' : '粘贴'}</SetBtn></div>
      <SetBtn kind="text" disabled={busy} aria-expanded={advanced} onClick={() => setAdvanced(!advanced)}>{advanced ? '收起高级配置' : '高级配置 · 其他兼容服务'}</SetBtn>
      {advanced && <>
        <p className="ben-wb__smsg">其他支持 OpenAI 兼容接口的服务：按服务商提供的信息填写。收起此处不会改回 DeepSeek。</p>
        <div className="ben-wb__sform"><input aria-label="模型服务的地址" value={base} disabled={busy} onChange={e => setBase(e.target.value)} placeholder="服务地址" /></div>
        <div className="ben-wb__sform"><input aria-label="模型服务的模型名" value={model} disabled={busy} onChange={e => setModel(e.target.value)} placeholder="模型名称" /></div>
      </>}
    </div>}
    {usage && <div className="ben-wb__srow-more">
      {(usage.daily_cost_limit_cny ?? usage.daily_token_limit) > 0 && <Rungs percent={usagePercent(usage)} label="今日 Manboo 服务用量" />}
      <SetMsg>{usageLines(usage).used} · {usageLines(usage).limit}</SetMsg>
      {usageExhausted(usage) && <SetErr>Manboo 服务额度不足，请稍后重试或连接自己的 AI 服务。</SetErr>}
    </div>}
    <SetActions>
      <SetBtn kind="outline" disabled={busy || (selected === 'own' && !key.trim() && !status.own_key_configured)} onClick={() => { void connect() }}>{phase === 'verify' ? '正在验证连接…' : phase === 'activate' ? '正在启用…' : '连接并验证'}</SetBtn>
      {phase === 'verify' && <SetBtn kind="text" onClick={() => abort.current?.abort()}>取消验证</SetBtn>}
    </SetActions>
    <SetMsg>验证会发送简短消息，可能消耗少量额度。成功后启用，失败保留原有服务。</SetMsg>
    {error && <SetErr>{error}</SetErr>}
    {!busy && status.mode === 'relay' && selected === 'relay' && (status.relay_connection === 'error' || error.includes('401')) && <>
      <SetMsg>服务凭证失效时可以重新获取。手机或座机的当前连接可能会短暂断开，配对记录会保留。</SetMsg>
      <SetBtn kind="text" onClick={() => { void connect(true) }}>修复 Manboo 连接</SetBtn>
    </>}
    {message && <SetMsg>{message}</SetMsg>}
  </SetSection>
}
