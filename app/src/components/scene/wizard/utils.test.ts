import { describe, it, expect } from 'vitest';
import { attrExpr, buyRule, deriveResources, presetCard } from '@/components/scene/wizard/utils';

describe('wizard/utils 血族法师（bloodmage）', () => {
  const attrs = { 力量: 12, 敏捷: 14, 体质: 14, 智力: 16, 感知: 10, 魅力: 10 }; // con+2 int+3 dex+2

  it('资源公式：HP=max(1,8+conMod+(lv-1)×(5+conMod))、血能=10+conMod+lv、法力=10+intMod×2+lv×2、AC=10+dexMod', () => {
    const r1 = deriveResources('bloodmage', attrs, { level: 1 });
    expect(r1.find((r) => r.key === 'hp')).toMatchObject({ cur: 10, max: 10 }); // 8+2
    expect(r1.find((r) => r.key === 'be')).toMatchObject({ cur: 13, max: 13 }); // 10+2+1
    expect(r1.find((r) => r.key === 'mp')).toMatchObject({ cur: 18, max: 18 }); // 10+3×2+1×2
    expect(r1.find((r) => r.key === 'ac')).toMatchObject({ cur: 12, max: 12 }); // 10+2

    const r5 = deriveResources('bloodmage', attrs, { level: 5 });
    expect(r5.find((r) => r.key === 'hp')?.max).toBe(8 + 2 + 4 * (5 + 2)); // 38
    expect(r5.find((r) => r.key === 'be')?.max).toBe(10 + 2 + 5); // 17
    expect(r5.find((r) => r.key === 'mp')?.max).toBe(10 + 3 * 2 + 5 * 2); // 26
  });

  it('HP 下限为 1（极端低体质）', () => {
    const weak = { 力量: 3, 敏捷: 3, 体质: 3, 智力: 3, 感知: 3, 魅力: 3 }; // conMod=-4
    const r = deriveResources('bloodmage', weak, { level: 3 });
    // 8-4+(3-1)×(5-4)=6 → 仍 ≥1；再验证公式本身
    expect(r.find((x) => x.key === 'hp')?.max).toBe(Math.max(1, 8 - 4 + 2 * (5 - 4)));
    expect(r.find((x) => x.key === 'be')?.max).toBe(10 - 4 + 3); // 9
    expect(r.find((x) => x.key === 'mp')?.max).toBe(10 - 4 * 2 + 3 * 2); // 8
  });

  it('掷骰表达式与购点同 DND5e（4d6kh3 / 72 点池）', () => {
    expect(attrExpr('bloodmage', '力量')).toBe('4d6kh3');
    expect(buyRule('bloodmage')).toEqual({ pool: 72, min: 3, max: 18 });
  });

  it('presetCard 切换血族法师预设：六维属性 + 十技能 + 四资源', () => {
    const card = presetCard('bloodmage');
    expect(Object.keys(card.attributes)).toHaveLength(6);
    expect(Object.keys(card.skills)).toEqual(
      expect.arrayContaining(['奥秘', '察觉', '隐匿', '游说', '欺瞒', '威吓', '求生', '历史', '调查', '运动']),
    );
    expect(card.resources.map((r) => r.key)).toEqual(['hp', 'be', 'mp', 'ac']);
    expect(card.level).toBe(1);
    expect(card.spells).toEqual([]);
  });
});
