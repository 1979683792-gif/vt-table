import { describe, it, expect } from 'vitest';
import { assemble, GM_GUIDELINES, LIGHT_OUTPUT_REMINDER } from '@/prompt/assemble';
import { BLOODMAGE_RULES_TEXT } from '@/data/bloodmageRules';
import { newCampaign } from '@/stores/campaignStore';
import type { ChatMessage } from '@/types';

function fixture() {
  const c = newCampaign('雾都疑云', 'coc7');
  c.tone = '克苏鲁式悬疑';
  c.summary = '调查员抵达阿卡姆，发现传教士失踪。';
  c.pc.name = '林';
  c.pc.attributes = { 力量: 50, 敏捷: 60 };
  c.pc.skills = { 侦查: 55 };
  c.pc.resources = [{ key: 'san', label: 'SAN', cur: 50, max: 99, style: 'bar' }];
  c.pc.inventory = [{ name: '手电筒' }];
  c.scene = { location: '废弃教堂-地下墓室', time: '1877-11-03 23:40', mood: 'dread', time_of_day: 'night' };
  c.variables.present_npcs = ['老汤姆'];
  c.npcs.push({
    id: 'n1',
    name: '老汤姆',
    publicInfo: { appearance: '佝偻的守墓人', personality: '闪烁其词' },
    secret: { motive: '掩盖销赃', secrets: ['认识凶手'], fears: ['被教会发现'], agenda: ['明晚去码头'] },
    affection: -10,
    attitudeStage: '警惕',
    relations: [],
    emotion: 'calm',
    alive: true,
  });
  c.quests.push({ id: 'q1', name: '失踪的传教士', type: 'main', status: 'active', desc: '找到传教士', milestones: [] });
  c.clues.push({ id: 'c1', name: '码头货运单', found: true, desc: '' });
  c.memos.push({ id: 'm1', target: '老汤姆', content: '他其实认识凶手', createdAt: 1 });
  c.worldbook.push(
    { id: 'w1', name: '阿卡姆镇', enabled: true, trigger: 'constant', keywords: [], probability: 100, priority: 80, depth: 4, content: '密大所在地。' },
    { id: 'w2', name: '教堂的历史', enabled: true, trigger: 'keyword', keywords: ['教堂'], probability: 100, priority: 50, depth: 4, content: '建于 1702 年。' },
    { id: 'w3', name: '无关条目', enabled: true, trigger: 'keyword', keywords: ['火星'], probability: 100, priority: 10, depth: 4, content: '不应命中。' },
    { id: 'w4', name: '关闭条目', enabled: false, trigger: 'constant', keywords: [], probability: 100, priority: 90, depth: 4, content: '不应出现。' },
  );
  return c;
}

function msg(floor: number, role: ChatMessage['role'], content: string): ChatMessage {
  return { id: `m${floor}`, floor, role, content, time: floor };
}

describe('prompt/assemble', () => {
  it('包含全部 11 层标题与玩家行动', () => {
    const r = assemble(fixture(), [msg(1, 'user', '我环顾四周'), msg(2, 'assistant', '墓室里很暗。')], '我仔细检查祭坛');
    for (const t of ['主持人准则', '战役基调', '世界书', '当前场景', '玩家角色卡', 'NPC 情报', '任务与线索', 'ST 备忘录', '长期记忆', '近期对话', '输出指令', '玩家本轮行动']) {
      expect(r.text).toContain(`【${t}】`);
    }
    expect(r.sections).toHaveLength(12);
  });

  it('世界书：常驻必含、关键词命中、未命中/关闭不含，返回命中名单', () => {
    const r = assemble(fixture(), [msg(1, 'user', '我走向教堂')], '继续');
    expect(r.text).toContain('阿卡姆镇'); // constant
    expect(r.text).toContain('教堂的历史'); // 关键词命中（近4楼含"教堂"）
    expect(r.text).not.toContain('不应命中');
    expect(r.text).not.toContain('不应出现');
    expect(r.worldbookHits).toContain('教堂的历史');
    expect(r.worldbookHits).not.toContain('阿卡姆镇'); // 常驻不计入"命中回忆"
  });

  it('在场 NPC 全量含 secret，未在场 NPC 不出现', () => {
    const r = assemble(fixture(), [], '继续');
    expect(r.text).toContain('老汤姆');
    expect(r.text).toContain('掩盖销赃'); // secret.motive
  });

  it('判定回执注入近期对话层', () => {
    const r = assemble(fixture(), [], '继续', {
      pendingResults: [{ label: '侦查墓室暗门', expr: 'd100', roll: 23, target: 55, level: 'hard' }],
    });
    expect(r.text).toContain('ktp_result');
    expect(r.text).toContain('roll: 23');
    expect(r.text).toContain('level: hard');
  });

  it('前端行动记录（pendingActions）注入回执层；空数组输出与旧版一致', () => {
    const base = assemble(fixture(), [], '继续');
    const withEmpty = assemble(fixture(), [], '继续', { pendingActions: [] });
    expect(withEmpty.text).toBe(base.text); // 空 pendingActions → 无变化
    expect(base.text).not.toContain('[前端行动记录]');

    const r = assemble(fixture(), [], '继续', {
      pendingActions: ['施展「高等隐形」（必定成功，MP −8）'],
    });
    expect(r.text).toContain('[前端行动记录]');
    expect(r.text).toContain('施展「高等隐形」（必定成功，MP −8）');

    // light 模式同样注入行动记录
    const light = assemble(fixture(), [], '继续', {
      mode: 'light',
      pendingActions: ['施展「火球术」（对方豁免：目标需通过 DC 14 豁免，MP −6）'],
    });
    expect(light.text).toContain('【判定回执】');
    expect(light.text).toContain('[前端行动记录]');
    expect(light.text).toContain('施展「火球术」');
    // 与判定结果同时存在时两段都出
    const both = assemble(fixture(), [], '继续', {
      pendingResults: [{ label: '侦查', expr: 'd100', roll: 23, level: 'hard' }],
      pendingActions: ['施展「高等隐形」（必定成功，MP −8）'],
    });
    expect(both.text).toContain('ktp_result');
    expect(both.text).toContain('[前端行动记录]');
  });

  it('超预算时从低优先级层截断，总量受控', () => {
    const c = fixture();
    const longHistory: ChatMessage[] = [];
    for (let i = 1; i <= 50; i++) longHistory.push(msg(i, 'user', '长文本'.repeat(200)));
    const r = assemble(c, longHistory, '继续', { charBudget: 4000 });
    expect(r.text.length).toBeLessThanOrEqual(4600); // 允许层标题开销
    expect(r.text).toContain('【主持人准则】'); // 高优先级层保留
  });

  it('GM_GUIDELINES 含六条准则与四种块说明', () => {
    expect(GM_GUIDELINES).toContain('绝对中立');
    expect(GM_GUIDELINES).toContain('ktp_scene');
    expect(GM_GUIDELINES).toContain('ktp_state');
    expect(GM_GUIDELINES).toContain('ktp_roll');
    expect(GM_GUIDELINES).toContain('ktp_memo');
    expect(GM_GUIDELINES).toContain('严禁在正文虚构骰点');
    expect(GM_GUIDELINES).toContain('判定请求必须写明技能（label）与难度（target）');
    expect(GM_GUIDELINES).toContain('rule 填当前战役的规则系统 key');
    expect(GM_GUIDELINES).toContain('不要照抄本示例的值');
    expect(GM_GUIDELINES).toContain('斜杠 JSON 路径一律无效');
  });

  it('LIGHT_OUTPUT_REMINDER 含 ops 列表四字段与 ktp_roll label/target 纪律（防格式复发）', () => {
    expect(LIGHT_OUTPUT_REMINDER).toContain('op/path/value/reason');
    expect(LIGHT_OUTPUT_REMINDER).toContain('ktp_roll');
    expect(LIGHT_OUTPUT_REMINDER).toContain('label（含技能名）与 target（难度）');
    expect(LIGHT_OUTPUT_REMINDER).toContain('严禁在正文以散文要求玩家掷骰');
    // 点分路径备忘（防斜杠 JSON-Pointer 复发）
    expect(LIGHT_OUTPUT_REMINDER).toContain('状态路径必须是点分格式');
    expect(LIGHT_OUTPUT_REMINDER).toContain('pc.inventory');
    expect(LIGHT_OUTPUT_REMINDER).toContain('禁止 /inventory/items 这类斜杠路径');
  });

  it('血族法师战役：房规全文注入主持人准则之后（战役基调层内），已知法术列入角色卡层', () => {
    const c = newCampaign('血色长夜', 'bloodmage');
    c.tone = '黑暗哥特';
    c.pc.spells = ['微光术', '火球术', '血雾遁'];
    const r = assemble(c, [], '我检视自己的法术书', { charBudget: 4000 });
    // 房规全文在【战役基调】层内、且紧随【主持人准则】之后，不被预算截断
    expect(r.text).toContain(BLOODMAGE_RULES_TEXT);
    const guideIdx = r.text.indexOf('【主持人准则】');
    const rulesIdx = r.text.indexOf('【血族法师·私人房规】');
    expect(rulesIdx).toBeGreaterThan(guideIdx);
    const toneIdx = r.text.indexOf('【战役基调】');
    const wbIdx = r.text.indexOf('【世界书】');
    expect(rulesIdx).toBeGreaterThan(toneIdx);
    expect(wbIdx === -1 || rulesIdx < wbIdx).toBe(true);
    // 角色卡层列出已知法术名
    expect(r.text).toContain('已知法术：微光术、火球术、血雾遁');
  });

  it('非血族法师战役不注入房规文本', () => {
    const r = assemble(fixture(), [], '继续');
    expect(r.text).not.toContain('血族法师·私人房规');
  });

  describe('light 轻量模式', () => {
    it('只含简版指令/状态快照/近期对话/玩家行动，显著短于 full', () => {
      const c = fixture();
      const history = [msg(1, 'user', '我环顾四周'), msg(2, 'assistant', '墓室里很暗。')];
      const light = assemble(c, history, '我仔细检查祭坛', { mode: 'light' });

      // 跳过的全量层
      expect(light.text).not.toContain('【主持人准则】');
      expect(light.text).not.toContain('绝对中立');
      expect(light.text).not.toContain('阿卡姆镇'); // 世界书
      expect(light.text).not.toContain('掩盖销赃'); // NPC secret
      expect(light.text).not.toContain('【ST 备忘录】');
      expect(light.text).not.toContain('【长期记忆】');
      expect(light.text).not.toContain('【玩家角色卡】');

      // 简版输出指令：四种块名 + 纪律提醒，无完整 YAML 样例
      expect(light.text).toContain('【输出指令·简版】');
      expect(light.text).toContain('ktp_roll');
      expect(light.text).toContain('严禁在正文虚构骰点');
      expect(light.text).not.toContain('```ktp_scene');

      // 当前状态快照
      expect(light.text).toContain('【当前状态快照】');
      expect(light.text).toContain('废弃教堂-地下墓室');
      expect(light.text).toContain('SAN:50/99');
      expect(light.text).toContain('在场 NPC：老汤姆');
      expect(light.text).toContain('失踪的传教士（active）');

      // 近期对话 + 玩家行动
      expect(light.text).toContain('【近期对话】');
      expect(light.text).toContain('墓室里很暗');
      expect(light.text).toContain('【玩家本轮行动】');
      expect(light.text).toContain('我仔细检查祭坛');

      // 显著短于 full
      const full = assemble(c, history, '我仔细检查祭坛');
      expect(light.text.length).toBeLessThan(full.text.length / 2);
    });

    it('light 模式注入判定回执层', () => {
      const r = assemble(fixture(), [], '继续', {
        mode: 'light',
        pendingResults: [{ label: '侦查墓室暗门', expr: 'd100', roll: 23, target: 55, level: 'hard' }],
      });
      expect(r.text).toContain('【判定回执】');
      expect(r.text).toContain('ktp_result');
      expect(r.text).toContain('roll: 23');
    });

    it('默认（不传 mode）为 full，行为不变', () => {
      const r = assemble(fixture(), [], '继续');
      expect(r.text).toContain('【主持人准则】');
      expect(r.text).not.toContain('【输出指令·简版】');
    });
  });
});
