/**
 * 剧本包（Scenario Pack）导入：AI 生成的开局 JSON → 一键建团。
 * 世界书 / NPC / 任务 / 线索 / ST 备忘 / 场景 / 开场白全部就位，落库后返回新战役。
 *
 * 文件格式：{ format: 'curtain-scenario-pack', version: 1, name, ruleSystem, ... }
 * zod 对未知键宽松（looseObject 透传，`_` 开头的说明性键不影响校验）。
 */
import { nanoid } from 'nanoid';
import { z } from 'zod';
import type { Campaign, ChatMessage, EmotionTag, RuleSystem } from '@/types';
import { RULE_PRESETS } from '@/data/rulePresets';
import { affectionToStage } from '@/ktp/apply';
import { createSnapshot } from '@/ktp/snapshot';
import { db } from '@/stores/db';

export const SCENARIO_PACK_FORMAT = 'curtain-scenario-pack';

/* ────────────────────────── zod schema ────────────────────────── */

const ruleSystemSchema = z.enum(['coc7', 'dnd5e', 'bloodmage', 'custom']);

const worldbookSchema = z.looseObject({
  name: z.string().min(1),
  group: z.string().optional(),
  trigger: z.enum(['constant', 'keyword']).default('keyword'),
  keywords: z.array(z.string()).default([]),
  secondaryKeywords: z.array(z.string()).optional(),
  probability: z.number().default(100),
  priority: z.number().default(50),
  depth: z.number().default(4),
  content: z.string(),
  enabled: z.boolean().default(true),
});

const emotionSchema = z.enum([
  'calm',
  'happy',
  'angry',
  'fear',
  'sad',
  'surprised',
  'hurt',
  'scheming',
]);

const npcSchema = z.looseObject({
  name: z.string().min(1),
  publicInfo: z.looseObject({
    appearance: z.string().default(''),
    personality: z.string().default(''),
    occupation: z.string().optional(),
    location: z.string().optional(),
  }),
  secret: z
    .looseObject({
      motive: z.string().default(''),
      secrets: z.array(z.string()).default([]),
      fears: z.array(z.string()).default([]),
      agenda: z.array(z.string()).default([]),
    })
    .optional(),
  affection: z.number().default(0),
  emotion: emotionSchema.default('calm'),
  avatar: z.string().optional(),
});

const questSchema = z.looseObject({
  name: z.string().min(1),
  type: z.enum(['main', 'side']),
  status: z.enum(['locked', 'active', 'completed', 'failed']).default('active'),
  desc: z.string().default(''),
  milestones: z
    .array(
      z.looseObject({
        name: z.string().min(1),
        done: z.boolean().default(false),
      }),
    )
    .default([]),
});

const clueSchema = z.looseObject({
  name: z.string().min(1),
  found: z.boolean().default(false),
  desc: z.string().default(''),
  linkedQuest: z.string().optional(),
});

const memoSchema = z.looseObject({
  target: z.string().optional(),
  content: z.string().min(1),
  reveal_when: z.string().optional(),
});

const sceneSchema = z.looseObject({
  location: z.string().min(1),
  time: z.string().optional(),
  time_of_day: z.string().optional(),
  weather: z.string().optional(),
  mood: z.string().optional(),
  lighting: z.string().optional(),
});

const suggestedPcSchema = z.looseObject({
  name: z.string().optional(),
  persona: z.string().optional(),
  className: z.string().optional(),
  race: z.string().optional(),
  level: z.number().int().min(1).max(20).optional(),
  attributes: z.record(z.string(), z.number()).optional(),
  skills: z.record(z.string(), z.number()).optional(),
});

export const scenarioPackSchema = z.looseObject({
  format: z.literal(SCENARIO_PACK_FORMAT),
  version: z.literal(1),
  name: z.string().min(1),
  ruleSystem: ruleSystemSchema,
  tone: z.string().optional(),
  synopsis: z.string().optional(),
  worldbook: z.array(worldbookSchema).default([]),
  npcs: z.array(npcSchema).default([]),
  quests: z.array(questSchema).default([]),
  clues: z.array(clueSchema).default([]),
  memos: z.array(memoSchema).default([]),
  scene: sceneSchema.optional(),
  opening: z.string().optional(),
  suggestedPc: suggestedPcSchema.optional(),
});

export type ScenarioPack = z.infer<typeof scenarioPackSchema>;

/** 嗅探：是否剧本包文件 */
export function isScenarioPack(json: unknown): boolean {
  return (
    !!json &&
    typeof json === 'object' &&
    (json as { format?: unknown }).format === SCENARIO_PACK_FORMAT
  );
}

/* ────────────────────────── 导入 ────────────────────────── */

/** 校验并解析剧本包，坏档抛中文错误（不触碰数据库，供向导预览用） */
export function parseScenarioPack(json: unknown): ScenarioPack {
  if (!json || typeof json !== 'object' || Array.isArray(json)) {
    throw new Error('剧本包数据必须是 JSON 对象');
  }
  if (!isScenarioPack(json)) {
    throw new Error('不是剧本包文件（缺少 format: "curtain-scenario-pack"）');
  }
  const parsed = scenarioPackSchema.safeParse(json);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const path = issue && issue.path.length > 0 ? `（${issue.path.join('.')}）` : '';
    throw new Error(`剧本包格式不正确${path}：${issue?.message ?? '未知错误'}`);
  }
  return parsed.data;
}

/**
 * 只导入剧情相关内容（worldbook/npcs/quests/clues/memos/scene/tone/synopsis），
 * ★ 忽略包内 ruleSystem 与 suggestedPc——规则与人物完全由向导第①②步决定。
 * 剧情区整体覆盖（幂等，重复导入不产生重复条目）。
 */
export function applyPackContent(c: Campaign, pack: ScenarioPack): Campaign {
  const now = Date.now();
  const next = structuredClone(c);
  next.worldbook = pack.worldbook.map((w) => ({
    id: nanoid(8),
    name: w.name,
    enabled: w.enabled,
    group: w.group,
    trigger: w.trigger,
    keywords: w.keywords,
    secondaryKeywords: w.secondaryKeywords,
    probability: w.probability,
    priority: w.priority,
    depth: w.depth,
    content: w.content,
  }));
  next.npcs = pack.npcs.map((n) => ({
    id: nanoid(8),
    name: n.name,
    avatar: n.avatar,
    publicInfo: {
      appearance: n.publicInfo.appearance,
      personality: n.publicInfo.personality,
      occupation: n.publicInfo.occupation,
      location: n.publicInfo.location,
    },
    secret: {
      motive: n.secret?.motive ?? '',
      secrets: n.secret?.secrets ?? [],
      fears: n.secret?.fears ?? [],
      agenda: n.secret?.agenda ?? [],
    },
    affection: n.affection,
    attitudeStage: affectionToStage(n.affection),
    relations: [],
    emotion: n.emotion as EmotionTag,
    alive: true,
  }));
  next.quests = pack.quests.map((q) => ({
    id: nanoid(8),
    name: q.name,
    type: q.type,
    status: q.status,
    desc: q.desc,
    milestones: q.milestones.map((m) => ({ name: m.name, done: m.done })),
  }));
  next.clues = pack.clues.map((cl) => ({
    id: nanoid(8),
    name: cl.name,
    found: cl.found,
    linkedQuest: cl.linkedQuest,
    desc: cl.desc,
  }));
  next.memos = pack.memos.map((m) => ({
    id: nanoid(8),
    target: m.target,
    content: m.content,
    reveal_when: m.reveal_when,
    createdAt: now,
  }));
  if (pack.tone?.trim()) next.tone = pack.tone.trim(); // 导入剧本包时以剧本 tone 为准
  if (pack.synopsis?.trim()) next.summary = pack.synopsis.trim();
  if (pack.scene) {
    next.scene = {
      location: pack.scene.location,
      time: pack.scene.time ?? '',
      time_of_day: pack.scene.time_of_day,
      weather: pack.scene.weather,
      mood: pack.scene.mood,
      lighting: pack.scene.lighting,
    };
  }
  return next;
}

/**
 * 剧本包 → 新建战役并落库。
 * opts.adoptSuggestedPc=true 且包内含 suggestedPc 时，套用其字段覆盖规则模板。
 */
export async function importScenarioPack(
  json: unknown,
  opts?: { adoptSuggestedPc?: boolean },
): Promise<Campaign> {
  const pack = parseScenarioPack(json);

  const now = Date.now();
  const preset = RULE_PRESETS[pack.ruleSystem as RuleSystem];

  const campaign: Campaign = {
    id: nanoid(10),
    name: pack.name,
    ruleSystem: pack.ruleSystem,
    createdAt: now,
    lastPlayedAt: now,
    summary: [pack.tone?.trim(), pack.synopsis?.trim()].filter(Boolean).join('\n\n'),
    variables: {},
    tone: pack.tone ?? '',
    pc: {
      name: '调查员',
      persona: '',
      attributes: { ...preset.attributes },
      skills: { ...preset.skills },
      resources: preset.resources.map((r) => ({ ...r })),
      inventory: [],
      statusEffects: [],
    },
    npcs: pack.npcs.map((n) => ({
      id: nanoid(8),
      name: n.name,
      avatar: n.avatar,
      publicInfo: {
        appearance: n.publicInfo.appearance,
        personality: n.publicInfo.personality,
        occupation: n.publicInfo.occupation,
        location: n.publicInfo.location,
      },
      secret: {
        motive: n.secret?.motive ?? '',
        secrets: n.secret?.secrets ?? [],
        fears: n.secret?.fears ?? [],
        agenda: n.secret?.agenda ?? [],
      },
      affection: n.affection,
      attitudeStage: affectionToStage(n.affection),
      relations: [],
      emotion: n.emotion as EmotionTag,
      alive: true,
    })),
    quests: pack.quests.map((q) => ({
      id: nanoid(8),
      name: q.name,
      type: q.type,
      status: q.status,
      desc: q.desc,
      milestones: q.milestones.map((m) => ({ name: m.name, done: m.done })),
    })),
    clues: pack.clues.map((c) => ({
      id: nanoid(8),
      name: c.name,
      found: c.found,
      linkedQuest: c.linkedQuest,
      desc: c.desc,
    })),
    worldbook: pack.worldbook.map((w) => ({
      id: nanoid(8),
      name: w.name,
      enabled: w.enabled,
      group: w.group,
      trigger: w.trigger,
      keywords: w.keywords,
      secondaryKeywords: w.secondaryKeywords,
      probability: w.probability,
      priority: w.priority,
      depth: w.depth,
      content: w.content,
    })),
    memos: pack.memos.map((m) => ({
      id: nanoid(8),
      target: m.target,
      content: m.content,
      reveal_when: m.reveal_when,
      createdAt: now,
    })),
    timeline: [],
    scene: pack.scene
      ? {
          location: pack.scene.location,
          time: pack.scene.time ?? '',
          time_of_day: pack.scene.time_of_day,
          weather: pack.scene.weather,
          mood: pack.scene.mood,
          lighting: pack.scene.lighting,
        }
      : { location: '', time: '', mood: 'daily' },
    assets: [],
  };

  /* 建议角色卡：覆盖规则模板 */
  if (opts?.adoptSuggestedPc && pack.suggestedPc) {
    const sp = pack.suggestedPc;
    if (sp.name) campaign.pc.name = sp.name;
    if (sp.persona) campaign.pc.persona = sp.persona;
    if (sp.className) campaign.pc.className = sp.className;
    if (sp.race) campaign.pc.race = sp.race;
    if (sp.level) campaign.pc.level = sp.level;
    if (sp.attributes) campaign.pc.attributes = { ...campaign.pc.attributes, ...sp.attributes };
    if (sp.skills) campaign.pc.skills = { ...campaign.pc.skills, ...sp.skills };
  }

  /* 落库：战役 + 可选开场消息（第 1 楼 assistant）与初始快照 */
  await db.campaigns.put(campaign);
  const opening = pack.opening?.trim();
  if (opening) {
    const snap = createSnapshot(campaign, 1);
    await db.snapshots.put(snap);
    const msg: ChatMessage = {
      id: nanoid(10),
      floor: 1,
      role: 'assistant',
      content: opening,
      rawContent: opening,
      stateSnapshotId: snap.id,
      time: now,
    };
    await db.messages.put({ ...msg, campaignId: campaign.id });
  }

  return campaign;
}
