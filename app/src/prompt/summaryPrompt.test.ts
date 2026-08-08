/**
 * summaryPrompt：自动摘要请求构建（§4.2 模板）与 L1 关键词校验补遗。
 */
import { describe, it, expect } from 'vitest';
import {
  SUMMARY_PROMPT_VERSION,
  buildSummaryRequest,
  validateSummary,
  l1Keywords,
} from './summaryPrompt';
import { newCampaign } from '@/stores/campaignStore';
import type { Campaign } from '@/types';

function makeCampaign(): Campaign {
  const c = newCampaign('迷雾小镇', 'coc7');
  c.pc.name = '侦探艾伦';
  c.summary = '旧摘要：艾伦抵达小镇。';
  c.npcs = [
    {
      id: 'n1',
      name: '老汤姆',
      alive: true,
      publicInfo: { appearance: 'a', personality: 'b' },
      secret: { motive: 'm', secrets: [], fears: [], agenda: [] },
      affection: 0,
      attitudeStage: '中立',
      relations: [],
      emotion: 'calm',
    },
    {
      id: 'n2',
      name: '死去的线人',
      alive: false,
      publicInfo: { appearance: 'a', personality: 'b' },
      secret: { motive: 'm', secrets: [], fears: [], agenda: [] },
      affection: 0,
      attitudeStage: '敌对',
      relations: [],
      emotion: 'calm',
    },
  ];
  c.quests = [
    { id: 'q1', name: '调查失踪案', type: 'main', status: 'active', desc: '', milestones: [] },
    { id: 'q2', name: '旧案', type: 'side', status: 'completed', desc: '', milestones: [] },
  ];
  c.worldbook = [
    {
      id: 'w1',
      name: '小镇历史',
      enabled: true,
      trigger: 'constant',
      keywords: [],
      probability: 100,
      priority: 50,
      depth: 4,
      content: 'x',
    },
    {
      id: 'w2',
      name: '教堂',
      enabled: true,
      trigger: 'keyword',
      keywords: ['教堂'],
      probability: 100,
      priority: 50,
      depth: 4,
      content: 'y',
    },
  ];
  return c;
}

describe('buildSummaryRequest', () => {
  it('结构：system 定角色纪律 + user 含格式规范/旧摘要/历史/800 字限制', () => {
    const msgs = buildSummaryRequest(makeCampaign(), '[第1楼·玩家] 我走进教堂');
    expect(msgs).toHaveLength(2);
    expect(msgs[0].role).toBe('system');
    expect(msgs[0].content).toContain('跑团主持人助理');
    expect(msgs[0].content).toContain('不要解释');

    const user = msgs[1];
    expect(user.role).toBe('user');
    // 保留/删除项与格式规范
    expect(user.content).toContain('角色关系');
    expect(user.content).toContain('未解决的主线任务');
    expect(user.content).toContain('氛围性文字');
    expect(user.content).toContain('【设定】');
    expect(user.content).toContain('【剧情进展】');
    expect(user.content).toContain('【待解决】');
    expect(user.content).toContain('800 汉字');
    // 旧摘要与对话历史
    expect(user.content).toContain('【旧摘要】\n旧摘要：艾伦抵达小镇。');
    expect(user.content).toContain('【对话历史】\n[第1楼·玩家] 我走进教堂');
    expect(SUMMARY_PROMPT_VERSION).toBe('v1');
  });

  it('无旧摘要时显示（无）', () => {
    const c = makeCampaign();
    c.summary = '';
    const msgs = buildSummaryRequest(c, 'x');
    expect(msgs[1].content).toContain('【旧摘要】\n（无）');
  });
});

describe('validateSummary', () => {
  it('L1 关键词 = 战役名 + 角色名 + 活着的 NPC + active 任务 + 常驻世界书', () => {
    const keys = l1Keywords(makeCampaign());
    expect(keys).toContain('迷雾小镇');
    expect(keys).toContain('侦探艾伦');
    expect(keys).toContain('老汤姆');
    expect(keys).not.toContain('死去的线人');
    expect(keys).toContain('调查失踪案');
    expect(keys).not.toContain('旧案');
    expect(keys).toContain('小镇历史');
    expect(keys).not.toContain('教堂'); // 关键词触发非常驻
  });

  it('全部命中：原样返回，无补遗', () => {
    const c = makeCampaign();
    const full = `【设定】迷雾小镇，侦探艾伦与老汤姆。小镇历史……\n【剧情进展】调查失踪案进行中。`;
    const r = validateSummary(full, c);
    expect(r.missing).toEqual([]);
    expect(r.text).toBe(full);
  });

  it('缺失关键词：追加【设定补遗】', () => {
    const c = makeCampaign();
    const r = validateSummary('【设定】迷雾小镇。\n【剧情进展】侦探艾伦四处打探。', c);
    expect(r.missing).toEqual(['老汤姆', '调查失踪案', '小镇历史']);
    expect(r.text).toContain('【设定补遗】老汤姆、调查失踪案、小镇历史');
  });
});
