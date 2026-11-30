/**
 * 手机「健身打卡」(2026-11-30,工作台第七回合「魅力值」)。与第六回合记账入口同一套机制。
 *
 * 维护者拍板「手机也要」:小米「事务官」App 首页那一排第八颗(排在「记账」后面)进这一页 ——
 * 连续天数 + 今天该练 + 打卡表单(部位、时长)+ 本周七格。两步打一次卡:点图标 → 选部位(默认今天该练的那个)点「打卡」。
 *   - 读:手机本来就拉的 `/state.desk.fitness`(电脑只在自媒体运营模板下给;缺席 = 电脑上没开,如实说);
 *   - 写:`POST /desk/fitness/add`,配对设备令牌随现有请求链路带(在家直连 8791,出门经房间,channel-worker 白名单放了这一条)。
 *     不带日期 —— 电脑按它本机的「今天」记,与它算连续天数用的是同一个钟。记完刷新一次;电脑那一格靠 `/state` 广播下一拍就变。
 *
 * **规则不在手机上算**:连续天数、今天该练、部位提醒、本周七格都是电脑算好的 `summary`(规则只在工作台
 * src/fitnessRules.ts 一处),这里原样写。`desk` 有、`fitness` 没有 = 电脑上还是第六回合那版,说清先升级。
 * 连不上电脑如实说「这次没打上卡」,不静默丢。删一笔、改周计划、定目标都在电脑上做。
 */
import { useState, type FormEvent } from 'react';
import { useFeed } from '../hooks';
import { useSession } from '../session';
import { FITNESS_PARTS, FITNESS_WEEKDAYS, type FitnessPart, type FitnessSummary } from '../api/protocol';
import './fitness.css';

export const FITNESS_PAGE_COPY = {
  off: '电脑上没开魅力值',
  offNote: '「魅力值」在电脑的自媒体运营模板里;电脑切到那个模板,这里就能打卡。',
  old: '电脑上的工作台还是旧版,升级之后才能在手机上打卡',
  stale: '电脑现在连不上:下面是上次看到的数',
  streak: '连续打卡',
  days: '天',
  week: '本周',
  weekdays: ['一', '二', '三', '四', '五', '六', '日'],
  part: '部位',
  minutes: '时长(分钟,可不填)',
  add: '打卡',
  adding: '在打卡…',
  added: '打上卡了,电脑那边下一拍就显示',
  badMinutes: '时长要填正整数(分钟)',
  offline: '连不上电脑,这次没打上卡',
  notAdded: '这次没打上卡',
} as const;

/** 提示那一行:今天排了部位先说「今天该练」,没排说部位提醒(文字与电脑那一格一样;只是拼字,不算)。 */
function hintOf(summary: FitnessSummary): string | undefined {
  if (summary.today_plan !== undefined) return `今天该练：${summary.today_plan}`;
  if (summary.reminder !== undefined) return `${summary.reminder.part}已经 ${summary.reminder.days} 天没练了，建议今天安排`;
  return undefined;
}

type Note = { tone: 'ok' | 'bad'; text: string } | null;

export function FitnessPage() {
  const session = useSession();
  const snapshot = useFeed(session.feed);
  const desk = snapshot.state.desk;
  /** null = 还没点过:跟着今天该练的部位走。 */
  const [part, setPart] = useState<FitnessPart | null>(null);
  const [minutes, setMinutes] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note>(null);

  if (desk === undefined) {
    return (
      <div className="ba-fit">
        <p className="ba-settings__line">{FITNESS_PAGE_COPY.off}</p>
        <p className="ba-settings__dim">{FITNESS_PAGE_COPY.offNote}</p>
      </div>
    );
  }
  const summary = desk.fitness?.summary;
  if (summary === undefined) {
    return (
      <div className="ba-fit">
        <p className="ba-settings__line">{FITNESS_PAGE_COPY.old}</p>
      </div>
    );
  }

  const chosen: FitnessPart = part ?? summary.today_plan ?? FITNESS_PARTS[0];
  const todayIndex = FITNESS_WEEKDAYS.indexOf(summary.today_weekday);
  const hint = hintOf(summary);

  const add = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    const text = minutes.trim();
    const value = Number(text);
    if (text !== '' && (!Number.isInteger(value) || value <= 0 || value > 1440)) { setNote({ tone: 'bad', text: FITNESS_PAGE_COPY.badMinutes }); return; }
    setBusy(true);
    setNote(null);
    const result = await session.client.json('/desk/fitness/add', { method: 'POST', body: { part: chosen, ...(text === '' ? {} : { minutes: value }) } });
    setBusy(false);
    if (!result.ok) {
      setNote({ tone: 'bad', text: result.kind === 'network' ? FITNESS_PAGE_COPY.offline : `${FITNESS_PAGE_COPY.notAdded}:${result.error}` });
      return;
    }
    setMinutes('');
    setNote({ tone: 'ok', text: FITNESS_PAGE_COPY.added });
    void session.feed.refresh();
  };

  return (
    <div className="ba-fit">
      {!snapshot.connected && snapshot.connecting !== true && <p className="ba-settings__dim">{FITNESS_PAGE_COPY.stale}</p>}
      <div className="ba-fit__streak" role="group" aria-label={FITNESS_PAGE_COPY.streak}>
        <span className="ba-fit__k">{FITNESS_PAGE_COPY.streak}</span>
        <span className="ba-fit__big-row">
          <strong className="ba-fit__big">{summary.streak}</strong>
          <span className="ba-fit__unit">{FITNESS_PAGE_COPY.days}</span>
        </span>
      </div>
      {hint !== undefined && <p className="ba-fit__hint">{hint}</p>}
      <ol className="ba-fit__week" aria-label={FITNESS_PAGE_COPY.week}>
        {FITNESS_WEEKDAYS.map((day, index) => (
          <li key={day} data-done={summary.week_days[index] === true} data-today={index === todayIndex}>
            <span className="ba-fit__wd">{FITNESS_PAGE_COPY.weekdays[index]}</span>
            <span className="ba-fit__tick" aria-hidden="true">{summary.week_days[index] === true ? '✓' : ''}</span>
          </li>
        ))}
      </ol>
      <form className="ba-fit__form" onSubmit={(event) => { void add(event); }}>
        <div className="ba-fit__parts" role="group" aria-label={FITNESS_PAGE_COPY.part}>
          {FITNESS_PARTS.map((one) => (
            <button key={one} type="button" className="ba-btn ba-btn--ghost ba-fit__chip" aria-pressed={chosen === one} onClick={() => setPart(one)}>
              {one}
            </button>
          ))}
        </div>
        <input className="ba-input" inputMode="numeric" aria-label={FITNESS_PAGE_COPY.minutes} placeholder={FITNESS_PAGE_COPY.minutes} value={minutes} disabled={busy} onChange={(event) => setMinutes(event.target.value)} />
        <button type="submit" className="ba-btn ba-btn--big" disabled={busy}>{busy ? FITNESS_PAGE_COPY.adding : FITNESS_PAGE_COPY.add}</button>
      </form>
      {note !== null && <p className="ba-fit__note" data-tone={note.tone} role={note.tone === 'ok' ? 'status' : 'alert'}>{note.text}</p>}
    </div>
  );
}
