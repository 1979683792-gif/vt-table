import { describe, expect, it } from 'vitest';
import {
  DND_CLASSES,
  DND_CLASS_FEATURES,
  abilityMod,
  featuresFor,
  hpForLevel,
} from './dndClasses';
import { deriveResources } from '@/components/scene/wizard/utils';

describe('hpForLevel：DND5e 等级-HP 成长', () => {
  it('法师 d6、体质14（+2）：Lv1=8，Lv3=8+2×(4+2)=20', () => {
    expect(hpForLevel(6, 2, 1)).toBe(8);
    expect(hpForLevel(6, 2, 3)).toBe(20);
  });

  it('野蛮人 d12、体质16（+3）：Lv1=15，Lv5=15+4×(7+3)=55', () => {
    expect(hpForLevel(12, 3, 1)).toBe(15);
    expect(hpForLevel(12, 3, 5)).toBe(55);
  });

  it('体质修正为负时保底为 1', () => {
    expect(hpForLevel(6, -5, 1)).toBe(1);
    expect(hpForLevel(6, -5, 3)).toBe(1);
  });

  it('等级非法值按 1 级处理', () => {
    expect(hpForLevel(10, 0, 0)).toBe(10);
  });
});

describe('deriveResources：dnd5e 分支接入等级', () => {
  const attrs = { 力量: 10, 敏捷: 14, 体质: 14, 智力: 12, 感知: 10, 魅力: 8 };

  it('默认 1 级保持原行为（生命骰满值+体质修正）', () => {
    const rs = deriveResources('dnd5e', attrs, { hitDie: 6 });
    expect(rs.find((r) => r.key === 'hp')).toMatchObject({ cur: 8, max: 8 });
  });

  it('传入 level 后按成长公式重算 HP', () => {
    const rs = deriveResources('dnd5e', attrs, { hitDie: 6, level: 3 });
    expect(rs.find((r) => r.key === 'hp')).toMatchObject({ cur: 20, max: 20 });
  });

  it('coc7 分支不受 level 影响', () => {
    const coc = deriveResources('coc7', { 体质: 60, 体型: 60, 意志: 50 }, { level: 5 });
    expect(coc.find((r) => r.key === 'hp')).toMatchObject({ cur: 12, max: 12 });
  });
});

describe('DND_CLASS_FEATURES 与 featuresFor', () => {
  it('12 个职业各有 1~5 级特质（每级一条）', () => {
    expect(DND_CLASSES).toHaveLength(12);
    for (const c of DND_CLASSES) {
      const feats = DND_CLASS_FEATURES[c.name];
      expect(feats, c.name).toBeDefined();
      expect(feats.map((f) => f.level)).toEqual([1, 2, 3, 4, 5]);
      for (const f of feats) {
        expect(f.name.length).toBeGreaterThan(0);
        expect(f.desc.length).toBeGreaterThan(0);
      }
    }
  });

  it('featuresFor 返回 ≤ 当前等级的全部特质', () => {
    expect(featuresFor('战士', 1)).toHaveLength(1);
    expect(featuresFor('战士', 3).map((f) => f.name)).toEqual([
      '战斗风格与回气',
      '动作如潮',
      '武术范型',
    ]);
    expect(featuresFor('战士', 20)).toHaveLength(5);
  });

  it('无职业或未知职业返回空数组', () => {
    expect(featuresFor(undefined, 5)).toEqual([]);
    expect(featuresFor('不存在', 5)).toEqual([]);
  });

  it('abilityMod 符合 5e 规则', () => {
    expect(abilityMod(14)).toBe(2);
    expect(abilityMod(8)).toBe(-1);
  });
});
