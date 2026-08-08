/**
 * 角色卡（curtain-pc）独立导入导出：记录人物成长，可跨战役复用。
 *
 * 文件格式：{ format: 'curtain-pc', version: 1, exportedAt, ruleSystem, pc }
 * pc 为全量 PlayerCharacter（resources 含当前 cur，成长如实记录）。
 * zod 对未知键宽松（looseObject 透传），坏档抛中文错误。
 */
import { z } from 'zod';
import type { PlayerCharacter, RuleSystem } from '@/types';
import { downloadText } from '@/utils/exportLog';

export const PC_CARD_FORMAT = 'curtain-pc';

const ruleSystemSchema = z.enum(['coc7', 'dnd5e', 'bloodmage', 'custom']);

const resourceSchema = z.looseObject({
  key: z.string().min(1),
  label: z.string().default(''),
  cur: z.number().default(0),
  max: z.number().default(0),
  style: z.enum(['bar', 'number', 'badge']).default('bar'),
  color: z.string().optional(),
});

const itemSchema = z.looseObject({
  name: z.string().min(1),
  note: z.string().optional(),
  qty: z.number().optional(),
});

const statusEffectSchema = z.looseObject({
  name: z.string().min(1),
  desc: z.string().optional(),
  remain: z.number().optional(),
});

const pcSchema = z.looseObject({
  name: z.string().min(1),
  avatar: z.string().optional(),
  persona: z.string().default(''),
  className: z.string().optional(),
  race: z.string().optional(),
  level: z.number().int().min(1).max(20).optional(),
  spells: z.array(z.string()).optional(),
  attributes: z.record(z.string(), z.number()).default({}),
  skills: z.record(z.string(), z.number()).default({}),
  resources: z.array(resourceSchema).default([]),
  inventory: z.array(itemSchema).default([]),
  statusEffects: z.array(statusEffectSchema).default([]),
});

export const pcCardSchema = z.looseObject({
  format: z.literal(PC_CARD_FORMAT),
  version: z.literal(1),
  exportedAt: z.number().optional(),
  ruleSystem: ruleSystemSchema,
  pc: pcSchema,
});

export type PcCard = z.infer<typeof pcCardSchema>;

/** 嗅探：是否角色卡文件 */
export function isPcCard(json: unknown): boolean {
  return (
    !!json && typeof json === 'object' && (json as { format?: unknown }).format === PC_CARD_FORMAT
  );
}

/** 导出角色卡：下载 curtain-pc JSON（pc 全量，含当前资源值） */
export function exportPcCard(pc: PlayerCharacter, ruleSystem: RuleSystem): void {
  const card = {
    format: PC_CARD_FORMAT,
    version: 1,
    exportedAt: Date.now(),
    ruleSystem,
    pc,
  };
  const safeName = pc.name.trim().replace(/[\\/:*?"<>|]/g, '_') || '未命名';
  downloadText(`角色卡-${safeName}.json`, JSON.stringify(card, null, 2), 'application/json');
}

/** 导入角色卡：zod 校验，坏档抛中文错误；返回 { pc, ruleSystem } */
export function importPcCard(json: unknown): { pc: PlayerCharacter; ruleSystem: RuleSystem } {
  if (!json || typeof json !== 'object' || Array.isArray(json)) {
    throw new Error('角色卡数据必须是 JSON 对象');
  }
  if (!isPcCard(json)) {
    throw new Error('不是角色卡文件（缺少 format: "curtain-pc"）');
  }
  const parsed = pcCardSchema.safeParse(json);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const path = issue && issue.path.length > 0 ? `（${issue.path.join('.')}）` : '';
    throw new Error(`角色卡格式不正确${path}：${issue?.message ?? '未知错误'}`);
  }
  const { pc, ruleSystem } = parsed.data;
  return { pc: pc as PlayerCharacter, ruleSystem };
}
