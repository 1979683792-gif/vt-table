/**
 * 剧本包导入测试：完整包映射 / 最小包 / 非法输入。
 * Dexie 打桩（node 环境无 indexedDB），与 relay.test.ts 同法。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ChatMessage, StateSnapshot } from '@/types';
import { db } from '@/stores/db';
import { importScenarioPack, isScenarioPack, scenarioPackSchema, applyPackContent, parseScenarioPack } from './scenarioPack';

let putMessages: (ChatMessage & { campaignId: string })[];
let putSnapshots: StateSnapshot[];

function stubDb() {
  putMessages = [];
  putSnapshots = [];
  vi.spyOn(db.campaigns, 'put').mockResolvedValue('' as never);
  vi.spyOn(db.messages, 'put').mockImplementation((async (m: ChatMessage & { campaignId: string }) => {
    putMessages.push(m);
    return m.id;
  }) as never);
  vi.spyOn(db.snapshots, 'put').mockImplementation((async (s: StateSnapshot) => {
    putSnapshots.push(s);
    return s.id;
  }) as never);
}

beforeEach(() => {
  vi.restoreAllMocks();
  stubDb();
});

const FULL_PACK = {
  format: 'curtain-scenario-pack',
  version: 1,
  _readme: '说明性键应被忽略', // 下划线说明键
  name: '雾港疑云',
  ruleSystem: 'coc7',
  tone: '阴郁的克苏鲁海港',
  synopsis: '调查员追查一连串失踪案。',
  worldbook: [
    {
      name: '雾港',
      group: '地理',
      trigger: 'constant',
      content: '终年被海雾笼罩的港口城市。',
      priority: 80,
    },
    { name: '老灯塔', keywords: ['灯塔'], content: '废弃灯塔，夜里仍有灯光。' }, // 全部走缺省值
  ],
  npcs: [
    {
      name: '老汤姆',
      publicInfo: { appearance: '独眼老人', personality: '油滑' },
      secret: { motive: '销赃', secrets: ['认识凶手'] },
      affection: -10,
    },
  ],
  quests: [
    {
      name: '失踪的船员',
      type: 'main',
      desc: '找到第三名失踪船员。',
      milestones: [{ name: '询问码头工人' }, { name: '潜入仓库', done: true }],
    },
    { name: '旁听的传闻', type: 'side', status: 'locked', desc: '酒馆里的耳语。' },
  ],
  clues: [{ name: '潮湿的绳索', desc: '仓库后门发现的绳段。' }],
  memos: [{ target: '老汤姆', content: '明晚去码头销赃', reveal_when: '拿到货运单' }],
  scene: { location: '雾港-码头区', time: '1925-04-11 21:00', time_of_day: 'night', weather: '雾' },
  opening: '海雾漫过栈桥，你踏上了雾港湿滑的石板路。',
  suggestedPc: {
    name: '林晚秋',
    persona: '辞职的报社记者。',
    attributes: { 侦查: 60 },
    skills: { 图书馆使用: 60 },
  },
};

describe('isScenarioPack 嗅探', () => {
  it('识别 format 字段', () => {
    expect(isScenarioPack({ format: 'curtain-scenario-pack' })).toBe(true);
    expect(isScenarioPack({ app: 'curtain-table' })).toBe(false);
    expect(isScenarioPack(null)).toBe(false);
  });
});

describe('importScenarioPack 完整包', () => {
  it('映射条目数、缺省值、开场楼与摘要拼接', async () => {
    const c = await importScenarioPack(FULL_PACK, { adoptSuggestedPc: true });

    // 战役级字段
    expect(c.name).toBe('雾港疑云');
    expect(c.ruleSystem).toBe('coc7');
    expect(c.tone).toBe('阴郁的克苏鲁海港');
    expect(c.summary).toBe('阴郁的克苏鲁海港\n\n调查员追查一连串失踪案。');
    expect(c.id).toBeTruthy();
    expect(c.createdAt).toBeGreaterThan(0);
    expect(c.variables).toEqual({});

    // 世界书：2 条；缺省值 enabled/trigger/probability/priority/depth
    expect(c.worldbook).toHaveLength(2);
    const wb1 = c.worldbook.find((e) => e.name === '雾港')!;
    expect(wb1.trigger).toBe('constant');
    expect(wb1.enabled).toBe(true);
    expect(wb1.probability).toBe(100);
    expect(wb1.priority).toBe(80);
    expect(wb1.depth).toBe(4);
    const wb2 = c.worldbook.find((e) => e.name === '老灯塔')!;
    expect(wb2.trigger).toBe('keyword');
    expect(wb2.keywords).toEqual(['灯塔']);
    expect(wb2.priority).toBe(50);

    // NPC：缺省值 affection/emotion/attitudeStage/alive，secret 缺省补齐
    expect(c.npcs).toHaveLength(1);
    const tom = c.npcs[0];
    expect(tom.affection).toBe(-10);
    expect(tom.emotion).toBe('calm');
    expect(tom.alive).toBe(true);
    expect(tom.secret.motive).toBe('销赃');
    expect(tom.secret.fears).toEqual([]);
    expect(tom.attitudeStage).toBeTruthy();

    // 任务/线索/备忘
    expect(c.quests).toHaveLength(2);
    const qMain = c.quests.find((q) => q.name === '失踪的船员')!;
    expect(qMain.status).toBe('active'); // 缺省
    expect(qMain.milestones).toEqual([
      { name: '询问码头工人', done: false },
      { name: '潜入仓库', done: true },
    ]);
    expect(c.quests.find((q) => q.name === '旁听的传闻')!.status).toBe('locked');
    expect(c.clues).toHaveLength(1);
    expect(c.clues[0].found).toBe(false); // 缺省
    expect(c.memos).toHaveLength(1);
    expect(c.memos[0].reveal_when).toBe('拿到货运单');

    // 场景
    expect(c.scene.location).toBe('雾港-码头区');
    expect(c.scene.weather).toBe('雾');

    // 建议角色卡采用：覆盖模板
    expect(c.pc.name).toBe('林晚秋');
    expect(c.pc.persona).toBe('辞职的报社记者。');
    expect(c.pc.attributes['侦查']).toBe(60);
    expect(c.pc.attributes['意志']).toBe(50); // 模板保留
    expect(c.pc.skills['图书馆使用']).toBe(60);

    // 开场：第 1 楼 assistant + 初始快照
    expect(putMessages).toHaveLength(1);
    expect(putMessages[0].floor).toBe(1);
    expect(putMessages[0].role).toBe('assistant');
    expect(putMessages[0].content).toBe('海雾漫过栈桥，你踏上了雾港湿滑的石板路。');
    expect(putMessages[0].stateSnapshotId).toBe(putSnapshots[0]?.id);
    expect(putSnapshots).toHaveLength(1);
    expect(putSnapshots[0].floor).toBe(1);
    expect(putSnapshots[0].campaignId).toBe(c.id);
  });

  it('不采用建议角色卡时使用规则模板空卡', async () => {
    const c = await importScenarioPack(FULL_PACK, { adoptSuggestedPc: false });
    expect(c.pc.name).toBe('调查员');
    expect(c.pc.attributes['意志']).toBe(50);
    expect(c.pc.skills['侦查']).toBe(25); // coc7 模板值
  });
});

describe('importScenarioPack 最小包', () => {
  it('仅 name + ruleSystem 也能导入', async () => {
    const c = await importScenarioPack({
      format: 'curtain-scenario-pack',
      version: 1,
      name: '空白剧本',
      ruleSystem: 'dnd5e',
    });
    expect(c.name).toBe('空白剧本');
    expect(c.ruleSystem).toBe('dnd5e');
    expect(c.worldbook).toEqual([]);
    expect(c.npcs).toEqual([]);
    expect(c.summary).toBe('');
    expect(c.scene.location).toBe('');
    expect(c.pc.attributes['力量']).toBe(10); // dnd5e 模板
    expect(putMessages).toHaveLength(0); // 无 opening 则无消息
    expect(putSnapshots).toHaveLength(0);
  });
});

describe('importScenarioPack 非法输入', () => {
  it('非对象 / 非剧本包 / 校验失败均抛中文错误', async () => {
    await expect(importScenarioPack('不是 json')).rejects.toThrow('剧本包数据必须是 JSON 对象');
    await expect(importScenarioPack(null)).rejects.toThrow('剧本包数据必须是 JSON 对象');
    await expect(importScenarioPack({ app: 'curtain-table' })).rejects.toThrow('不是剧本包文件');
    await expect(
      importScenarioPack({ format: 'curtain-scenario-pack', version: 1, ruleSystem: 'coc7' }),
    ).rejects.toThrow('剧本包格式不正确');
    await expect(
      importScenarioPack({
        format: 'curtain-scenario-pack',
        version: 1,
        name: 'x',
        ruleSystem: 'coc9',
      }),
    ).rejects.toThrow('剧本包格式不正确');
  });

  it('schema 忽略 _ 开头的说明性键', () => {
    const r = scenarioPackSchema.safeParse({
      format: 'curtain-scenario-pack',
      version: 1,
      _note: '这段是给人类看的',
      name: 'x',
      ruleSystem: 'custom',
    });
    expect(r.success).toBe(true);
  });
});

describe('applyPackContent 向导剧情导入（忽略规则与角色卡）', () => {
  it('只写入剧情内容：ruleSystem/pc 不变，剧情区覆盖且幂等', () => {
    const pack = parseScenarioPack(FULL_PACK);
    const base = {
      id: 'c1',
      name: '我的战役',
      ruleSystem: 'dnd5e' as const,
      createdAt: 1,
      summary: '旧摘要',
      variables: { chapter: 2 },
      tone: '旧基调',
      pc: {
        name: '自建角色',
        persona: '',
        attributes: { 力量: 15 },
        skills: {},
        resources: [],
        inventory: [],
        statusEffects: [],
      },
      npcs: [],
      quests: [],
      clues: [],
      worldbook: [],
      memos: [],
      timeline: [],
      scene: { location: '旧场景', time: '', mood: 'daily' },
      assets: [],
    };
    const next = applyPackContent(base, pack);

    // ★ 规则与人物完全不动（忽略包内 ruleSystem 与 suggestedPc）
    expect(next.ruleSystem).toBe('dnd5e');
    expect(next.pc.name).toBe('自建角色');
    expect(next.pc.attributes).toEqual({ 力量: 15 });
    expect(next.name).toBe('我的战役');
    expect(next.variables).toEqual({ chapter: 2 });

    // 剧情内容写入：worldbook/npcs/quests/clues/memos/scene/tone/synopsis
    expect(next.worldbook).toHaveLength(2);
    expect(next.npcs.map((n) => n.name)).toEqual(['老汤姆']);
    expect(next.quests).toHaveLength(2);
    expect(next.clues.map((c) => c.name)).toEqual(['潮湿的绳索']);
    expect(next.memos[0]).toMatchObject({ target: '老汤姆', content: '明晚去码头销赃' });
    expect(next.scene.location).toBe('雾港-码头区');
    expect(next.tone).toBe('阴郁的克苏鲁海港'); // 以剧本 tone 为准
    expect(next.summary).toBe('调查员追查一连串失踪案。');

    // 幂等：再次导入不产生重复条目
    const again = applyPackContent(next, pack);
    expect(again.worldbook).toHaveLength(2);
    expect(again.npcs).toHaveLength(1);
    // 原对象不被修改
    expect(base.worldbook).toHaveLength(0);
  });
});
