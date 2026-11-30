/**
 * 手机「记账」(2026-11-30,工作台第六回合「账户余额与手机记账」)。
 *
 * 维护者:「直接看到我当下的余额是多少、在 AI 上投入了多少,相当于成本管理;手机端和电脑端互通,
 * 手机上记一笔,电脑上直接显示」。电脑上那一格叫「账户余额」(自媒体运营模板),这一页与它读写同一份小账本:
 *   - 读:手机本来就拉的 `/state.desk`(电脑只在自媒体运营模板下给;缺席 = 电脑上没开小账本,如实说);
 *   - 写:`POST /desk/cost/add | /desk/cost/remove`,配对设备令牌随现有请求链路带(在家直连 8791,
 *     出门经房间,channel-worker 的白名单放了这两条)。记完刷新一次;电脑那一格靠 `/state` 广播下一拍就变。
 *
 * **余额不在手机上算**:`desk.summary` 是电脑算好的(余额只在一处算,workbench-plugin/src/deskBalance.ts),这里原样写。
 * summary 缺席 = 电脑上还是第三回合的旧版工作台 —— 它不认「支出」,会把支出当充值记,所以不给表单,说清先升级。
 *
 * 两步记一笔:首页那一排点「记账」→ 填金额、点「记一笔」。类型默认支出(日常更多是记花销),
 * 工具默认最近那一笔的工具(连着记同一家最常见)。连不上电脑如实说「这笔没记上」,金额留着,不静默丢。
 * 删一笔先问一句(手机上点错比电脑上容易)。
 */
import { useState, type FormEvent } from 'react';
import { useFeed } from '../hooks';
import { useSession } from '../session';
import { DESK_COST_TOOLS, type DeskCostKind, type DeskCostRecord, type DeskCostTool } from '../api/protocol';
import './ledger.css';

export const LEDGER_COPY = {
  off: '电脑上没开小账本',
  offNote: '「账户余额」在电脑的自媒体运营模板里;电脑切到那个模板,这里就能看、能记。',
  old: '电脑上的工作台还是旧版,升级之后才能在手机上记账',
  stale: '电脑现在连不上:下面是上次看到的数',
  balance: '余额',
  monthTopup: '本月充值',
  monthSpend: '本月支出',
  kind: '类型',
  kinds: { spend: '支出', topup: '充值' },
  badge: { spend: '支', topup: '充' },
  tool: '工具',
  amount: '金额(元)',
  at: '日期',
  add: '记一笔',
  adding: '在记…',
  badAmount: '金额要填大于 0 的数',
  added: '记上了,电脑那边下一拍就显示',
  offline: '连不上电脑,这笔没记上',
  notAdded: '这笔没记上',
  records: '最近流水',
  empty: '还没有记账',
  confirmRemove: '确定删掉',
  cancelRemove: '算了',
  offlineRemove: '连不上电脑,没删掉',
  notRemoved: '没删掉',
} as const;

/** 手机上只列最近这么多条(电脑那一格是全部)。 */
export const LEDGER_RECENT = 20;

/** 类型按钮的顺序:默认那一项(支出)在前。 */
const KIND_ORDER: readonly DeskCostKind[] = ['spend', 'topup'];

function localDay(at: Date): string {
  const mm = String(at.getMonth() + 1).padStart(2, '0');
  const dd = String(at.getDate()).padStart(2, '0');
  return `${at.getFullYear()}-${mm}-${dd}`;
}

/** ¥ + 千分位、最多两位小数;负数(花超了)把负号写在 ¥ 前面 —— 与电脑那一格同一种写法。只管写,不算。 */
export function ledgerYuan(n: number): string {
  const text = `¥${Math.abs(n).toLocaleString('zh-CN', { maximumFractionDigits: 2 })}`;
  return n < 0 ? `-${text}` : text;
}

function removeLabel(record: DeskCostRecord): string {
  return `删掉这一笔 ${LEDGER_COPY.kinds[record.kind]} ${record.tool} ${record.at}`;
}

type Note = { tone: 'ok' | 'bad'; text: string } | null;

export function LedgerPage() {
  const session = useSession();
  const snapshot = useFeed(session.feed);
  const desk = snapshot.state.desk;
  const [kind, setKind] = useState<DeskCostKind>('spend');
  /** null = 还没点过:跟着最近那一笔的工具走。 */
  const [tool, setTool] = useState<DeskCostTool | null>(null);
  const [amount, setAmount] = useState('');
  const [at, setAt] = useState(() => localDay(new Date()));
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note>(null);
  const [confirming, setConfirming] = useState<string | null>(null);

  if (desk === undefined) {
    return (
      <div className="ba-ledger">
        <p className="ba-settings__line">{LEDGER_COPY.off}</p>
        <p className="ba-settings__dim">{LEDGER_COPY.offNote}</p>
      </div>
    );
  }

  const summary = desk.summary;
  const recent = desk.cost.slice(0, LEDGER_RECENT);
  const chosenTool: DeskCostTool = tool ?? desk.cost[0]?.tool ?? DESK_COST_TOOLS[0];

  const add = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    const text = amount.trim();
    const value = Number(text);
    if (text === '' || !Number.isFinite(value) || value <= 0) { setNote({ tone: 'bad', text: LEDGER_COPY.badAmount }); return; }
    setBusy(true);
    setNote(null);
    const result = await session.client.json('/desk/cost/add', { method: 'POST', body: { kind, tool: chosenTool, amount: value, at } });
    setBusy(false);
    if (!result.ok) {
      setNote({ tone: 'bad', text: result.kind === 'network' ? LEDGER_COPY.offline : `${LEDGER_COPY.notAdded}:${result.error}` });
      return;
    }
    setAmount('');
    setNote({ tone: 'ok', text: LEDGER_COPY.added });
    void session.feed.refresh();
  };

  const remove = async (record: DeskCostRecord): Promise<void> => {
    setBusy(true);
    setNote(null);
    const result = await session.client.json('/desk/cost/remove', { method: 'POST', body: { id: record.id } });
    setBusy(false);
    setConfirming(null);
    if (!result.ok) {
      setNote({ tone: 'bad', text: result.kind === 'network' ? LEDGER_COPY.offlineRemove : `${LEDGER_COPY.notRemoved}:${result.error}` });
      return;
    }
    void session.feed.refresh();
  };

  return (
    <div className="ba-ledger">
      {!snapshot.connected && snapshot.connecting !== true && <p className="ba-settings__dim">{LEDGER_COPY.stale}</p>}
      {summary === undefined
        ? <p className="ba-settings__line">{LEDGER_COPY.old}</p>
        : (
            <div className="ba-ledger__head">
              <div className="ba-ledger__balance" role="group" aria-label={LEDGER_COPY.balance}>
                <span className="ba-ledger__k">{LEDGER_COPY.balance}</span>
                <strong className="ba-ledger__big" data-negative={summary.balance < 0}>{ledgerYuan(summary.balance)}</strong>
              </div>
              <div className="ba-ledger__months">
                <div className="ba-ledger__month" role="group" aria-label={LEDGER_COPY.monthTopup}>
                  <span className="ba-ledger__k">{LEDGER_COPY.monthTopup}</span>
                  <span className="ba-ledger__mnum">{ledgerYuan(summary.month_topup)}</span>
                </div>
                <div className="ba-ledger__month" role="group" aria-label={LEDGER_COPY.monthSpend}>
                  <span className="ba-ledger__k">{LEDGER_COPY.monthSpend}</span>
                  <span className="ba-ledger__mnum">{ledgerYuan(summary.month_spend)}</span>
                </div>
              </div>
            </div>
          )}
      {summary !== undefined && (
        <form className="ba-ledger__form" onSubmit={(event) => { void add(event); }}>
          <div className="ba-ledger__seg" role="group" aria-label={LEDGER_COPY.kind}>
            {KIND_ORDER.map((one) => (
              <button key={one} type="button" className="ba-btn ba-btn--ghost ba-ledger__chip" aria-pressed={kind === one} onClick={() => setKind(one)}>
                {LEDGER_COPY.kinds[one]}
              </button>
            ))}
          </div>
          <div className="ba-ledger__seg" role="group" aria-label={LEDGER_COPY.tool}>
            {DESK_COST_TOOLS.map((one) => (
              <button key={one} type="button" className="ba-btn ba-btn--ghost ba-ledger__chip" aria-pressed={chosenTool === one} onClick={() => setTool(one)}>
                {one}
              </button>
            ))}
          </div>
          <div className="ba-ledger__row">
            <input className="ba-input ba-ledger__amount" inputMode="decimal" aria-label={LEDGER_COPY.amount} placeholder={LEDGER_COPY.amount} value={amount} disabled={busy} onChange={(event) => setAmount(event.target.value)} />
            <input className="ba-input ba-ledger__when" type="date" aria-label={LEDGER_COPY.at} value={at} disabled={busy} onChange={(event) => setAt(event.target.value)} />
          </div>
          <button type="submit" className="ba-btn ba-btn--big" disabled={busy}>{busy ? LEDGER_COPY.adding : LEDGER_COPY.add}</button>
        </form>
      )}
      {note !== null && <p className="ba-ledger__note" data-tone={note.tone} role={note.tone === 'ok' ? 'status' : 'alert'}>{note.text}</p>}
      <h2 className="ba-inbox__h">{LEDGER_COPY.records}</h2>
      {recent.length === 0
        ? <p className="ba-settings__dim">{LEDGER_COPY.empty}</p>
        : (
            <ul className="ba-ledger__list" aria-label={LEDGER_COPY.records}>
              {recent.map((record) => (
                <li key={record.id} className="ba-ledger__item" data-kind={record.kind}>
                  <span className="ba-ledger__day">{record.at}</span>
                  <span className="ba-ledger__badge" data-kind={record.kind}>{LEDGER_COPY.badge[record.kind]}</span>
                  <span className="ba-ledger__tool">{record.tool}</span>
                  <span className="ba-ledger__num">{`${record.kind === 'spend' ? '-' : '+'}${ledgerYuan(record.amount)}`}</span>
                  {confirming === record.id
                    ? (
                        <span className="ba-ledger__confirm">
                          <button type="button" className="ba-btn ba-btn--danger ba-ledger__chip" disabled={busy} onClick={() => { void remove(record); }}>{LEDGER_COPY.confirmRemove}</button>
                          <button type="button" className="ba-btn ba-btn--ghost ba-ledger__chip" onClick={() => setConfirming(null)}>{LEDGER_COPY.cancelRemove}</button>
                        </span>
                      )
                    : <button type="button" className="ba-ledger__del" aria-label={removeLabel(record)} onClick={() => setConfirming(record.id)}>×</button>}
                </li>
              ))}
            </ul>
          )}
    </div>
  );
}
