/**
 * 手机资讯设置里的「AI 日报」筛选两栏(2026-11-29 自媒体布局第三回合第 5 项):关注 / 不感兴趣只由他填,
 * 一行一条;填了才筛(AI 早报按它 + 他手上的工作打分,0 分不进早报),两栏都空 = 偏好不存在、全收。
 */
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NewsSettings } from '../src/feed/NewsSettings';
import type { AidjView } from '../src/feed/aidjModel';
import type { NewsView } from '../src/feed/newsModel';
import { SessionContext, type Session } from '../src/session';
import { createApiClient } from '../src/api/client';
import { createVoiceApi } from '../src/api/voice';
import { createCallApi } from '../src/api/call';
import { createAppearanceFeed } from '../src/swarm/appearance';
import { emptyState } from '../src/api/protocol';
import type { FeedSnapshot, StateFeed } from '../src/api/stateFeed';
import { fakeChannel, fakeRouted } from './wbchFakes';

function fakeFeed(): StateFeed {
  const snapshot: FeedSnapshot = { state: emptyState(), connected: true, error: undefined };
  return { get: () => snapshot, subscribe: () => () => {}, async refresh() {}, stop() {} };
}

const NEWS: NewsView = {
  date: '2026-09-21',
  groups: [],
  config: { version: 1, enabled: true, per_project: 5, podcast: true, podcast_minutes: 4, interests: [] },
  last_run_at: 100,
};

const AIDJ: AidjView = {
  status: 'ready',
  fetched_at: 1,
  config: { enabled: true, base_url: 'http://your-aiboo-host:3456', push_interests: true, token_set: false },
};

/** 记下发给 `/feed/aidj/config` 的每一次 body。`aidj: 'off'` = 这台工作台没接 AIDJ。 */
function mount(aidj: AidjView | 'off', start: NewsView = NEWS) {
  const posts: Record<string, unknown>[] = [];
  const configPosts: Record<string, unknown>[] = [];
  let news = start;
  let config = aidj === 'off' ? AIDJ.config : aidj.config;
  const pairing = { token: 't', host: 'h', port: 8791, deviceId: 'd' };
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const path = url.slice(url.indexOf('/', 'http://'.length));
    const json = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    if (path === '/feed') return json(news);
    if (path === '/feed/config') {
      const patch = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      configPosts.push(patch);
      news = { ...news, config: { ...news.config, ...(patch as Partial<NewsView['config']>) } };
      return json({ ok: true, config: news.config });
    }
    if (path === '/feed/aidj') {
      return aidj === 'off' ? json({ error: '还没接 Aiboo 的 AIDJ' }, 404) : json({ ...aidj, config });
    }
    if (path === '/feed/aidj/config') {
      const patch = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      posts.push(patch);
      // 服务端的口径:令牌**存得下但不回显**,只回 token_set。
      const { token, ...rest } = patch;
      config = {
        ...config,
        ...(rest as Partial<typeof config>),
        ...(typeof token === 'string' ? { token_set: token.trim() !== '' } : {}),
      };
      return json({ ok: true, config });
    }
    return json({ error: '没这条路' }, 404);
  }) as typeof fetch;
  const client = createApiClient({ pairing, fetchImpl, onUnauthorized: () => {} });
  const session: Session = {
    pairing,
    client: fakeRouted(client, 'direct'),
    direct: client,
    feed: fakeFeed(),
    voice: createVoiceApi(client),
    call: createCallApi(client),
    channel: fakeChannel({}),
    appearance: createAppearanceFeed(client),
    settings: { async load() { throw new Error('用不到'); }, async update() { throw new Error('用不到'); } },
    async unpair() {},
  };
  const view = render(<SessionContext.Provider value={session}><NewsSettings /></SessionContext.Provider>);
  return { ...view, posts, configPosts };
}


const WITH_PROJECT: NewsView = {
  ...NEWS,
  config: { ...NEWS.config, interests: [{ project_id: 'p1', project_name: '回响实验室', keywords: ['AI 工具'] }] },
};

describe('资讯偏好 · AI 日报筛选(2026-11-29)', () => {
  it('★ 两栏(关注 / 不感兴趣)一行一条;没填时空着,不替他猜一个字', async () => {
    mount(AIDJ, WITH_PROJECT);
    expect(await screen.findByLabelText('AI 日报 关注什么')).toHaveProperty('value', '');
    expect(screen.getByLabelText('AI 日报 不感兴趣')).toHaveProperty('value', '');
    // 项目那几行照旧(「AI 日报」是单独两栏,不混进去)。
    expect(screen.getByText('回响实验室 关注什么')).not.toBeNull();
  });

  it('★ 填了离开就存:整条偏好(project_id aihot-daily)接在项目后面,句子里的顿号、空格不拆', async () => {
    const { configPosts } = mount(AIDJ, WITH_PROJECT);
    const keywords = await screen.findByLabelText('AI 日报 关注什么');
    fireEvent.change(keywords, { target: { value: '大模型在内容市场端的能力更迭(图片、视频、代码编程大模型)\n小红书 / 抖音的平台规则与流量机制变化' } });
    fireEvent.blur(keywords);
    await waitFor(() => expect(configPosts).toHaveLength(1));
    expect(configPosts[0]).toEqual({ interests: [
      { project_id: 'p1', project_name: '回响实验室', keywords: ['AI 工具'] },
      { project_id: 'aihot-daily', project_name: 'AI 日报', keywords: ['大模型在内容市场端的能力更迭(图片、视频、代码编程大模型)', '小红书 / 抖音的平台规则与流量机制变化'] },
    ] });
    const excludes = screen.getByLabelText('AI 日报 不感兴趣');
    fireEvent.change(excludes, { target: { value: '芯片、算法等宏大话题;创作者扶持政策与商单变现动态' } });
    fireEvent.blur(excludes);
    await waitFor(() => expect(configPosts).toHaveLength(2));
    expect((configPosts[1]?.interests as { exclude_keywords?: string[] }[])[1]?.exclude_keywords)
      .toEqual(['芯片、算法等宏大话题', '创作者扶持政策与商单变现动态']);
  });

  it('两栏都清空 = 整条偏好撤掉(全收,和以前一样)', async () => {
    const start: NewsView = { ...NEWS, config: { ...NEWS.config, interests: [{ project_id: 'aihot-daily', project_name: 'AI 日报', keywords: ['图片大模型'] }] } };
    const { configPosts } = mount(AIDJ, start);
    const keywords = await screen.findByLabelText('AI 日报 关注什么');
    expect(keywords).toHaveProperty('value', '图片大模型');
    fireEvent.change(keywords, { target: { value: '' } });
    fireEvent.blur(keywords);
    await waitFor(() => expect(configPosts).toEqual([{ interests: [] }]));
  });
});
