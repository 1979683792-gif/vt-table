/**
 * KTP 协议块 zod schema（spec.md 第 5 章 + relay.md）
 */
import { z } from 'zod';

/** 场景块 ktp_scene —— 全字段可选 */
export const KtpSceneSchema = z.object({
  location: z.string().optional(),
  time: z.string().optional(),
  time_of_day: z.string().optional(), // dawn/day/dusk/night
  weather: z.string().optional(), // clear/cloud/rain/snow/fog/storm
  mood: z.string().optional(), // calm/daily/tense/battle/dread/holy/despair/mystery
  lighting: z.string().optional(),
  music: z.string().optional(),
});
export type KtpScene = z.infer<typeof KtpSceneSchema>;

/** 状态块 ktp_state —— ops 数组 */
export const KtpStateOpSchema = z.object({
  op: z.enum(['set', 'add', 'remove']),
  path: z.string().min(1), // 点分路径，根命名空间 pc/npc/quest/world/clue
  value: z.any().optional(), // remove 可不携带
  reason: z.string().min(1), // 必填，写进系统灰字与日志
});
export const KtpStateSchema = z.object({
  ops: z.array(KtpStateOpSchema),
});
export type KtpStateOp = z.infer<typeof KtpStateOpSchema>;
export type KtpState = z.infer<typeof KtpStateSchema>;

/** 判定请求块 ktp_roll */
export const KtpRollCheckSchema = z.object({
  label: z.string().min(1),
  rule: z.string().min(1).optional(), // 规则预设 key：coc7 / dnd5e / custom；缺省时下游按 campaign.ruleSystem 兜底
  expr: z.string().min(1), // 标准骰表达式
  target: z.number().optional(), // 技能/属性值
  mode: z.enum(['open', 'hidden']).default('open'),
});
export const KtpRollSchema = z.object({
  checks: z.array(KtpRollCheckSchema),
});
export type KtpRollCheck = z.infer<typeof KtpRollCheckSchema>;
export type KtpRoll = z.infer<typeof KtpRollSchema>;

/** 备忘块 ktp_memo */
export const KtpMemoNoteSchema = z.object({
  target: z.string().optional(),
  content: z.string().min(1),
  reveal_when: z.string().optional(),
});
export const KtpMemoSchema = z.object({
  notes: z.array(KtpMemoNoteSchema),
});
export type KtpMemoNote = z.infer<typeof KtpMemoNoteSchema>;
export type KtpMemo = z.infer<typeof KtpMemoSchema>;

/** 长期记忆摘要块 ktp_summary（relay.md 第 4 节） */
export const KtpSummarySchema = z.object({
  summary: z.string().min(1),
});
export type KtpSummary = z.infer<typeof KtpSummarySchema>;

/** 判定结果回执块 ktp_result（relay.md 第 7 节，由前端生成注入，不做入站解析校验） */
export const KtpResultCheckSchema = z.object({
  label: z.string(),
  expr: z.string(),
  roll: z.number(),
  target: z.number().optional(),
  level: z.enum(['critical', 'extreme', 'hard', 'success', 'fail', 'fumble']),
});
export const KtpResultSchema = z.object({
  checks: z.array(KtpResultCheckSchema),
});
export type KtpResult = z.infer<typeof KtpResultSchema>;

/** 开局向导初始化块 ktp_init（relay.md 第 3 节） */
export const KtpInitWorldbookSchema = z.object({
  name: z.string().min(1),
  group: z.string().optional(),
  trigger: z.enum(['constant', 'keyword']).default('keyword'),
  keywords: z.array(z.string()).default([]),
  content: z.string().min(1),
  priority: z.number().default(50),
});
export const KtpInitNpcSchema = z.object({
  name: z.string().min(1),
  appearance: z.string().default(''),
  personality: z.string().default(''),
  occupation: z.string().optional(),
  location: z.string().optional(),
  motive: z.string().default(''),
  secrets: z.array(z.string()).default([]),
  fears: z.array(z.string()).default([]),
  agenda: z.array(z.string()).default([]),
  affection: z.number().default(0),
});
export const KtpInitSchema = z.object({
  worldbook: z.array(KtpInitWorldbookSchema).default([]),
  npcs: z.array(KtpInitNpcSchema).default([]),
});
export type KtpInit = z.infer<typeof KtpInitSchema>;

/* ── 结构化块联合类型 ── */
export type KtpBlock =
  | { kind: 'ktp_scene'; data: KtpScene }
  | { kind: 'ktp_state'; data: KtpState }
  | { kind: 'ktp_roll'; data: KtpRoll }
  | { kind: 'ktp_memo'; data: KtpMemo }
  | { kind: 'ktp_summary'; data: KtpSummary }
  | { kind: 'ktp_init'; data: KtpInit };

export const KTP_BLOCK_KINDS = [
  'ktp_scene',
  'ktp_state',
  'ktp_roll',
  'ktp_memo',
  'ktp_summary',
  'ktp_init',
] as const;
export type KtpBlockKind = (typeof KTP_BLOCK_KINDS)[number];

const SCHEMAS: Record<KtpBlockKind, z.ZodTypeAny> = {
  ktp_scene: KtpSceneSchema,
  ktp_state: KtpStateSchema,
  ktp_roll: KtpRollSchema,
  ktp_memo: KtpMemoSchema,
  ktp_summary: KtpSummarySchema,
  ktp_init: KtpInitSchema,
};

export function getKtpSchema(kind: string): z.ZodTypeAny | undefined {
  return (SCHEMAS as Record<string, z.ZodTypeAny>)[kind];
}
