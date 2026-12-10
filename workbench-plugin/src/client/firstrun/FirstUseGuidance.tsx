import { useRef, type ReactNode } from 'react'
import type { AgentCapsView, AgentDesktopCheck, ButlerView } from '../../protocol.ts'
import type { FirstUseReadinessState, FirstUseView } from '../../mainPaths.ts'

type Family = 'codex' | 'claude'
type StatusTone = 'ready' | 'missing' | 'error' | 'unknown'

const tools = {
  codex: {
    name: 'Codex', cli: 'Codex CLI', desktop: 'https://chatgpt.com/download/',
    install: 'https://github.com/openai/codex#installing-and-running-codex-cli',
    auth: 'https://developers.openai.com/codex/auth',
    task: '连接后，可以让 Manboo 帮你开发产品、修改代码和处理文件。',
  },
  claude: {
    name: 'Claude', cli: 'Claude Code', desktop: 'https://claude.com/download',
    install: 'https://code.claude.com/docs/en/quickstart#step-1-install-claude-code',
    auth: 'https://code.claude.com/docs/en/quickstart',
    task: '连接后，可以让 Manboo 帮你处理产品、内容和开发工作。',
  },
} as const

function desktopReason(status: AgentDesktopCheck['status'], family: Family, isolated: boolean): string {
  const { name } = tools[family]
  switch (status) {
    case 'ready': return `已检测到可用的 ${name} 对话窗口，可以通过桌面应用交代支持的任务。`
    case 'missing': return `没有找到 ${name} 桌面应用。`
    case 'unknown': return `暂时无法确认 ${name} 桌面应用的状态。`
    case 'unavailable': return isolated
      ? '已找到桌面应用。当前独立验收环境无法检查桌面窗口。'
      : '已找到桌面应用。请打开电脑上的工作台 App，再重新检测。'
    case 'permission': return '已找到桌面应用，工作台还需要 macOS 辅助功能权限。'
    case 'update': return '已找到桌面应用。当前工作台版本还不能安全地通过它交代并收回任务。'
    case 'unverified': return `已找到 ${name}。请保持应用打开，进入正常对话页后重新检测。`
    case 'open': return `已找到 ${name}，但没有看到对话窗口。请从程序坞打开它。`
    case 'hidden': return `已找到 ${name}，但它的窗口目前不可见。请打开对话窗口后重新检测。`
    case 'dialog': return `${name} 有一个弹窗挡住了对话。处理弹窗后重新检测。`
    case 'no_input': return `已找到 ${name}，但没有找到可用的对话输入框。请打开正常的对话页。`
    case 'access_lost': return `工作台暂时读不到 ${name} 的窗口。请退出并重新打开 ${name}，再检测一次。`
    case 'timeout': return `检查 ${name} 的窗口时超时了。请保持对话页打开，再重新检测。`
    case 'error': return `这次没能检查 ${name} 的窗口。请保持对话页打开，再重新检测。`
  }
}

export function toolConnection(family: Family, caps: AgentCapsView | undefined, isolated: boolean) {
  const tool = caps?.agents.find(agent => agent.family === family)
  const cli = caps?.cli_checks?.[family]
  const desktop = caps?.desktop_checks?.[family]?.status
    ?? (tool?.installed === true ? 'unverified' : tool?.installed === false ? 'missing' : 'unknown')
  const desktopReady = desktop === 'ready'
  const backgroundReady = cli?.found === true && cli.login === 'yes' && cli.executable !== false
    && cli.issue !== 'proxy' && tool?.cells.edit.state === 'ok'
  const signedOut = cli?.found === true && cli.login === 'no' && cli.executable !== false
  const fullyMissing = desktop === 'missing' && cli?.found === false
  const executionIssue = cli?.executable === false || cli?.issue === 'proxy' || (cli?.login === 'yes' && !backgroundReady)
  const { name, task } = tools[family]
  const windowReason = desktopReason(desktop, family, isolated)
  const backgroundReason = backgroundReady ? '后台执行已就绪，可以交代后台任务或在指定项目里处理本机文件。'
    : cli?.executable === false ? '已找到后台工具，但无法启动。请在终端确认它能正常打开，再重新检测。'
    : cli?.issue === 'proxy' ? '后台工具配置的中转服务暂时连不上。请检查这项连接，再重新检测。'
    : signedOut ? '已找到后台工具，等待登录。'
    : cli?.issue === 'timeout' ? '检查后台登录状态时超时了。请稍后重新检测。'
    : cli?.login === 'yes' ? '后台工具已登录，工作台还无法确认它能执行任务。'
    : cli?.found === false ? '后台执行尚未开启。'
    : '暂时无法确认后台执行状态。'
  const status: readonly [string, StatusTone, string] = desktopReady && backgroundReady ? ['已就绪', 'ready', `${name} 可以通过桌面应用接任务，也可以在后台执行。`]
    : desktopReady ? ['桌面连接已就绪', 'ready', cli?.found === false ? '可以通过桌面应用交代任务。后台执行尚未开启。' : backgroundReason]
    : backgroundReady ? ['后台执行已就绪', 'ready', '可以交代后台任务或在指定项目里处理本机文件。']
    : signedOut ? ['等待登录', 'error', isolated ? '已找到后台工具。当前独立验收环境无法打开外部登录窗口。' : backgroundReason]
    : executionIssue ? ['需要检查执行条件', 'error', backgroundReason]
    : fullyMissing ? ['待连接', 'missing', task]
    : desktop === 'missing' || desktop === 'unknown' ? ['暂时无法确认', 'unknown', cli?.found ? backgroundReason : '暂时未确认可用的连接。']
    : [family === 'codex' ? '需要完成连接' : '需要检查连接', 'error', windowReason]
  return {
    desktop, desktopReady, backgroundReady, signedOut, fullyMissing, cliMissing: cli?.found === false,
    windowReason, backgroundReason, label: status[0], tone: status[1], summary: status[2],
  }
}

function OfficialLink({ href, children }: { href: string, children: ReactNode }) {
  return <a href={href} target="_blank" rel="noreferrer">{children}</a>
}

function GuideButton({ children, onClick, disabled }: { children: ReactNode, onClick: () => void, disabled?: boolean }) {
  return <button type="button" className="ben-wb__firstrun-alt ben-wb__firstuse-secondary" disabled={disabled} onClick={onClick}>{children}</button>
}

export function ToolConnectionGuide({ family, connection, isolated, onRecheck, checking, showRecheck = true }: {
  family: Family
  connection: ReturnType<typeof toolConnection>
  isolated: boolean
  onRecheck: () => void
  checking: boolean
  showRecheck?: boolean
}) {
  const { name, cli, desktop, install, auth } = tools[family]
  const { desktopReady, backgroundReady, windowReason, backgroundReason, fullyMissing, signedOut, cliMissing } = connection
  const detailsRef = useRef<HTMLDetailsElement>(null)
  const desktopSetup = !desktopReady && !backgroundReady && !fullyMissing && !signedOut
    && connection.desktop !== 'missing' && connection.desktop !== 'unknown'
  const summary = backgroundReady ? `查看 ${name} 可用能力` : desktopReady ? '了解后台执行' : `如何连接 ${name}`
  return (
    <details ref={detailsRef} className="ben-wb__firstuse-guide">
      <summary className="ben-wb__firstuse-secondary">{summary}</summary>
      <div className="ben-wb__firstuse-guide-body">
        {(!backgroundReady || desktopReady) && <p>{windowReason}</p>}
        <p>{backgroundReason}</p>
        {fullyMissing && <>
          <p>先下载官方应用，打开并登录，再进入对话页。需要在后台执行或处理本机文件时，可以另外开启后台执行。</p>
          <p><OfficialLink href={desktop}>下载 {name}{family === 'codex' && '（ChatGPT 桌面版）'}</OfficialLink></p>
        </>}
        {desktopSetup && (connection.desktop === 'unavailable' && isolated
          ? <p>可在正常安装的工作台中检查桌面对话，或按下方说明了解后台执行。</p>
          : <>
              {connection.desktop === 'update'
                ? <p>请在工作台的「设置 → 检查更新」查看可用版本，更新后重开工作台。</p>
                : <p>保持 {name} 打开并进入正常对话页。如果应用提示登录，在应用内登录后再回来检测。</p>}
              {(family === 'claude' || connection.desktop === 'permission') && <details>
                <summary>查看辅助功能权限说明</summary>
                <p>打开 macOS「系统设置 → 隐私与安全性 → 辅助功能」，在列表里开启「工作台」。如列表里没有，先用加号添加工作台 App。</p>
              </details>}
            </>)}
        {!backgroundReady && signedOut && <>
          <p>{isolated ? '请在正常安装的工作台使用连接入口，或打开终端按官方说明完成登录。'
            : `点「连接 ${name}」打开登录流程，也可以在终端按官方说明登录。通过工作台登录后会自动检查。`}</p>
          <p><OfficialLink href={auth}>{name} 官方登录说明</OfficialLink></p>
        </>}
        {!backgroundReady && cliMissing && <>
          <p>如果需要后台执行，请在终端按官方说明安装并登录 {cli}。后台登录需要单独确认。</p>
          <div className="ben-wb__firstuse-line">
            <OfficialLink href={install}>{cli} 官方安装说明</OfficialLink>
            {family === 'codex' && <OfficialLink href={auth}>{name} 官方登录说明</OfficialLink>}
          </div>
        </>}
        {!backgroundReady && <p>完成后重新检测。看到桌面或后台已就绪，就可以试交代一件事。</p>}
        <div className="ben-wb__firstuse-line">
          {showRecheck && <GuideButton onClick={onRecheck} disabled={checking}>重新检测 {name}</GuideButton>}
          {desktopReady && !backgroundReady && <GuideButton onClick={() => { if (detailsRef.current) detailsRef.current.open = false }}>暂时不用</GuideButton>}
        </div>
      </div>
    </details>
  )
}

export function podcastConnection(butler: ButlerView | undefined, readiness: FirstUseView['readiness']) {
  if (readiness?.podcast_available) return { label: '已有音频', tone: 'ready', summary: '可以播放已有的播客。' } as const
  if (readiness?.podcast_issue === 'synthesis') return { label: '合成未成功', tone: 'error', summary: '上次生成播客时，语音合成未成功。' } as const
  if (readiness?.podcast_enabled === false) return { label: '播客未开启', tone: 'missing', summary: '早报仍可阅读。开启播客后才会准备音频。' } as const
  if (butler?.running === false) return { label: '待配置', tone: 'missing', summary: '本机语音服务尚未运行。' } as const
  if (butler?.tts?.ready === true) return { label: '已配置', tone: 'ready', summary: '已检测到语音配置，可生成一期早报来验证播放。' } as const
  if (butler?.tts?.ready === false || readiness?.voice === 'missing') return { label: '待配置', tone: 'missing', summary: '配置语音后，可以听早报。' } as const
  return { label: '暂时无法确认', tone: 'unknown', summary: '暂时还没有查到语音配置状态。' } as const
}

export function PodcastSetupGuide({ accountMode, butler, model, readiness, isolated, onRecheck, onManage, checking }: {
  accountMode: 'local' | 'cloud' | 'unknown' | undefined
  butler: ButlerView | undefined
  model: FirstUseReadinessState
  readiness: FirstUseView['readiness']
  isolated: boolean
  onRecheck: () => void
  onManage: (action: 'open' | 'start') => void
  checking: boolean
}) {
  const tts = butler?.tts
  return (
    <details className="ben-wb__firstuse-action-slot ben-wb__firstuse-guide">
      <summary className="ben-wb__firstuse-secondary">{tts?.ready || readiness?.podcast_available ? '查看语音播客设置' : '如何开启语音播客'}</summary>
      <div className="ben-wb__firstuse-guide-body">
        {tts?.ready && <p>{tts.source === 'settings' ? '已检测到本机语音配置。' : '已检测到服务器下发的语音配置。'}</p>}
        {readiness?.podcast_available && <p>已有一期音频，可用下方的播放器试听。</p>}
        {readiness?.podcast_enabled === false && <p>在手机端早报的资讯设置中打开「做成一段可听的播客」。</p>}
        {model !== 'ready' && <p>准备新一期口播稿还需要基础 AI 模型，可在上方检查模型连接。</p>}
        {readiness?.podcast_issue === 'synthesis' && <p>上次语音合成未成功。请在语音设置中检查默认服务商是否仍可用，再试一期早报。</p>}
        {readiness?.podcast_issue === 'script' && <p>上次没有准备出口播稿。请检查基础模型和早报资讯。</p>}
        {readiness?.podcast_issue === 'service' && <p>上次生成时没连上本机语音服务。请检查它是否正在运行。</p>}
        {readiness?.podcast_issue === 'unknown' && <p>上次未能生成播客。请确认早报有可用资讯，并检查语音设置。</p>}
        {!tts?.ready && (accountMode === 'cloud'
          ? <p>使用云端语音时，需要这台设备已连接中转，并由服务方下发语音配置。也可以自行配置语音服务。</p>
          : <p>本机账号也可以配置语音服务。先准备一个已开通语音合成的供应商账号。</p>)}
        {isolated ? <p>当前验收环境无法直接打开语音配置。请在正常安装的工作台中完成设置，配置后返回重新检测。</p>
          : <>
              <p>进入工作台，打开「设置 → 形象与音色 → 打开配置」。在配置页选「设置 → 语音合成」，添加已开通的火山引擎、阿里云百炼或 MiniMax 服务，然后设为默认。</p>
              {butler && <div className="ben-wb__firstuse-line">
                {butler.running
                  ? <GuideButton onClick={() => onManage('open')} disabled={checking}>打开配置 ↗</GuideButton>
                  : <GuideButton onClick={() => onManage('start')} disabled={checking}>启动服务</GuideButton>}
              </div>}
            </>}
        <p>配置后先重新检测。确认播客已开启、早报有可用资讯后，实际出一份早报，再播放对应的音频。</p>
        <div className="ben-wb__firstuse-line">
          <GuideButton onClick={onRecheck} disabled={checking}>重新检测语音播客</GuideButton>
        </div>
      </div>
    </details>
  )
}
