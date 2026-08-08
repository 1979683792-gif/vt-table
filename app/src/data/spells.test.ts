import { describe, it, expect } from 'vitest';
import {
  SPELL_KIND_LABEL,
  SPELL_LIBRARY,
  castPlan,
  costForCircle,
  initialStudyQuota,
  maxCircleForLevel,
  pruneSpellsForLevel,
  spellByName,
  spellDcForCircle,
  spellsForCircle,
} from '@/data/spells';

describe('data/spells 法术库', () => {
  it('maxCircleForLevel 边界：Lv1→1, Lv3→2, Lv5→3, Lv7→4, Lv9→5, Lv11→6', () => {
    expect(maxCircleForLevel(1)).toBe(1);
    expect(maxCircleForLevel(2)).toBe(1);
    expect(maxCircleForLevel(3)).toBe(2);
    expect(maxCircleForLevel(4)).toBe(2);
    expect(maxCircleForLevel(5)).toBe(3);
    expect(maxCircleForLevel(6)).toBe(3);
    expect(maxCircleForLevel(7)).toBe(4);
    expect(maxCircleForLevel(8)).toBe(4);
    expect(maxCircleForLevel(9)).toBe(5);
    expect(maxCircleForLevel(10)).toBe(5);
    expect(maxCircleForLevel(11)).toBe(6);
    expect(maxCircleForLevel(20)).toBe(6);
    // 异常输入钳制
    expect(maxCircleForLevel(0)).toBe(1);
    expect(maxCircleForLevel(99)).toBe(6);
  });

  it('SPELL_LIBRARY 完整性：消耗=环阶约定、tag/kind 合法、名称唯一、环阶合法', () => {
    expect(SPELL_LIBRARY.length).toBe(58);
    const names = new Set<string>();
    for (const s of SPELL_LIBRARY) {
      expect(s.cost, s.name).toBe(costForCircle(s.circle));
      expect(['通用', '女巫', '血族'], s.name).toContain(s.tag);
      expect(Object.keys(SPELL_KIND_LABEL), s.name).toContain(s.kind);
      expect(s.circle).toBeGreaterThanOrEqual(0);
      expect(s.circle).toBeLessThanOrEqual(6);
      expect(s.desc.length, s.name).toBeGreaterThan(0);
      expect(names.has(s.name), `重名：${s.name}`).toBe(false);
      names.add(s.name);
    }
    // 0 环全部零消耗，6 环 12 点
    for (const s of SPELL_LIBRARY.filter((x) => x.circle === 0)) expect(s.cost).toBe(0);
    for (const s of SPELL_LIBRARY.filter((x) => x.circle === 6)) expect(s.cost).toBe(12);
  });

  it('spellsForCircle 只含该环阶且非空', () => {
    for (let c = 0; c <= 6; c++) {
      const list = spellsForCircle(c);
      expect(list.length).toBeGreaterThan(0);
      expect(list.every((s) => s.circle === c)).toBe(true);
    }
    // 初始研习池：0 环 ≥ 3 个可选、1 环 ≥ 2 个可选
    expect(spellsForCircle(0).length).toBeGreaterThanOrEqual(3);
    expect(spellsForCircle(1).length).toBeGreaterThanOrEqual(2);
  });

  it('spellByName 命中与未命中', () => {
    expect(spellByName('火球术')?.circle).toBe(3);
    expect(spellByName('血雾遁')?.tag).toBe('血族');
    expect(spellByName('不存在的法术')).toBeUndefined();
  });

  it('法术四分类覆盖：增益必中 auto、豁免 save、射线 attack、解除魔法 check', () => {
    expect(spellByName('高等隐形')?.kind).toBe('auto');
    expect(spellByName('魔法飞弹')?.kind).toBe('auto'); // desc 必中
    expect(spellByName('迷踪步')?.kind).toBe('auto');
    expect(spellByName('火球术')?.kind).toBe('save');
    expect(spellByName('魅惑人类')?.kind).toBe('save');
    expect(spellByName('人类定身')?.kind).toBe('save');
    expect(spellByName('灼热射线')?.kind).toBe('attack');
    expect(spellByName('吸血鬼之触')?.kind).toBe('attack');
    expect(spellByName('解除魔法')?.kind).toBe('check');
    // 四类都有覆盖
    for (const k of ['auto', 'attack', 'check', 'save'] as const) {
      expect(SPELL_LIBRARY.some((s) => s.kind === k), k).toBe(true);
    }
  });

  it('spellDcForCircle：DC = 8 + 环阶 × 2', () => {
    expect(spellDcForCircle(0)).toBe(8);
    expect(spellDcForCircle(1)).toBe(10);
    expect(spellDcForCircle(3)).toBe(14);
    expect(spellDcForCircle(6)).toBe(20);
  });

  it('castPlan：auto/save 无掷骰有 actionText；attack/check 有掷骰表达式', () => {
    // auto：必定成功
    const auto = castPlan(spellByName('高等隐形')!, 3);
    expect(auto.roll).toBeNull();
    expect(auto.kind).toBe('auto');
    if (auto.roll === null) {
      expect(auto.actionText).toBe('施展「高等隐形」（必定成功，MP −8）');
    }
    // save：对方豁免，actionText 含 DC
    const save = castPlan(spellByName('火球术')!, 0);
    expect(save.roll).toBeNull();
    if (save.roll === null) {
      expect(save.actionText).toBe('施展「火球术」（对方豁免：目标需通过 DC 14 豁免，MP −6）');
    }
    // attack：d20+智力修正表达式，标签注明主持人按 AC 裁决
    const atk = castPlan(spellByName('灼热射线')!, 2);
    expect(atk.roll).toEqual({
      expr: 'd20+2',
      label: '施展·灼热射线（攻击掷骰，由主持人按目标 AC 裁决）',
    });
    // check：行动判定
    const chk = castPlan(spellByName('解除魔法')!, -1);
    expect(chk.roll).toEqual({
      expr: 'd20-1',
      label: '施展·解除魔法（行动判定，由主持人给定难度裁决）',
    });
    // intMod = 0 → 裸 d20
    const atk0 = castPlan(spellByName('吸血鬼之触')!, 0);
    expect(atk0.roll?.expr).toBe('d20');
  });

  it('initialStudyQuota：戏法 3 个 + 环阶法术 2+level 个', () => {
    expect(initialStudyQuota(1)).toEqual({ cantrips: 3, leveled: 3 });
    expect(initialStudyQuota(3)).toEqual({ cantrips: 3, leveled: 5 });
    expect(initialStudyQuota(10)).toEqual({ cantrips: 3, leveled: 12 });
    expect(initialStudyQuota(0)).toEqual({ cantrips: 3, leveled: 3 }); // 钳制到 Lv1
  });

  it('pruneSpellsForLevel：等级下调剔除超环阶法术，戏法与未知名保留', () => {
    const picked = ['微光术', '魔法飞弹', '迷踪步', '火球术', '自定义法术'];
    // Lv5（最高 3 环）→ 全保留
    expect(pruneSpellsForLevel(picked, 5)).toEqual({ kept: picked, removed: [] });
    // Lv3（最高 2 环）→ 剔除 3 环火球术
    expect(pruneSpellsForLevel(picked, 3)).toEqual({
      kept: ['微光术', '魔法飞弹', '迷踪步', '自定义法术'],
      removed: ['火球术'],
    });
    // Lv1（最高 1 环）→ 剔除 2/3 环
    expect(pruneSpellsForLevel(picked, 1).removed).toEqual(['迷踪步', '火球术']);
  });
});
