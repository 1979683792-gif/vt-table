/**
 * 开局向导提示词生成器（relay.md 第 3 节，纯函数可单测）。
 * 第③步「初始化提示词」：要求 AI 以 ```ktp_init 块返回 5~10 条世界书 + 2~3 个含 secret 的 NPC，
 * 格式严格按 ktp/schema.ts 的 KtpInitSchema 给出 YAML 样例。
 * 第④步「开场提示词」：基调 + 角色卡，要求输出开场正文 + ktp_scene。
 */
import type { PlayerCharacter } from '@/types';

export interface InitPromptOpts {
  worldDesc: string;
  tone: string;
  ruleLabel: string;
  pcName: string;
}

/** ktp_init YAML 样例（与 KtpInitSchema 字段一一对应） */
export const KTP_INIT_SAMPLE = [
  '```ktp_init',
  'worldbook:',
  '  - name: 条目名',
  '    group: 地理            # 地理/势力/历史/规则…',
  '    trigger: keyword       # constant=常驻 / keyword=关键词触发',
  '    keywords: [关键词甲, 关键词乙]   # constant 可留空 []',
  '    priority: 50           # 1~100，注入排序',
  '    content: 条目正文，一两段即可',
  'npcs:',
  '  - name: NPC 姓名',
  '    appearance: 外貌特征',
  '    personality: 性格',
  '    occupation: 职业（可选）',
  '    location: 所在地（可选）',
  '    motive: 真实动机（玩家不可见的私密信息）',
  '    secrets: [它掌握的秘密或谎言]',
  '    fears: [它的恐惧与底线]',
  '    agenda: [它自己的日程与打算]',
  '    affection: 0           # 对玩家好感度，-100~100',
  '```',
].join('\n');

export function buildInitPrompt(opts: InitPromptOpts): string {
  return [
    `你是一场文字跑团的主持人（ST）。规则系统：${opts.ruleLabel}。`,
    opts.tone && `战役基调：${opts.tone}`,
    `玩家角色「${opts.pcName}」即将进入这个世界。`,
    '',
    '【玩家提供的世界描述】',
    opts.worldDesc.trim(),
    '',
    '【你的任务】',
    '根据上述世界描述，为这个战役生成初始世界设定，并严格以一个 ktp_init 代码块返回（不要输出任何其他内容）：',
    '1. 5~10 条世界书条目（worldbook）：覆盖地理、势力、历史、规则等维度，每条注明触发方式（constant 常驻 / keyword 关键词）。',
    '2. 2~3 个初始 NPC（npcs）：每个都必须包含 motive/secrets/fears/agenda 等玩家不可见的私密信息，他们会按自身利益行动，绝不无条件配合玩家。',
    '',
    '【输出格式（YAML，字段名必须完全一致）】',
    KTP_INIT_SAMPLE,
  ]
    .filter((l) => l !== undefined)
    .join('\n');
}

export interface OpeningPromptOpts {
  campaignName: string;
  tone: string;
  ruleLabel: string;
  pc: PlayerCharacter;
  worldDesc?: string;
}

export const KTP_SCENE_SAMPLE = [
  '```ktp_scene',
  'location: 开场地点名称',
  'time: "游戏内时间，如 1877-11-03 21:00"',
  'time_of_day: night     # dawn/day/dusk/night',
  'weather: rain          # clear/cloud/rain/snow/fog/storm',
  'mood: mystery          # calm/daily/tense/battle/dread/holy/despair/mystery',
  'lighting: 光线描写（可选）',
  '```',
].join('\n');

export function buildOpeningPrompt(opts: OpeningPromptOpts): string {
  const pc = opts.pc;
  const attr = Object.entries(pc.attributes)
    .map(([k, v]) => `${k}${v}`)
    .join('、');
  const skill = Object.entries(pc.skills)
    .map(([k, v]) => `${k}${v}`)
    .join('、');
  return [
    `你是一场文字跑团的主持人（ST），战役「${opts.campaignName}」即将开场。规则系统：${opts.ruleLabel}。`,
    opts.tone && `战役基调：${opts.tone}`,
    opts.worldDesc?.trim() && `世界背景：${opts.worldDesc.trim()}`,
    '',
    '【玩家角色卡】',
    `姓名：${pc.name}`,
    pc.persona && `背景/外貌：${pc.persona}`,
    attr && `属性：${attr}`,
    skill && `技能：${skill}`,
    '',
    '【你的任务】',
    '1. 写一段 300~600 字的开场正文：第二人称叙述，把玩家角色带入一个具体的开场场景，结尾留给玩家行动空间。',
    '2. 在正文末尾附一个 ktp_scene 代码块，声明开场场景要素（字段名必须完全一致）：',
    '',
    KTP_SCENE_SAMPLE,
  ]
    .filter((l) => l !== undefined)
    .join('\n');
}
