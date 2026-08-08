/**
 * 规则预设（spec.md R6.2）：角色卡字段模板（属性/技能/资源默认值）。
 */
import type { Resource, RuleSystem } from '@/types';

export interface RulePreset {
  key: RuleSystem;
  label: string;
  attributes: Record<string, number>;
  skills: Record<string, number>;
  resources: Resource[];
}

export const COC7_PRESET: RulePreset = {
  key: 'coc7',
  label: 'COC 7版（克苏鲁的呼唤）',
  attributes: {
    力量: 50, 体质: 50, 体型: 50, 敏捷: 50, 外貌: 50, 智力: 60, 意志: 50, 教育: 60, 幸运: 50,
  },
  skills: {
    侦查: 25, 聆听: 20, 图书馆使用: 20, 心理学: 10, 潜行: 20, 斗殴: 25, 闪避: 25, 急救: 30, 历史: 5, 神秘学: 5,
  },
  resources: [
    { key: 'hp', label: 'HP', cur: 10, max: 10, style: 'bar', color: '#b0544f' },
    { key: 'san', label: 'SAN', cur: 50, max: 99, style: 'bar', color: '#7d9bbd' },
    { key: 'mp', label: 'MP', cur: 10, max: 10, style: 'bar', color: '#8a6fae' },
  ],
};

export const DND5E_PRESET: RulePreset = {
  key: 'dnd5e',
  label: 'DND 5e（龙与地下城）',
  attributes: {
    力量: 10, 敏捷: 10, 体质: 10, 智力: 10, 感知: 10, 魅力: 10,
  },
  skills: {
    运动: 0, 杂技: 0, 隐匿: 0, 察觉: 0, 调查: 0, 游说: 0, 欺瞒: 0, 威吓: 0, 求生: 0, 奥秘: 0,
  },
  resources: [
    { key: 'hp', label: 'HP', cur: 10, max: 10, style: 'bar', color: '#b0544f' },
    { key: 'ac', label: 'AC', cur: 10, max: 10, style: 'number' },
    { key: 'gp', label: '金币', cur: 15, max: 15, style: 'number', color: '#c9a86a' },
  ],
};

export const BLOODMAGE_PRESET: RulePreset = {
  key: 'bloodmage',
  label: '血族法师（私人房规）',
  attributes: {
    力量: 10, 敏捷: 10, 体质: 10, 智力: 10, 感知: 10, 魅力: 10,
  },
  skills: {
    奥秘: 0, 察觉: 0, 隐匿: 0, 游说: 0, 欺瞒: 0, 威吓: 0, 求生: 0, 历史: 0, 调查: 0, 运动: 0,
  },
  resources: [
    { key: 'hp', label: 'HP', cur: 10, max: 10, style: 'bar', color: '#b0544f' },
    { key: 'be', label: '血能', cur: 11, max: 11, style: 'bar', color: '#8e1f2f' },
    { key: 'mp', label: '法力', cur: 12, max: 12, style: 'bar', color: '#8a6fae' },
    { key: 'ac', label: 'AC', cur: 10, max: 10, style: 'number' },
  ],
};

export const CUSTOM_PRESET: RulePreset = {
  key: 'custom',
  label: '自定义规则',
  attributes: { 属性1: 50 },
  skills: { 技能1: 50 },
  resources: [{ key: 'hp', label: 'HP', cur: 10, max: 10, style: 'bar', color: '#b0544f' }],
};

export const RULE_PRESETS: Record<RuleSystem, RulePreset> = {
  coc7: COC7_PRESET,
  dnd5e: DND5E_PRESET,
  bloodmage: BLOODMAGE_PRESET,
  custom: CUSTOM_PRESET,
};
