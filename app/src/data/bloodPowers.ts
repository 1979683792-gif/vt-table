/**
 * 血族异能库（私人房规）：消耗血能（BE）的天赋能力，作为血能资源的前端消耗出口。
 * kind 两类：auto 施展即生效 / save 对方意志豁免（DC = 10 + 等级半数，向上取整）。
 * 再生带 healExpr（1d6+等级），掷出后按实际恢复量回填 actionText。
 * 前端不裁决成败，只扣血能、掷治疗骰并把行动记录回执给主持人。
 */

export interface BloodPowerDef {
  name: string;
  cost: number; // 血能消耗（施展即扣）
  kind: 'auto' | 'save';
  desc: string;
  healExpr?: string; // 治疗表达式模板（如 1d6+lv），仅再生
}

export const BLOOD_POWER_LIBRARY: BloodPowerDef[] = [
  { name: '化雾', cost: 3, kind: 'auto', desc: '化作一团血雾，免疫普通物理伤害，可穿隙流动，持续一幕。' },
  { name: '化蝠', cost: 2, kind: 'auto', desc: '化作蝙蝠飞行，听觉敏锐，但仍畏惧日光与流水。' },
  { name: '化狼', cost: 3, kind: 'auto', desc: '化作巨狼，力量与敏捷大增，嗜血冲动随之加剧，持续一幕。' },
  { name: '蛛行', cost: 1, kind: 'auto', desc: '如蜘蛛般攀附墙壁与天花板自由移动，持续一幕。' },
  { name: '魅惑', cost: 2, kind: 'save', desc: '凝视目标心神，对方须通过意志豁免，否则顺从你一幕。' },
  { name: '再生', cost: 2, kind: 'auto', healExpr: '1d6+lv', desc: '燃烧血能加速愈合，恢复 1d6+等级 点生命值。' },
];

/** 魅惑豁免 DC = 10 + 等级半数（向上取整） */
export function bloodPowerDc(level: number): number {
  return 10 + Math.ceil(Math.max(1, level) / 2);
}

/**
 * 异能施展计划（纯函数）：
 *  - auto 无 healExpr → 仅 actionText；
 *  - save → actionText 带对方豁免 DC；
 *  - 再生（healExpr）→ healExpr 实例化为 1d6+<等级>，actionText 留 {heal} 占位，
 *    治疗点数掷出后由调用方替换为实际恢复量。
 */
export interface BloodPowerPlan {
  kind: 'auto' | 'save';
  actionText: string;
  /** save 类：对方豁免 DC = 10 + 等级半数 */
  dc?: number;
  /** 再生：实例化治疗表达式（1d6+<等级>），actionText 中 {heal} 为恢复量占位 */
  healExpr?: string;
}

export function bloodPowerPlan(p: BloodPowerDef, level: number): BloodPowerPlan {
  const lv = Math.max(1, Math.round(level));
  if (p.healExpr) {
    return {
      kind: 'auto',
      healExpr: `1d6+${lv}`,
      actionText: `使用血族异能「${p.name}」（血能 −${p.cost}，恢复 HP +{heal}）`,
    };
  }
  if (p.kind === 'save') {
    const dc = bloodPowerDc(lv);
    return {
      kind: 'save',
      dc,
      actionText: `使用血族异能「${p.name}」（血能 −${p.cost}，对方豁免 DC ${dc}）`,
    };
  }
  return { kind: 'auto', actionText: `使用血族异能「${p.name}」（血能 −${p.cost}）` };
}

/** 按名称查异能 */
export function bloodPowerByName(name: string): BloodPowerDef | undefined {
  return BLOOD_POWER_LIBRARY.find((p) => p.name === name);
}
