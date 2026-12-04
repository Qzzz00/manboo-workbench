import { createRoot } from 'react-dom/client'
import { QuotaPanel } from '../../src/client/QuotaPanel.tsx'
import { STYLE } from '../../src/client/style.ts'
const { baseUrl } = await fetch('/qa/config').then(r => r.json())
createRoot(document.getElementById('root')!).render(<div className="ben-wb" data-theme="light" style={{ position: 'relative', padding: 32, minHeight: '100vh' }}><style>{STYLE}</style><p>隔离验收 · 下方余额和工具额度为测试数据</p><div style={{ width: 600 }}><QuotaPanel baseUrl={baseUrl} quota={{ dsh: { kind: 'balance', currency: 'CNY', total: '12.34', available: true }, codex: { kind: 'quota', windows: [{ label: '5h', left_pct: 60 }] } }} now={new Date().toISOString()} modelMode="own" agents={['dsh', 'codex']} /></div></div>)
