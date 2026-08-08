/**
 * buildApiMessages：API 模式消息结构（system 全量注入 / 历史角色映射 / 末尾 input+回执）。
 */
import { describe, it, expect } from 'vitest';
import { buildApiMessages, buildResultReceipt } from './apiMessages';
import { newCampaign } from '@/stores/campaignStore';
import type { ChatMessage } from '@/types';

function msg(role: ChatMessage['role'], floor: number, content: string): ChatMessage {
  return { id: `m${floor}`, floor, role, content, time: floor };
}

function makeCampaign() {
  const c = newCampaign('测试模组', 'coc7');
  c.pc.resources = [{ key: 'san', label: 'SAN', cur: 50, max: 50, style: 'bar' }];
  return c;
}

/** 带任务/备忘/长期记忆/常驻世界书/在场 NPC 的战役（场景化注入断言用） */
function makeRichCampaign() {
  const c = makeCampaign();
  c.scene.location = '废弃教堂';
  c.quests = [
    {
      id: 'q1',
      name: '调查失踪案',
      type: 'main',
      status: 'active',
      desc: '找到失踪的牧师',
      milestones: [
        { name: '进入教堂', done: true },
        { name: '找到地下室', done: false },
      ],
    },
  ];
  c.clues = [{ id: 'cl1', name: '血迹地图', found: true, desc: '' }];
  c.memos = [{ id: 'm1', target: '老汤姆', content: '他打算明晚销赃', createdAt: 1 }];
  c.summary = '玩家已抵达小镇并结识了老汤姆。';
  c.worldbook = [
    {
      id: 'wb1',
      name: '小镇历史',
      enabled: true,
      trigger: 'constant',
      keywords: [],
      probability: 100,
      priority: 50,
      depth: 4,
      content: '小镇建于 1820 年。',
    },
  ];
  c.npcs = [
    {
      id: 'n1',
      name: '老汤姆',
      alive: true,
      publicInfo: { appearance: '佝偻老人', personality: '狡黠' },
      secret: { motive: '销赃', secrets: ['认识凶手'], fears: [], agenda: ['明晚去码头'] },
      affection: 10,
      attitudeStage: '中立',
      relations: [],
      emotion: 'calm',
    },
  ];
  c.variables.present_npcs = ['老汤姆'];
  c.pc.attributes = { 力量: 12, 智力: 15 };
  c.pc.skills = { 侦查: 55 };
  return c;
}

describe('buildApiMessages', () => {
  it('system 含主持人准则与玩家角色卡，不含【近期对话】/【玩家本轮行动】', () => {
    const msgs = buildApiMessages(makeCampaign(), [], '我推门进去');
    expect(msgs[0].role).toBe('system');
    expect(msgs[0].content).toContain('【主持人准则】');
    expect(msgs[0].content).toContain('【玩家角色卡】');
    expect(msgs[0].content).toContain('围栏代码块包裹');
    expect(msgs[0].content).not.toContain('【近期对话】');
    expect(msgs[0].content).not.toContain('【玩家本轮行动】');
    // 无历史时：system + 末尾 user input
    expect(msgs).toHaveLength(2);
    expect(msgs[1]).toEqual({ role: 'user', content: '我推门进去' });
  });

  it('历史按 role 映射；OOC 跳过；判定卡合并进相邻 assistant', () => {
    const history: ChatMessage[] = [
      msg('user', 1, '我走进教堂'),
      msg('assistant', 2, '你推开教堂大门。'),
      msg(
        'system-check',
        3,
        '::vt-check::' +
          JSON.stringify({
            logId: 'l1',
            label: '侦查',
            expr: 'd100',
            rolls: [23],
            kept: [23],
            total: 23,
            target: 55,
            level: 'hard',
            mode: 'open',
          }),
      ),
      msg('user', 4, '[OOC] 先去倒杯水'),
      msg('user', 5, '我继续搜查祭坛'),
    ];
    const msgs = buildApiMessages(makeCampaign(), history, '我掀开祭坛布');
    // system + user + assistant(含判定行) + user + user(input 并入上一条 user)
    expect(msgs.map((m) => m.role)).toEqual(['system', 'user', 'assistant', 'user']);
    expect(msgs[1].content).toBe('我走进教堂');
    expect(msgs[2].content).toContain('你推开教堂大门。');
    expect(msgs[2].content).toContain('判定「侦查」：d100=23 vs 55');
    expect(msgs[3].content).toContain('我继续搜查祭坛');
    expect(msgs[3].content).toContain('我掀开祭坛布'); // 连续 user 合并
    expect(msgs[3].content).not.toContain('[OOC]');
  });

  it('末尾 user 附判定回执（ktp_result 围栏）', () => {
    const msgs = buildApiMessages(makeCampaign(), [], '我射击', {
      pendingResults: [{ label: '射击', expr: 'd100', roll: 12, target: 60, level: 'extreme' }],
    });
    const last = msgs[msgs.length - 1];
    expect(last.role).toBe('user');
    expect(last.content).toContain('我射击');
    expect(last.content).toContain('```ktp_result');
    expect(last.content).toContain('roll: 12');
    expect(last.content).toContain('level: extreme');
    expect(buildResultReceipt([{ label: 'x', expr: 'd100', roll: 1, level: 'fail' }])).toContain(
      '[前端判定回执]',
    );
  });

  it('recentFloors 限制历史楼数', () => {
    const history = Array.from({ length: 10 }, (_, i) => msg('user', i + 1, `第${i + 1}楼`));
    const msgs = buildApiMessages(makeCampaign(), history, '现在', { recentFloors: 3 });
    const text = msgs.map((m) => m.content).join('\n');
    expect(text).toContain('第10楼');
    expect(text).toContain('第8楼');
    expect(text).not.toContain('第7楼');
  });

  it("mode 'daily'：简版指令 + 状态快照 + 常驻世界书，不含全量层与任务备忘", () => {
    const msgs = buildApiMessages(makeRichCampaign(), [], '我四处看看', { mode: 'daily' });
    const sys = msgs[0].content;
    expect(msgs[0].role).toBe('system');
    expect(sys).toContain('本对话首轮已注入主持人准则'); // LIGHT_OUTPUT_REMINDER
    expect(sys).toContain('【当前状态快照】');
    expect(sys).toContain('地点 废弃教堂');
    expect(sys).toContain('【常驻世界书】');
    expect(sys).toContain('小镇历史');
    expect(sys).not.toContain('【主持人准则】');
    expect(sys).not.toContain('☑进入教堂'); // 任务详情/里程碑不注入
    expect(sys).not.toContain('销赃');
    expect(sys).not.toContain('【任务·备忘·长期记忆】');
    // L2 章节摘要常驻注入（有 summary 时）
    expect(sys).toContain('【长期记忆】');
    expect(sys).toContain('玩家已抵达小镇并结识了老汤姆。');
  });

  it("mode 'daily'：无 summary 时不注入【长期记忆】段", () => {
    const c = makeRichCampaign();
    c.summary = '';
    const msgs = buildApiMessages(c, [], '我四处看看', { mode: 'daily' });
    expect(msgs[0].content).not.toContain('【长期记忆】');
  });

  it("mode 'montage'：daily 全部 + 任务/备忘/长期记忆", () => {
    const msgs = buildApiMessages(makeRichCampaign(), [], '继续', { mode: 'montage' });
    const sys = msgs[0].content;
    expect(sys).toContain('【当前状态快照】');
    expect(sys).toContain('【常驻世界书】');
    expect(sys).toContain('【任务·备忘·长期记忆】');
    expect(sys).toContain('调查失踪案');
    expect(sys).toContain('☑进入教堂');
    expect(sys).toContain('☐找到地下室');
    expect(sys).toContain('已获得线索：血迹地图');
    expect(sys).toContain('他打算明晚销赃');
    expect(sys).toContain('长期记忆：玩家已抵达小镇');
    expect(sys).not.toContain('【玩家角色卡·战斗态】');
  });

  it("mode 'combat'：daily 全部 + 角色卡战斗态 + 在场 NPC，不含任务备忘", () => {
    const msgs = buildApiMessages(makeRichCampaign(), [], '我举枪', { mode: 'combat' });
    const sys = msgs[0].content;
    expect(sys).toContain('【当前状态快照】');
    expect(sys).toContain('【玩家角色卡·战斗态】');
    expect(sys).toContain('力量12');
    expect(sys).toContain('侦查55');
    expect(sys).toContain('SAN 50/50');
    expect(sys).toContain('【在场 NPC】');
    expect(sys).toContain('【老汤姆】');
    expect(sys).toContain('[ST 私密] 真实动机：销赃');
    expect(sys).not.toContain('【任务·备忘·长期记忆】');
    expect(sys).not.toContain('☑进入教堂'); // 任务详情不注入
    expect(sys).toContain('【长期记忆】'); // L2 章节摘要常驻注入
  });

  it("mode 'receipt'：专用短提醒 + 状态快照，历史 capped at 10 楼", () => {
    const history = Array.from({ length: 15 }, (_, i) => msg('user', i + 1, `第${i + 1}楼`));
    const msgs = buildApiMessages(makeRichCampaign(), history, '[前端判定回执]\n```ktp_result\n```', {
      mode: 'receipt',
    });
    const sys = msgs[0].content;
    expect(sys).toContain('严格按回执结果叙述后果');
    expect(sys).toContain('【当前状态快照】');
    expect(sys).not.toContain('【主持人准则】');
    expect(sys).not.toContain('【常驻世界书】');
    expect(sys).not.toContain('【长期记忆】'); // receipt 不注入 L2
    const text = msgs.map((m) => m.content).join('\n');
    expect(text).toContain('第15楼');
    expect(text).toContain('第6楼');
    expect(text).not.toContain('第5楼'); // 仅最近 10 楼
  });

  it('conversationStartFloor：历史先按对话起点切片', () => {
    const history = Array.from({ length: 8 }, (_, i) => msg('user', i + 1, `第${i + 1}楼`));
    const msgs = buildApiMessages(makeCampaign(), history, '现在', {
      conversationStartFloor: 6,
    });
    const text = msgs.map((m) => m.content).join('\n');
    expect(text).toContain('第8楼');
    expect(text).toContain('第6楼');
    expect(text).not.toContain('第5楼');
  });

  it('历史字符预算：超预算最旧先丢，最新 2 条保底', () => {
    // daily 预算 4500：6 条各 1000 字，最新 4 条（4000）装下，第 2 条起丢弃
    const history = Array.from({ length: 6 }, (_, i) =>
      msg(i % 2 === 0 ? 'user' : 'assistant', i + 1, `第${i + 1}楼` + '文'.repeat(990)),
    );
    const msgs = buildApiMessages(makeCampaign(), history, '现在', { mode: 'daily' });
    const text = msgs.map((m) => m.content).join('\n');
    expect(text).toContain('第6楼');
    expect(text).toContain('第3楼');
    expect(text).not.toContain('第2楼');
    expect(text).not.toContain('第1楼');

    // 保底：即使单条已超预算，最新 2 条 user/assistant 仍保留
    const huge = [
      msg('user', 1, '旧'.repeat(4000)),
      msg('user', 2, '甲'.repeat(1400)),
      msg('assistant', 3, '乙'.repeat(1400)),
    ];
    const msgs2 = buildApiMessages(makeCampaign(), huge, '现在', { mode: 'receipt' });
    const text2 = msgs2.map((m) => m.content).join('\n');
    expect(text2).toContain('甲');
    expect(text2).toContain('乙');
    expect(text2).not.toContain('旧旧'); // 最旧的被丢弃
  });

  it('单条历史超 1500 字做中段截断（保留头尾 + 截断标记）', () => {
    const long = '头' + '中'.repeat(2000) + '尾';
    const msgs = buildApiMessages(makeCampaign(), [msg('assistant', 1, long)], '现在');
    const content = msgs[1].content; // 历史 assistant（msgs[0] 为 system）
    expect(content).toContain('……（中段略）……');
    expect(content.length).toBeLessThan(long.length);
  });

  it('contextScale=saver 缩小历史预算生效', () => {
    const history = Array.from({ length: 6 }, (_, i) =>
      msg('user', i + 1, `第${i + 1}楼` + '文'.repeat(990)),
    );
    // standard（4500）能装 4 条；saver（2700）只装 2 条
    const std = buildApiMessages(makeCampaign(), history, '现在', { mode: 'daily' });
    const saver = buildApiMessages(makeCampaign(), history, '现在', {
      mode: 'daily',
      contextScale: 'saver',
    });
    const stdText = std.map((m) => m.content).join('\n');
    const saverText = saver.map((m) => m.content).join('\n');
    expect(stdText).toContain('第3楼');
    expect(saverText).not.toContain('第3楼');
    expect(saverText).toContain('第6楼'); // 最新保底
    expect(saverText).toContain('第5楼');
  });

  it('无 level 判定回执：不输出 level 行', () => {
    const msgs = buildApiMessages(makeCampaign(), [], '我侦查', {
      pendingResults: [{ label: '技能判定·侦查', expr: 'd20+1', roll: 15 }],
    });
    const last = msgs[msgs.length - 1];
    expect(last.content).toContain('```ktp_result');
    expect(last.content).toContain('roll: 15');
    expect(last.content).not.toContain('level:');
  });

  it('buildResultReceipt：pendingActions 追加 [前端行动记录] 段；空数组与旧版一致', () => {
    const results = [{ label: '射击', expr: 'd100', roll: 12, target: 60, level: 'extreme' as const }];
    const base = buildResultReceipt(results);
    expect(base).toContain('[前端判定回执]');
    expect(base).not.toContain('[前端行动记录]');
    // 空数组 → 与旧版输出一致
    expect(buildResultReceipt(results, [])).toBe(base);
    // 有 actions → 追加行动记录段
    const withActions = buildResultReceipt(results, ['施展「高等隐形」（必定成功，MP −8）']);
    expect(withActions).toContain('[前端判定回执]');
    expect(withActions).toContain('[前端行动记录]');
    expect(withActions).toContain('施展「高等隐形」（必定成功，MP −8）');
    // 仅 actions 无 results → 只有行动记录段
    const onlyActions = buildResultReceipt([], ['施展「火球术」（对方豁免：目标需通过 DC 14 豁免，MP −6）']);
    expect(onlyActions).not.toContain('[前端判定回执]');
    expect(onlyActions).toContain('[前端行动记录]');
  });

  it('末尾 user 附前端行动记录（pendingActions）', () => {
    const msgs = buildApiMessages(makeCampaign(), [], '我继续潜行', {
      pendingActions: ['施展「高等隐形」（必定成功，MP −8）'],
    });
    const last = msgs[msgs.length - 1];
    expect(last.role).toBe('user');
    expect(last.content).toContain('我继续潜行');
    expect(last.content).toContain('[前端行动记录]');
    expect(last.content).toContain('施展「高等隐形」（必定成功，MP −8）');
    expect(last.content).not.toContain('```ktp_result'); // 无 results 不出判定回执块
    // 空 pendingActions → 与不传一致
    const plain = buildApiMessages(makeCampaign(), [], '我继续潜行', { pendingActions: [] });
    expect(plain[plain.length - 1].content).toBe('我继续潜行');
  });
});
