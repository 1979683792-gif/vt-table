import { describe, it, expect } from 'vitest';
import {
  BLOOD_POWER_LIBRARY,
  bloodPowerByName,
  bloodPowerDc,
  bloodPowerPlan,
} from '@/data/bloodPowers';

describe('bloodPowers 血族异能库', () => {
  it('六项异能齐全且消耗标注正确', () => {
    expect(BLOOD_POWER_LIBRARY.map((p) => p.name)).toEqual([
      '化雾',
      '化蝠',
      '化狼',
      '蛛行',
      '魅惑',
      '再生',
    ]);
    expect(bloodPowerByName('化雾')?.cost).toBe(3);
    expect(bloodPowerByName('化蝠')?.cost).toBe(2);
    expect(bloodPowerByName('化狼')?.cost).toBe(3);
    expect(bloodPowerByName('蛛行')?.cost).toBe(1);
    expect(bloodPowerByName('魅惑')?.cost).toBe(2);
    expect(bloodPowerByName('再生')?.cost).toBe(2);
  });

  it('bloodPowerPlan：auto 无 healExpr → 仅消耗文本', () => {
    const plan = bloodPowerPlan(bloodPowerByName('化雾')!, 3);
    expect(plan).toEqual({ kind: 'auto', actionText: '使用血族异能「化雾」（血能 −3）' });
  });

  it('bloodPowerPlan：save（魅惑）→ 对方豁免 DC 10+等级半数（向上取整）', () => {
    expect(bloodPowerDc(1)).toBe(11); // ceil(1/2)=1
    expect(bloodPowerDc(4)).toBe(12);
    expect(bloodPowerDc(5)).toBe(13);
    const plan = bloodPowerPlan(bloodPowerByName('魅惑')!, 5);
    expect(plan.kind).toBe('save');
    expect(plan.dc).toBe(13);
    expect(plan.actionText).toBe('使用血族异能「魅惑」（血能 −2，对方豁免 DC 13）');
  });

  it('bloodPowerPlan：再生 → healExpr 实例化 + actionText 留 {heal} 占位', () => {
    const plan = bloodPowerPlan(bloodPowerByName('再生')!, 4);
    expect(plan.kind).toBe('auto');
    expect(plan.healExpr).toBe('1d6+4');
    expect(plan.actionText).toBe('使用血族异能「再生」（血能 −2，恢复 HP +{heal}）');
    // 掷出后回填实际恢复量
    expect(plan.actionText.replace('{heal}', '6')).toBe(
      '使用血族异能「再生」（血能 −2，恢复 HP +6）',
    );
  });
});
