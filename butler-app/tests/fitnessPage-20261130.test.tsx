/**
 * 手机「健身打卡」(2026-11-30,工作台第七回合「魅力值」)。与第六回合记账入口同一套机制:
 * 首页那排图标加到第八颗(排在「记账」后面)→ 健身打卡页:连续天数 + 今天该练 + 打卡表单(部位、时长)+ 本周七格。
 *
 * 读手机本来就拉的 `/state.desk.fitness`,写 `POST /desk/fitness/add`(配对设备令牌随现有请求链路带)。
 * **规则不在手机上算**:连续天数、今天该练、部位提醒、本周七格都是电脑算好的 `summary`(规则只在工作台一处),这里原样写。
 * 日期也不在手机上定:不带 `at`,电脑按它本机的「今天」记。
 *
 * 盯住:
 *   ① 电脑没开(/state 没有 desk)→ 如实说,不给表单;电脑上是第六回合那版(desk 有、fitness 没有)→ 说清先升级;
 *   ② 连续天数 / 今天该练 / 本周七格原样显示 summary;今天没排时显示部位提醒;
 *   ③ 打卡:部位七项、默认今天该练的那个;时长可选 → POST /desk/fitness/add,记完刷新一次;
 *   ④ 连不上电脑 → 如实说这次没打上卡,不静默丢;时长不是正整数不发;
 *   ⑤ 首页那一排:给了 fitness 就多一颗「健身打卡」排在「记账」后面;名字 = 打卡页返回头上的字。
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { FITNESS_PAGE_COPY, FitnessPage } from '../src/fitness/FitnessPage';
import { HomeRail, RAIL_FITNESS_NAME, RAIL_LEDGER_NAME } from '../src/stage/HomeRail';
import { PAGE_TITLES } from '../src/nav/navModel';
import { SessionContext, type Session } from '../src/session';
import { createApiClient } from '../src/api/client';
import { createVoiceApi } from '../src/api/voice';
import { createCallApi } from '../src/api/call';
import { createAppearanceFeed } from '../src/swarm/appearance';
import { emptyState, type FitnessSummary, type FitnessView, type WorkbenchState } from '../src/api/protocol';
import type { FeedSnapshot, StateFeed } from '../src/api/stateFeed';
import { fakeChannel, fakeRouted } from './wbchFakes';

const EMPTY_PLAN = { mon: '', tue: '', wed: '', thu: '', fri: '', sat: '', sun: '' } as const;

const SUMMARY: FitnessSummary = {
  today: '2026-12-03',
  today_weekday: 'thu',
  streak: 5,
  week_done: 3,
  week_days: [false, true, true, true, false, false, false],
  today_plan: '腿',
};

function fitness(summary: FitnessSummary | null = SUMMARY): FitnessView {
  return {
    records: [{ id: 'f1', part: '胸', at: '2026-12-02', created_at: '2026-12-02T10:00:00.000Z' }],
    plan: { ...EMPTY_PLAN, thu: '腿' },
    goals: { week_text: '', month_text: '' },
    ...(summary === null ? {} : { summary }),
  };
}

function stateWith(desk: 'off' | 'old' | FitnessView): WorkbenchState {
  const base = { ...emptyState(), now: '2026-12-03T04:00:00.000Z', stale: false };
  if (desk === 'off') return base;
  const ledger = { goals: { week: '', month: '' }, cost: [], today_order: [] };
  return { ...base, desk: desk === 'old' ? ledger : { ...ledger, fitness: desk } };
}

function mount(state: WorkbenchState, fail?: 'network') {
  const posts: { path: string; body: Record<string, unknown> }[] = [];
  const pairing = { token: 't', host: 'h', port: 8791, deviceId: 'd' };
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (fail === 'network') throw new TypeError('Failed to fetch');
    const url = String(input);
    posts.push({ path: url.slice(url.indexOf('/', 'http://'.length)), body: JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown> });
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
  render(<SessionContext.Provider value={session}><FitnessPage /></SessionContext.Provider>);
  return { posts, refresh };
}

const group = (name: string): HTMLElement => screen.getByRole('group', { name });

describe('手机 · 健身打卡', () => {
  it('① 电脑没开(/state 没有 desk)→ 如实说,不给表单', () => {
    mount(stateWith('off'));
    expect(screen.getByText(FITNESS_PAGE_COPY.off)).toBeTruthy();
    expect(screen.queryByRole('button', { name: FITNESS_PAGE_COPY.add })).toBeNull();
  });

  it('① 电脑上是第六回合那版(desk 有、fitness 没有)→ 说清先升级,不给表单', () => {
    mount(stateWith('old'));
    expect(screen.getByText(FITNESS_PAGE_COPY.old)).toBeTruthy();
    expect(screen.queryByRole('button', { name: FITNESS_PAGE_COPY.add })).toBeNull();
  });

  it('② 连续天数 / 今天该练 / 本周七格:原样显示电脑算好的 summary', () => {
    mount(stateWith(fitness()));
    expect(within(group(FITNESS_PAGE_COPY.streak)).getByText('5')).toBeTruthy();
    expect(screen.getByText('今天该练：腿')).toBeTruthy();
    const days = within(screen.getByRole('list', { name: FITNESS_PAGE_COPY.week })).getAllByRole('listitem');
    expect(days.map((one) => one.getAttribute('data-done'))).toEqual(['false', 'true', 'true', 'true', 'false', 'false', 'false']);
    expect(days.map((one) => one.getAttribute('data-today'))).toEqual(['false', 'false', 'false', 'true', 'false', 'false', 'false']);
  });

  it('② 今天没排部位:显示部位提醒', () => {
    const { today_plan: _none, ...rest } = SUMMARY;
    mount(stateWith(fitness({ ...rest, reminder: { part: '背', days: 6 } })));
    expect(screen.getByText('背已经 6 天没练了，建议今天安排')).toBeTruthy();
  });

  it('③ 打卡:部位七项、默认今天该练的那个;时长可选 → POST /desk/fitness/add(不带日期),记完刷新', async () => {
    const { posts, refresh } = mount(stateWith(fitness()));
    const parts = within(group(FITNESS_PAGE_COPY.part)).getAllByRole('button').map((one) => one.textContent);
    expect(parts).toEqual(['胸', '背', '腿', '肩', '手臂', '核心', '有氧']);
    expect(screen.getByRole('button', { name: '腿', pressed: true })).toBeTruthy();
    fireEvent.change(screen.getByLabelText(FITNESS_PAGE_COPY.minutes), { target: { value: '40' } });
    fireEvent.click(screen.getByRole('button', { name: FITNESS_PAGE_COPY.add }));
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(posts).toEqual([{ path: '/desk/fitness/add', body: { part: '腿', minutes: 40 } }]);
    expect(screen.getByRole('status').textContent).toContain(FITNESS_PAGE_COPY.added);
  });

  it('③ 换个部位、不填时长也能打卡', async () => {
    const { posts } = mount(stateWith(fitness()));
    fireEvent.click(screen.getByRole('button', { name: '有氧' }));
    fireEvent.click(screen.getByRole('button', { name: FITNESS_PAGE_COPY.add }));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]?.body).toEqual({ part: '有氧' });
  });

  it('④ 时长不是正整数:不发,说一句', () => {
    const { posts } = mount(stateWith(fitness()));
    fireEvent.change(screen.getByLabelText(FITNESS_PAGE_COPY.minutes), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: FITNESS_PAGE_COPY.add }));
    expect(screen.getByRole('alert').textContent).toContain(FITNESS_PAGE_COPY.badMinutes);
    expect(posts).toHaveLength(0);
  });

  it('④ 连不上电脑:如实说这次没打上卡,不刷新', async () => {
    const { refresh } = mount(stateWith(fitness()), 'network');
    fireEvent.click(screen.getByRole('button', { name: FITNESS_PAGE_COPY.add }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain(FITNESS_PAGE_COPY.offline));
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe('首页那一排 · 健身打卡那颗', () => {
  it('⑤ 给了 fitness 就多一颗「健身打卡」,排在「记账」后面;图标是 bike;点了进打卡页', () => {
    const onOpen = vi.fn();
    render(<HomeRail ledger={{ onOpen: vi.fn() }} fitness={{ onOpen }} />);
    const buttons = within(document.querySelector<HTMLElement>('.ba-rail')!).getAllByRole('button');
    expect(buttons.map((one) => one.getAttribute('title'))).toEqual([RAIL_LEDGER_NAME, RAIL_FITNESS_NAME]);
    expect(buttons[1]?.querySelector('.ba-icon')?.getAttribute('data-icon')).toBe('bike');
    fireEvent.click(screen.getByRole('button', { name: `打开「${RAIL_FITNESS_NAME}」` }));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('⑤ 名字 = 打卡页返回头上的字', () => {
    expect(RAIL_FITNESS_NAME).toBe('健身打卡');
    expect(PAGE_TITLES.fitness).toBe(RAIL_FITNESS_NAME);
  });
});
