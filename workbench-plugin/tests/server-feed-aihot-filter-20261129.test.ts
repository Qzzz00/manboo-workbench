// @vitest-environment node
/**
 * AI 早报按「我当前的工作」过滤(2026-11-29 自媒体布局第三回合第 5 项;堵 AIHOT 漏勺)。
 *
 * 根因(Kimi 定位):AIHOT 日报组 score 固定写 3(AIHOT_DAILY_SCORE),不过相关度筛,芯片、官司、宏观政策全进早报。
 * 改法复用项目资讯那套打分(scoringPrompt / parseScoring / morningPicks 的 score > 0 门):
 * - 资讯配置里一条「AI 日报」领域偏好(interests 里 project_id = 'aihot-daily'),关键词与「不感兴趣」只由他填;
 * - 打分依据 = 关注 + 不感兴趣 + 他手上的工作(项目区在列项目、近期选题 / 事项标题,只读现成数据);
 * - 打分的方向舵是他读早报的目的:「及时掌握 AI 界最新的相关资讯,好蹭话题拍视频拿流量」;
 * - 0 分不进早报;模型接不上全收,早报里那一组如实标「今天没筛」;不经搜索(博查);
 * - 偏好不存在(做产品、或他没填)时逐字照旧:全收不过滤,也不为它问模型。
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createFeedService, parseFeedConfig, scoringPrompt, type SearchResult } from '../src/server/feed.ts'
import { AIHOT_PROJECT_ID, AIHOT_UNFILTERED_NAME } from '../src/server/feedAihot.ts'

const DAILY = JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures', 'aihot-daily-2026-10-14.json'), 'utf8')) as unknown
const TODAY = '2026-10-14'
const NOW = Date.parse(`${TODAY}T08:30:00`)
const dirs: string[] = []
afterEach(() => { while (dirs.length) rmSync(dirs.pop() as string, { recursive: true, force: true }) })

const AIHOT_PREF = {
  project_id: AIHOT_PROJECT_ID,
  project_name: 'AI 日报',
  keywords: ['大模型在内容市场端的能力更迭(图片、视频、代码编程大模型)'],
  exclude_keywords: ['芯片、算法等宏大话题', '宠物类账号的选题与起号手法'],
}

function makeFeed(over: { aihotChat?: 'ok' | 'throw' } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'wb-feed-aihot-filter-'))
  dirs.push(dir)
  const prompts: string[] = []
  const searched: string[] = []
  const feed = createFeedService({
    file: join(dir, 'feed.json'),
    configFile: join(dir, 'feed-config.json'),
    projects: async () => [{ id: 'p1', name: '回响实验室' }],
    search: async (query) => { searched.push(query); return { ok: true, results: [] as SearchResult[] } },
    chat: async (prompt) => {
      prompts.push(prompt)
      if (prompt.includes('蹭话题')) {
        if (over.aihotChat === 'throw') throw new Error('中转超时')
        // 偶数条给 4 分,奇数条给 0 分(命中不感兴趣 / 做不成内容);条数照提示里列了几条。
        const n = (prompt.match(/^\d+\. 《/gm) ?? []).length
        return JSON.stringify(Array.from({ length: n }, (_, i) => ({ i, score: i % 2 === 0 ? 4 : 0, why: i % 2 === 0 ? '能做成视频' : '芯片,不感兴趣' })))
      }
      return '[]'
    },
    aihotDaily: async () => DAILY,
    workContext: async () => ({ projects: ['回响实验室', '一地金毛'], topics: ['DeepSeek 限额那条怎么拍'] }),
    now: () => NOW,
  })
  return { feed, prompts, searched }
}

function aihotGroup(feed: ReturnType<typeof makeFeed>['feed']) {
  return feed.morning(TODAY).find(group => group.project_id === AIHOT_PROJECT_ID)
}

describe('偏好不存在:逐字照旧', () => {
  it('★ 没填 AI 日报偏好:全收(日报 3 / 快讯 2),不为它问模型', async () => {
    const { feed, prompts } = makeFeed()
    await feed.load()
    await feed.run()
    expect(prompts.some(prompt => prompt.includes('蹭话题'))).toBe(false)
    expect(new Set(feed.view(TODAY).groups.find(g => g.project_id === AIHOT_PROJECT_ID)?.items.map(item => item.score))).toEqual(new Set([3, 2]))
    expect(aihotGroup(feed)?.items).toHaveLength(8)
    expect(aihotGroup(feed)?.project_name).toBe('AI 日报')
  })

  it('scoringPrompt 不给新字段时与以前逐字相同(项目资讯那一问一个字没变)', () => {
    const rows: SearchResult[] = [{ title: '标题', url: 'https://a.example/1', snippet: '摘要', source: '某站' }]
    expect(scoringPrompt({ projectName: '工作台', keywords: ['Agent'], rows })).toBe([
      '我在做「工作台」,我关注的方向是:Agent。',
      '下面是今天搜到的候选资讯。请你逐条判断它跟我这个项目有没有关系、要不要跟进。',
      '',
      '0. 《标题》(某站)\n   摘要',
      '',
      '只回一个 JSON 数组,不要任何别的文字。每个元素:',
      '{"i": 候选的序号, "score": 0-5 的整数(与我的项目相关度,5 = 直接相关必须知道), '
      + '"why": "一句话说清它跟我的项目有什么关系(不超过 40 字,说不清就写\'关系不大\')", '
      + '"follow_up": true/false(我是不是该为它做点什么)}',
      '不相关的条目也要给出来,给 0 分。不要编造条目里没有的事实。',
    ].join('\n'))
  })
})

describe('填了 AI 日报偏好', () => {
  it('★ 打分那一问带着:关注、不感兴趣、他手上的工作、读早报的目的(蹭话题拍视频)', async () => {
    const { feed, prompts } = makeFeed()
    await feed.load()
    await feed.setConfig({ interests: [AIHOT_PREF] })
    await feed.run()
    const asked = prompts.find(prompt => prompt.includes('蹭话题')) ?? ''
    for (const piece of [AIHOT_PREF.keywords[0], '芯片、算法等宏大话题', '宠物类账号的选题与起号手法', '回响实验室', 'DeepSeek 限额那条怎么拍', '话题性', '时效性']) {
      expect(asked, piece).toContain(piece)
    }
  })

  it('★ 0 分的不进早报;进了的用模型那句理由', async () => {
    const { feed } = makeFeed()
    await feed.load()
    await feed.setConfig({ interests: [AIHOT_PREF] })
    await feed.run()
    const scored = feed.view(TODAY).groups.find(g => g.project_id === AIHOT_PROJECT_ID)?.items ?? []
    const passed = scored.filter(item => item.score > 0)
    expect(passed.length).toBeGreaterThan(0)
    expect(passed.length).toBeLessThan(scored.length)
    const group = aihotGroup(feed)
    expect(group?.items).toHaveLength(Math.min(passed.length, 8))
    expect(group?.items.every(item => item.why === '能做成视频')).toBe(true)
    expect(group?.project_name).toBe('AI 日报')
  })

  it('★ 模型打分没成:全收,早报里那一组如实标「今天没筛」,这一轮的话里也说', async () => {
    const { feed } = makeFeed({ aihotChat: 'throw' })
    await feed.load()
    await feed.setConfig({ interests: [AIHOT_PREF] })
    const result = await feed.run()
    expect(aihotGroup(feed)?.items).toHaveLength(8)
    expect(aihotGroup(feed)?.project_name).toBe(AIHOT_UNFILTERED_NAME)
    expect(result.note).toContain('今天没筛')
  })

  it('★ 不为它去搜(不经博查):AI 日报偏好只用来打分', async () => {
    const { feed, searched } = makeFeed()
    await feed.load()
    await feed.setConfig({ interests: [AIHOT_PREF] })
    await feed.run()
    expect(searched.some(query => query.includes('AI 日报'))).toBe(false)
  })

  it('偏好跨轮留着(同步项目清单时不把它当成删掉的项目丢掉)', async () => {
    const { feed } = makeFeed()
    await feed.load()
    await feed.setConfig({ interests: [AIHOT_PREF] })
    await feed.run()
    await feed.run()
    expect(feed.config().interests.find(one => one.project_id === AIHOT_PROJECT_ID)?.exclude_keywords).toEqual(AIHOT_PREF.exclude_keywords)
  })
})

describe('配置', () => {
  it('「不感兴趣」读得回来;缺席就不出现这个字段', () => {
    const config = parseFeedConfig({ interests: [AIHOT_PREF, { project_id: 'p1', project_name: 'x', keywords: [] }] })
    expect(config.interests[0]?.exclude_keywords).toEqual(AIHOT_PREF.exclude_keywords)
    expect(config.interests[1]).not.toHaveProperty('exclude_keywords')
  })
})
