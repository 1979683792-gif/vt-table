import { describe, it, expect } from 'vitest';
import { roll, judge, LEVEL_LABEL, effectiveAdjudicationRule } from '@/engine/dice';

describe('engine/dice', () => {
  it('d100 / 3d6 基本掷骰', () => {
    const r1 = roll('d100');
    expect(r1.rolls).toHaveLength(1);
    expect(r1.total).toBeGreaterThanOrEqual(1);
    expect(r1.total).toBeLessThanOrEqual(100);
    const r2 = roll('3d6');
    expect(r2.rolls).toHaveLength(3);
    expect(r2.total).toBe(r2.rolls[0] + r2.rolls[1] + r2.rolls[2]);
    expect(r2.total).toBeGreaterThanOrEqual(3);
    expect(r2.total).toBeLessThanOrEqual(18);
  });

  it('4d6kh3 保留最高 3 颗', () => {
    const r = roll('4d6kh3');
    expect(r.rolls).toHaveLength(4);
    expect(r.kept).toHaveLength(3);
    expect(r.total).toBe(r.kept[0] + r.kept[1] + r.kept[2]);
    const sortedAll = [...r.rolls].sort((a, b) => b - a);
    expect([...r.kept].sort((a, b) => b - a)).toEqual(sortedAll.slice(0, 3));
  });

  it('d20+5 / 2d6*10 / 括号四则', () => {
    const r1 = roll('d20+5');
    expect(r1.total).toBe(r1.rolls[0] + 5);
    expect(r1.natural).toBe(r1.rolls[0]);
    const r2 = roll('2d6*10');
    expect(r2.total).toBe((r2.rolls[0] + r2.rolls[1]) * 10);
    expect(roll('(2+3)*4').total).toBe(20);
    expect(roll('10-3*2').total).toBe(4);
  });

  it('adv/dis 优势劣势（2d20 取高/低）', () => {
    const adv = roll('adv');
    expect(adv.rolls).toHaveLength(2);
    expect(adv.total).toBe(Math.max(adv.rolls[0], adv.rolls[1]));
    const dis = roll('dis');
    expect(dis.total).toBe(Math.min(dis.rolls[0], dis.rolls[1]));
  });

  it('非法表达式抛错', () => {
    expect(() => roll('')).toThrow();
    expect(() => roll('d')).toThrow();
    expect(() => roll('1d6xyz')).toThrow();
  });

  it('COC7 判定表', () => {
    // 技能 55：≤5 大成功，≤11 极难，≤27 困难，≤55 成功，>55 失败，96+ 大失败（技能<50 不适用→技能 55≥50 → 100 才大失败）
    expect(judge('coc7', 3, 55)).toBe('critical');
    expect(judge('coc7', 10, 55)).toBe('extreme');
    expect(judge('coc7', 23, 55)).toBe('hard');
    expect(judge('coc7', 55, 55)).toBe('success');
    expect(judge('coc7', 60, 55)).toBe('fail');
    expect(judge('coc7', 100, 55)).toBe('fumble');
    expect(judge('coc7', 97, 55)).toBe('fail'); // 技能≥50 时 96~99 只是失败
    // 技能 <50 时 96+ 大失败
    expect(judge('coc7', 96, 40)).toBe('fumble');
    expect(judge('coc7', 95, 40)).toBe('fail');
  });

  it('DND5e 判定表', () => {
    expect(judge('dnd5e', 15, 15, 12)).toBe('success');
    expect(judge('dnd5e', 14, 15, 12)).toBe('fail');
    expect(judge('dnd5e', 25, 20, 20)).toBe('critical'); // 自然 20
    expect(judge('dnd5e', 6, 5, 1)).toBe('fumble'); // 自然 1
  });

  it('血族法师（bloodmage）走 d20 vs DC 判定表', () => {
    expect(judge('bloodmage', 12, 12, 8)).toBe('success'); // 施法 DC(8+2环×2)=12 达标
    expect(judge('bloodmage', 11, 12, 8)).toBe('fail');
    expect(judge('bloodmage', 24, 22, 20)).toBe('critical'); // 自然 20
    expect(judge('bloodmage', 9, 8, 1)).toBe('fumble'); // 自然 1（房规：全额耗法+反噬）
  });

  it('effectiveAdjudicationRule：战役规则权威，块内 rule 仅兜底', () => {
    // 战役规则存在且 ≠ custom → 战役规则优先（修复 AI 照抄 coc7 示例的错配）
    expect(effectiveAdjudicationRule('bloodmage', 'coc7')).toBe('bloodmage');
    expect(effectiveAdjudicationRule('coc7', 'dnd5e')).toBe('coc7');
    expect(effectiveAdjudicationRule('dnd5e')).toBe('dnd5e');
    // 战役 custom / 缺省 → 块内 rule 兜底
    expect(effectiveAdjudicationRule('custom', 'coc7')).toBe('coc7');
    expect(effectiveAdjudicationRule(undefined, 'dnd5e')).toBe('dnd5e');
    // 两者皆无 → custom
    expect(effectiveAdjudicationRule('custom')).toBe('custom');
    expect(effectiveAdjudicationRule('custom', undefined)).toBe('custom');
    expect(effectiveAdjudicationRule(undefined)).toBe('custom');
  });

  it('等级中文标签', () => {
    expect(LEVEL_LABEL.critical).toBe('大成功');
    expect(LEVEL_LABEL.fumble).toBe('大失败');
    expect(LEVEL_LABEL.extreme).toBe('极难成功');
  });
});
