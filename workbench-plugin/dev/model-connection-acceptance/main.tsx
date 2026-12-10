import { createRoot } from 'react-dom/client'
import { FirstRunFlow } from '../../src/client/firstrun/FirstRunFlow.tsx'
import { STYLE } from '../../src/client/style.ts'
const config = await fetch('/qa/config').then(r => r.json())
const hostStyle = `#root{--dsw-alias-bg-base:#dedede;--dsw-alias-label-primary:#1c1c1c;--dsw-alias-label-secondary:#626262;--dsw-alias-label-tertiary:#787878;--dsw-alias-border-l1:#d4d4d4;--dsw-alias-border-l2:#d4d4d4;--dsw-alias-state-business-primary:#1c1c1c;--dsw-alias-state-error-primary:#a42626;--dsw-alias-interactive-bg-hover:#e7e7e7;color-scheme:light}`
createRoot(document.getElementById('root')!).render(<div className="ben-wb" data-theme="light"><style>{hostStyle}{STYLE}</style><FirstRunFlow readClipboard={async () => ''} baseUrl={config.baseUrl} state={{ agents: [], sessions: [], quota: {}, now: new Date().toISOString(), stale: false }} onDone={() => {}} /></div>)
