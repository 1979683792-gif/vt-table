/**
 * 开局向导共享数据与工具（纯逻辑，无组件）。
 */
import type { Item, Resource, RuleSystem, StatusEffect } from '@/types';
import { RULE_PRESETS } from '@/data/rulePresets';
import { TONE_TEMPLATES } from '@/data/toneTemplates';
import { roll } from '@/engine/dice';
import { hpForLevel } from '@/data/dndClasses';
import { parseScenarioPack } from '@/utils/scenarioPack';
import type { ScenarioPack } from '@/utils/scenarioPack';

export interface WizardData {
  name: string;
  rule: RuleSystem;
  toneKey: string; // TONE_TEMPLATES key 或 'custom'
  customTone: string;
  pcName: string;
  persona: string;
  avatar?: string;
  allocMode: 'roll' | 'buy';
  attributes: Record<string, number>;
  skills: Record<string, number>;
  resources: Resource[];
  className?: string; // DND5e 职业
  race?: string; // DND5e 种族
  level: number; // DND5e / 血族法师 等级
  spells: string[]; // 血族法师：初始研习的法术名
  inventory: Item[]; // 导入角色卡时保留
  statusEffects: StatusEffect[]; // 导入角色卡时保留
  worldDesc: string;
  pack?: ScenarioPack; // 第③步已解析的剧本包（含 Home 暂存预载）
  packApplied: boolean; // 剧本包剧情内容是否已写入战役
}

/** Home 导入剧本包时的 sessionStorage 暂存键 */
export const STAGED_PACK_KEY = 'ct-staged-pack';

export const RULE_LABEL: Record<RuleSystem, string> = {
  coc7: 'COC 7版',
  dnd5e: 'DND 5e',
  bloodmage: '血族法师',
  custom: '自定义规则',
};

export function toneTextOf(data: Pick<WizardData, 'toneKey' | 'customTone'>): string {
  if (data.toneKey === 'custom') return data.customTone.trim();
  return TONE_TEMPLATES.find((t) => t.key === data.toneKey)?.tone ?? '';
}

export function initialWizardData(): WizardData {
  const preset = RULE_PRESETS.coc7;
  return {
    name: '',
    rule: 'coc7',
    toneKey: 'cthulhu',
    customTone: '',
    pcName: '',
    persona: '',
    avatar: undefined,
    allocMode: 'roll',
    attributes: { ...preset.attributes },
    skills: { ...preset.skills },
    resources: preset.resources.map((r) => ({ ...r })),
    className: undefined,
    race: undefined,
    level: 1,
    spells: [],
    inventory: [],
    statusEffects: [],
    worldDesc: '',
    pack: undefined,
    packApplied: false,
  };
}

/** 读取 Home 暂存的剧本包（sessionStorage），成功则预选包内规则并返回 data patch */
export function consumeStagedPack(): Partial<WizardData> | null {
  try {
    const raw = sessionStorage.getItem(STAGED_PACK_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(STAGED_PACK_KEY);
    const pack = parseScenarioPack(JSON.parse(raw));
    return { rule: pack.ruleSystem, pack, packApplied: false };
  } catch {
    return null;
  }
}

/** 规则切换时重置角色卡字段（含 DND 职业/种族/等级、血族法师法术、导入卡的物品/状态） */
export function presetCard(
  rule: RuleSystem,
): Pick<
  WizardData,
  'attributes' | 'skills' | 'resources' | 'className' | 'race' | 'level' | 'spells' | 'inventory' | 'statusEffects'
> {
  const p = RULE_PRESETS[rule];
  return {
    attributes: { ...p.attributes },
    skills: { ...p.skills },
    resources: p.resources.map((r) => ({ ...r })),
    className: undefined,
    race: undefined,
    level: 1,
    spells: [],
    inventory: [],
    statusEffects: [],
  };
}

/* ── 掷骰分配 / 购点 ── */

export function attrExpr(rule: RuleSystem, key: string): string {
  if (rule === 'dnd5e' || rule === 'bloodmage') return '4d6kh3';
  if (rule === 'coc7' && (key === '智力' || key === '教育')) return '(2d6+6)*5';
  return '3d6*5';
}

/** 掷骰分配全部属性，并按规则联动资源 */
export function rollAttributes(rule: RuleSystem, keys: string[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const k of keys) out[k] = roll(attrExpr(rule, k)).total;
  return out;
}

const mod5e = (v: number) => Math.floor((v - 10) / 2);

/** 属性 → 资源联动（coc7：HP=（体质+体型）/10、SAN=意志、MP=意志/5；dnd5e：HP=生命骰满值+体质修正+(等级-1)×(骰均值+体质修正)、AC=10+敏捷修正；bloodmage：HP=max(1,8+体质修正+(等级-1)×(5+体质修正))、血能=10+体质修正+等级、法力=10+智力修正×2+等级×2、AC=10+敏捷修正） */
export function deriveResources(
  rule: RuleSystem,
  attrs: Record<string, number>,
  opts?: { hitDie?: number; level?: number },
): Resource[] {
  const base = RULE_PRESETS[rule].resources.map((r) => ({ ...r }));
  if (rule === 'coc7') {
    const con = attrs['体质'] ?? 50;
    const siz = attrs['体型'] ?? 50;
    const pow = attrs['意志'] ?? 50;
    for (const r of base) {
      if (r.key === 'hp') r.cur = r.max = Math.max(1, Math.floor((con + siz) / 10));
      if (r.key === 'san') r.cur = pow;
      if (r.key === 'mp') r.cur = r.max = Math.max(1, Math.floor(pow / 5));
    }
  } else if (rule === 'dnd5e') {
    const hitDie = opts?.hitDie ?? 10;
    const level = opts?.level ?? 1;
    for (const r of base) {
      if (r.key === 'hp')
        r.cur = r.max = hpForLevel(hitDie, mod5e(attrs['体质'] ?? 10), level);
      if (r.key === 'ac') r.cur = r.max = 10 + mod5e(attrs['敏捷'] ?? 10);
    }
  } else if (rule === 'bloodmage') {
    const level = Math.max(1, opts?.level ?? 1);
    const conMod = mod5e(attrs['体质'] ?? 10);
    const intMod = mod5e(attrs['智力'] ?? 10);
    const dexMod = mod5e(attrs['敏捷'] ?? 10);
    for (const r of base) {
      if (r.key === 'hp') r.cur = r.max = Math.max(1, 8 + conMod + (level - 1) * (5 + conMod));
      if (r.key === 'be') r.cur = r.max = 10 + conMod + level;
      if (r.key === 'mp') r.cur = r.max = 10 + intMod * 2 + level * 2;
      if (r.key === 'ac') r.cur = r.max = 10 + dexMod;
    }
  }
  return base;
}

/** 购点约束：总点数池与单项上下限 */
export function buyRule(rule: RuleSystem): { pool: number; min: number; max: number } {
  if (rule === 'coc7') return { pool: 480, min: 15, max: 90 };
  if (rule === 'dnd5e' || rule === 'bloodmage') return { pool: 72, min: 3, max: 18 };
  return { pool: 100, min: 1, max: 99 };
}

/* ── 复制到剪贴板 ── */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      return true;
    } catch {
      return false;
    }
  }
}
