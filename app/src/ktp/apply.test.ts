import { describe, it, expect } from 'vitest';
import { applyStateOps, affectionToStage, normalizeOpPath } from '@/ktp/apply';
import { newCampaign } from '@/stores/campaignStore';
import type { KtpStateOp } from '@/ktp/schema';

function base() {
  const c = newCampaign('测试战役', 'coc7');
  c.pc.resources = [
    { key: 'hp', label: 'HP', cur: 10, max: 10, style: 'bar' },
    { key: 'san', label: 'SAN', cur: 50, max: 99, style: 'bar' },
  ];
  return c;
}

describe('ktp/apply', () => {
  it('pc.san add：数值增减 + clamp + 中文 diff', () => {
    const ops: KtpStateOp[] = [{ op: 'add', path: 'pc.san', value: -3, reason: '目睹不可名状之物' }];
    const { campaign, diffs } = applyStateOps(base(), ops);
    expect(campaign.pc.resources.find((r) => r.key === 'san')?.cur).toBe(47);
    expect(diffs[0].ok).toBe(true);
    expect(diffs[0].text).toContain('SAN −3');
    expect(diffs[0].text).toContain('目睹不可名状之物');
  });

  it('resource 下限 clamp 到 0；不存在的资源自动创建', () => {
    const { campaign } = applyStateOps(base(), [
      { op: 'add', path: 'pc.hp', value: -99, reason: '重创' },
      { op: 'set', path: 'pc.mp', value: 8, reason: '初始化' },
    ]);
    expect(campaign.pc.resources.find((r) => r.key === 'hp')?.cur).toBe(0);
    const mp = campaign.pc.resources.find((r) => r.key === 'mp');
    expect(mp?.cur).toBe(8);
  });

  it('inventory add 同名叠 qty，remove 按 name 移除', () => {
    const { campaign } = applyStateOps(base(), [
      { op: 'add', path: 'pc.inventory', value: { name: '锈蚀的钥匙', note: '从司祭身上取得' }, reason: '搜身' },
      { op: 'add', path: 'pc.inventory', value: { name: '锈蚀的钥匙' }, reason: '又一把' },
      { op: 'add', path: 'pc.inventory', value: { name: '火把' }, reason: '拾取' },
      { op: 'remove', path: 'pc.inventory', value: '火把', reason: '用掉' },
    ]);
    const key = campaign.pc.inventory.find((i) => i.name === '锈蚀的钥匙');
    expect(key?.qty).toBe(2);
    expect(key?.note).toBe('从司祭身上取得');
    expect(campaign.pc.inventory.find((i) => i.name === '火把')).toBeUndefined();
  });

  it('npc 不存在时创建骨架；affection 自动映射态度阶段并 clamp', () => {
    const { campaign, diffs } = applyStateOps(base(), [
      { op: 'set', path: 'npc.老汤姆.affection', value: -200, reason: '揭穿谎言' },
      { op: 'set', path: 'npc.老汤姆.emotion', value: 'fear', reason: '恐惧' },
      { op: 'set', path: 'npc.老汤姆.alive', value: false, reason: '灭口' },
    ]);
    const npc = campaign.npcs.find((n) => n.name === '老汤姆');
    expect(npc).toBeDefined();
    expect(npc?.affection).toBe(-100);
    expect(npc?.attitudeStage).toBe('敌对');
    expect(npc?.emotion).toBe('fear');
    expect(npc?.alive).toBe(false);
    expect(diffs.every((d) => d.ok)).toBe(true);
  });

  it('quest.status / clue.found / world.* 与 present_npcs', () => {
    const { campaign } = applyStateOps(base(), [
      { op: 'set', path: 'quest.失踪的传教士.status', value: 'completed', reason: '确认遗体' },
      { op: 'set', path: 'clue.码头货运单.found', value: true, reason: '搜身获得' },
      { op: 'set', path: 'world.faction_heat', value: 3, reason: '惊动了教会' },
      { op: 'add', path: 'world.present_npcs', value: '老汤姆', reason: '登场' },
      { op: 'add', path: 'world.present_npcs', value: '老汤姆', reason: '重复不叠加' },
      { op: 'remove', path: 'world.present_npcs', value: '老汤姆', reason: '离场' },
    ]);
    expect(campaign.quests[0].status).toBe('completed');
    expect(campaign.clues[0].found).toBe(true);
    expect(campaign.variables.faction_heat).toBe(3);
    expect(campaign.variables.present_npcs).toEqual([]);
  });

  it('失败的 op 跳过并记录，不影响其他 op', () => {
    const { campaign, diffs } = applyStateOps(base(), [
      { op: 'set', path: 'bad.ns.x', value: 1, reason: '非法路径' },
      { op: 'add', path: 'pc.san', value: -1, reason: '正常' },
    ]);
    expect(diffs[0].ok).toBe(false);
    expect(diffs[1].ok).toBe(true);
    expect(campaign.pc.resources.find((r) => r.key === 'san')?.cur).toBe(49);
  });

  it('normalizeOpPath：JSON-Pointer 斜杠路径转点分', () => {
    expect(normalizeOpPath('/inventory/items/-')).toBe('pc.inventory.items.-');
    expect(normalizeOpPath('/inventory/items/3/loaded')).toBe('pc.inventory.items.3.loaded');
    expect(normalizeOpPath('/pc/hp')).toBe('pc.hp');
    expect(normalizeOpPath('/world/present_npcs')).toBe('world.present_npcs');
    expect(normalizeOpPath('pc.san')).toBe('pc.san'); // 点分路径原样
  });

  it('normalizeOpPath：首段根别名（中英文）映射到 pc.* 命名空间', () => {
    expect(normalizeOpPath('inventory.items.-')).toBe('pc.inventory.items.-');
    expect(normalizeOpPath('物品栏')).toBe('pc.inventory');
    expect(normalizeOpPath('背包.3')).toBe('pc.inventory.3');
    expect(normalizeOpPath('hp')).toBe('pc.hp');
    expect(normalizeOpPath('生命值')).toBe('pc.hp');
    expect(normalizeOpPath('MP')).toBe('pc.mp');
    expect(normalizeOpPath('血能值')).toBe('pc.be');
    expect(normalizeOpPath('理智')).toBe('pc.san');
    expect(normalizeOpPath('player.hp')).toBe('pc.hp');
    expect(normalizeOpPath('character.inventory')).toBe('pc.inventory');
    // 非别名首段不动
    expect(normalizeOpPath('npc.老汤姆.affection')).toBe('npc.老汤姆.affection');
  });

  it('斜杠物品路径归一 + 截断：/inventory/items/- 实际入库并带纠正标记', () => {
    const { campaign, diffs } = applyStateOps(base(), [
      { op: 'add', path: '/inventory/items/-', value: { name: '银质短刀' }, reason: '缴获' },
      { op: 'add', path: '/inventory/items/3/loaded', value: '火把', reason: '拾取' },
    ]);
    expect(diffs.every((d) => d.ok)).toBe(true);
    expect(diffs[0].text).toContain('（已自动纠正路径）');
    expect(diffs[0].text).toContain('获得物品「银质短刀」');
    expect(campaign.pc.inventory.some((i) => i.name === '银质短刀')).toBe(true);
    expect(campaign.pc.inventory.some((i) => i.name === '火把')).toBe(true);
  });

  it('pc.inventory.3.loaded 多余段截断为 pc.inventory；remove 同样截断', () => {
    const { campaign, diffs } = applyStateOps(base(), [
      { op: 'add', path: 'pc.inventory', value: '火把', reason: '先放入' },
      { op: 'remove', path: 'pc.inventory.3.loaded', value: '火把', reason: '用掉' },
    ]);
    expect(diffs[1].ok).toBe(true);
    expect(diffs[1].text).toContain('（已自动纠正路径）');
    expect(campaign.pc.inventory.find((i) => i.name === '火把')).toBeUndefined();
  });

  it('物品 value 为字符串 → 包装入库；对象缺 name 报「物品对象缺 name 字段」', () => {
    const { campaign, diffs } = applyStateOps(base(), [
      { op: 'add', path: 'pc.inventory', value: '绳索', reason: '字符串物品' },
      { op: 'add', path: 'pc.inventory', value: { note: '无名物品' }, reason: '缺 name' },
    ]);
    expect(diffs[0].ok).toBe(true);
    expect(campaign.pc.inventory.some((i) => i.name === '绳索')).toBe(true);
    expect(diffs[1].ok).toBe(false);
    expect(diffs[1].text).toContain('物品对象缺 name 字段');
  });

  it('根别名路径：/hp 与 生命值 都落到 pc.hp（带纠正标记）', () => {
    const { campaign, diffs } = applyStateOps(base(), [
      { op: 'add', path: '/hp', value: -2, reason: '擦伤' },
      { op: 'add', path: '生命值', value: -1, reason: '又伤' },
    ]);
    expect(campaign.pc.resources.find((r) => r.key === 'hp')?.cur).toBe(7);
    expect(diffs.every((d) => d.ok && d.text.includes('（已自动纠正路径）'))).toBe(true);
  });

  it('affectionToStage 区间映射', () => {
    expect(affectionToStage(-50)).toBe('敌对');
    expect(affectionToStage(-10)).toBe('警惕');
    expect(affectionToStage(0)).toBe('中立');
    expect(affectionToStage(10)).toBe('友善');
    expect(affectionToStage(50)).toBe('信赖');
  });
});
