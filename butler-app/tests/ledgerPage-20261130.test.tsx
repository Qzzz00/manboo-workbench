/**
 * 手机「记账」(2026-11-30,工作台第六回合「账户余额与手机记账」)。
 *
 * 维护者:「手机端和电脑端互通,手机上记一笔,电脑上直接显示」。他手里能跑事务官的是小米手机。
 * 入口放在首页球下那一排图标的第七颗(那一排就是首页的入口 —— 维护者 10-03 定过「只留正在办和待确认两张卡,
 * 其他都做成 icon」):点图标进记账页 → 填金额、点「记一笔」,两步记一笔。
 *
 * 数据:读手机本来就拉的 `/state.desk`,写 `POST /desk/cost/add | /desk/cost/remove`(配对设备令牌随现有请求链路带)。
 *
 * 盯住:
 *   ① 电脑没开小账本(/state 没有 desk,比如电脑切在做产品模板)→ 如实说,不给表单;
 *   ② 余额大数字 + 本月充值 / 本月支出:**原样显示电脑算好的 summary**,手机不自己再算一遍(余额只在一处算);
 *   ③ 最近 20 条流水,类型徽标(充 / 支)分得开;
 *   ④ 记一笔:类型默认支出、工具四项(默认最近那一笔的工具)→ POST /desk/cost/add,记完刷新一次;
 *   ⑤ 连不上电脑 →「连不上电脑,这笔没记上」,金额留着不清;电脑拒了 → 它的话原样转达;
 *   ⑥ 删一笔先问一句,再 POST /desk/cost/remove;
 *   ⑦ 电脑上的工作台还是旧版(desk 有、summary 没有)→ 不让记(旧版会把支出当充值记),说清先升级;
 *   ⑧ 首页那一排:给了 ledger 就多一颗「记账」排在最后;名字 = 记账页返回头上的字。
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { LEDGER_COPY, LedgerPage } from '../src/ledger/LedgerPage';
import { HomeRail, RAIL_LEDGER_NAME, RAIL_MEETING_NAME, RAIL_NEWS_NAME } from '../src/stage/HomeRail';
import { PAGE_TITLES } from '../src/nav/navModel';
import { SessionContext, type Session } from '../src/session';
import { createApiClient } from '../src/api/client';
import { createVoiceApi } from '../src/api/voice';
import { createCallApi } from '../src/api/call';
import { createAppearanceFeed } from '../src/swarm/appearance';
import { emptyState, type DeskCostRecord, type DeskSummary, type WorkbenchState } from '../src/api/protocol';
import type { FeedSnapshot, StateFeed } from '../src/api/stateFeed';
import { fakeChannel, fakeRouted } from './wbchFakes';

function rec(id: string, kind: DeskCostRecord['kind'], tool: DeskCostRecord['tool'], amount: number, at: string): DeskCostRecord {
  return { id, kind, tool, amount, at, created_at: `${at}T00:00:00.000Z` };
}

const SUMMARY: DeskSummary = { balance: 1065, month: '2026-11', month_topup: 1065, month_spend: 0 };

function withDesk(cost: DeskCostRecord[], summary: DeskSummary | undefined = SUMMARY): WorkbenchState {
  return {
    ...emptyState(),
    now: '2026-11-30T04:00:00.000Z',
    stale: false,
    desk: { goals: { week: '', month: '' }, cost, today_order: [], ...(summary === undefined ? {} : { summary }) },
  };
}

const THREE = [
  rec('c-k', 'topup', 'Kimi', 799, '2026-11-29'),
  rec('c-c', 'topup', 'Claude', 133, '2026-11-29'),
  rec('c-x', 'topup', 'Codex', 133, '2026-11-29'),
];

type Fail = 'network' | { status: number; error: string };

function mount(state: WorkbenchState, fail?: Fail) {
  const posts: { path: string; body: Record<string, unknown> }[] = [];
  const pairing = { token: 't', host: 'h', port: 8791, deviceId: 'd' };
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (fail === 'network') throw new TypeError('Failed to fetch');
    const url = String(input);
    const path = url.slice(url.indexOf('/', 'http://'.length));
    posts.push({ path, body: JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown> });
    if (fail !== undefined) return new Response(JSON.stringify({ error: fail.error }), { status: fail.status, headers: { 'content-type': 'application/json' } });
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  const client = createApiClient({ pairing, fetchImpl, onUnauthorized: () => {} });
  const refresh = vi.fn(async () => {});
  const snapshot: FeedSnapshot = { state, connected: true, error: undefined };
  const feed: StateFeed = { get: () => snapshot, subscribe: () => () => {}, refresh, stop() {} };
  const session: Session = {
    pairing,
    client: fakeRouted(client, 'direct'),
    direct: client,
    feed,
    voice: createVoiceApi(client),
    call: createCallApi(client),
    channel: fakeChannel({}),
    appearance: createAppearanceFeed(client),
    settings: { async load() { throw new Error('用不到'); }, async update() { throw new Error('用不到'); } },
    async unpair() {},
  };
  render(<SessionContext.Provider value={session}><LedgerPage /></SessionContext.Provider>);
  return { posts, refresh };
}

const amountBox = (): HTMLInputElement => screen.getByLabelText(LEDGER_COPY.amount) as HTMLInputElement;
const dateBox = (): HTMLInputElement => screen.getByLabelText(LEDGER_COPY.at) as HTMLInputElement;
const group = (name: string): HTMLElement => screen.getByRole('group', { name });

describe('手机 · 记账', () => {
  it('① 电脑没开小账本(/state 没有 desk)→ 如实说,不给表单', () => {
    mount({ ...emptyState(), now: '2026-11-30T04:00:00.000Z', stale: false });
    expect(screen.getByText(LEDGER_COPY.off)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: LEDGER_COPY.add })).toBeNull();
  });

  it('② 余额大数字 + 本月充值 / 本月支出:原样显示电脑算好的 summary,手机不自己再算', () => {
    // 故意给一份与流水对不上的 summary:手机照 summary 写,证明它没自己加一遍。
    mount(withDesk([rec('c-1', 'topup', 'Kimi', 10, '2026-11-30')], { balance: 1065, month: '2026-11', month_topup: 900, month_spend: 35.5 }));
    expect(within(group(LEDGER_COPY.balance)).getByText('¥1,065')).toBeInTheDocument();
    expect(within(group(LEDGER_COPY.monthTopup)).getByText('¥900')).toBeInTheDocument();
    expect(within(group(LEDGER_COPY.monthSpend)).getByText('¥35.5')).toBeInTheDocument();
  });

  it('③ 最近 20 条流水;类型徽标分得开(充 / 支)', () => {
    const many = Array.from({ length: 25 }, (_, i) => rec(`c-${i}`, i === 0 ? 'spend' : 'topup', 'Kimi', i + 1, '2026-11-30'));
    mount(withDesk(many));
    const items = within(screen.getByRole('list', { name: LEDGER_COPY.records })).getAllByRole('listitem');
    expect(items).toHaveLength(20);
    expect(items[0]).toHaveAttribute('data-kind', 'spend');
    expect(within(items[0] as HTMLElement).getByText(LEDGER_COPY.badge.spend)).toBeInTheDocument();
    expect(items[0]).toHaveTextContent('-¥1');
    expect(items[1]).toHaveAttribute('data-kind', 'topup');
    expect(within(items[1] as HTMLElement).getByText(LEDGER_COPY.badge.topup)).toBeInTheDocument();
    expect(items[1]).toHaveTextContent('+¥2');
  });

  it('④ 记一笔:类型默认支出、工具四项(默认最近那一笔的工具)→ POST /desk/cost/add,记完刷新一次、金额清空', async () => {
    const { posts, refresh } = mount(withDesk(THREE));
    expect(screen.getByRole('button', { name: LEDGER_COPY.kinds.spend, pressed: true })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: LEDGER_COPY.kinds.topup, pressed: false })).toBeInTheDocument();
    const tools = within(group(LEDGER_COPY.tool)).getAllByRole('button').map((one) => one.textContent);
    expect(tools).toEqual(['Codex', 'Claude', 'Kimi', '其他']);
    expect(screen.getByRole('button', { name: 'Kimi', pressed: true })).toBeInTheDocument();
    fireEvent.change(amountBox(), { target: { value: '30' } });
    fireEvent.click(screen.getByRole('button', { name: LEDGER_COPY.add }));
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(posts).toEqual([{ path: '/desk/cost/add', body: { kind: 'spend', tool: 'Kimi', amount: 30, at: dateBox().value } }]);
    expect(dateBox().value).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(screen.getByRole('status')).toHaveTextContent(LEDGER_COPY.added);
    expect(amountBox().value).toBe('');
  });

  it('④ 换成充值、工具「其他」照样记', async () => {
    const { posts } = mount(withDesk(THREE));
    fireEvent.click(screen.getByRole('button', { name: LEDGER_COPY.kinds.topup }));
    fireEvent.click(screen.getByRole('button', { name: '其他' }));
    fireEvent.change(amountBox(), { target: { value: '200' } });
    fireEvent.click(screen.getByRole('button', { name: LEDGER_COPY.add }));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]?.body).toMatchObject({ kind: 'topup', tool: '其他', amount: 200 });
  });

  it('金额空着 / 不是正数:不发,说一句', () => {
    const { posts } = mount(withDesk(THREE));
    fireEvent.change(amountBox(), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: LEDGER_COPY.add }));
    expect(screen.getByRole('alert')).toHaveTextContent(LEDGER_COPY.badAmount);
    expect(posts).toHaveLength(0);
  });

  it('⑤ 连不上电脑:如实说「连不上电脑,这笔没记上」,金额留着不清,不刷新', async () => {
    const { refresh } = mount(withDesk(THREE), 'network');
    fireEvent.change(amountBox(), { target: { value: '30' } });
    fireEvent.click(screen.getByRole('button', { name: LEDGER_COPY.add }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(LEDGER_COPY.offline));
    expect(amountBox().value).toBe('30');
    expect(refresh).not.toHaveBeenCalled();
  });

  it('⑤ 电脑拒了(400 之类):把它的话原样转达,金额留着', async () => {
    mount(withDesk(THREE), { status: 400, error: 'tool 只认 Codex / Claude / Kimi' });
    fireEvent.change(amountBox(), { target: { value: '30' } });
    fireEvent.click(screen.getByRole('button', { name: LEDGER_COPY.add }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('tool 只认 Codex / Claude / Kimi'));
    expect(screen.getByRole('alert')).toHaveTextContent(LEDGER_COPY.notAdded);
    expect(amountBox().value).toBe('30');
  });

  it('⑥ 删一笔先问一句,再 POST /desk/cost/remove;记完刷新', async () => {
    const { posts, refresh } = mount(withDesk([rec('c-s', 'spend', 'Kimi', 20, '2026-11-30'), ...THREE]));
    fireEvent.click(screen.getByRole('button', { name: '删掉这一笔 支出 Kimi 2026-11-30' }));
    expect(posts).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: LEDGER_COPY.confirmRemove }));
    await waitFor(() => expect(posts).toEqual([{ path: '/desk/cost/remove', body: { id: 'c-s' } }]));
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  });

  it('⑦ 电脑上的工作台还是旧版(desk 有、summary 没有)→ 不让记,说清先升级', () => {
    mount(withDesk(THREE, undefined));
    expect(screen.getByText(LEDGER_COPY.old)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: LEDGER_COPY.add })).toBeNull();
  });
});

describe('首页那一排 · 记账那颗', () => {
  it('⑧ 给了 ledger 就多一颗「记账」,排在最后;图标是 ticket;点了进记账页', () => {
    const onOpen = vi.fn();
    render(<HomeRail news={{ onOpen: vi.fn() }} meeting={{ onOpen: vi.fn() }} ledger={{ onOpen }} />);
    const buttons = within(document.querySelector<HTMLElement>('.ba-rail')!).getAllByRole('button');
    expect(buttons.map((one) => one.getAttribute('title'))).toEqual([RAIL_NEWS_NAME, RAIL_MEETING_NAME, RAIL_LEDGER_NAME]);
    expect(buttons[2]?.querySelector('.ba-icon')?.getAttribute('data-icon')).toBe('ticket');
    fireEvent.click(screen.getByRole('button', { name: `打开「${RAIL_LEDGER_NAME}」` }));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('⑧ 名字 = 记账页返回头上的字(读屏念的与到了之后看到的一样)', () => {
    expect(RAIL_LEDGER_NAME).toBe('记账');
    expect(PAGE_TITLES.ledger).toBe(RAIL_LEDGER_NAME);
  });

  it('没给 ledger → 这一排一颗不多', () => {
    render(<HomeRail news={{ onOpen: vi.fn() }} />);
    expect(within(document.querySelector<HTMLElement>('.ba-rail')!).getAllByRole('button')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: `打开「${RAIL_LEDGER_NAME}」` })).toBeNull();
  });
});
