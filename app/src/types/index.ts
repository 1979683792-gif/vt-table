/**
 * 帷幕 Table — 全局数据模型（spec.md 第 6 章 + 扩展类型）
 */

export type RuleSystem = 'coc7' | 'dnd5e' | 'bloodmage' | 'custom';

/** 战役：一个完整跑团存档 */
export interface Campaign {
  id: string;
  name: string;
  ruleSystem: RuleSystem;
  createdAt: number;
  lastPlayedAt?: number;
  summary: string; // 长期记忆摘要（滚动更新）
  variables: Record<string, unknown>; // 世界变量（ktp_state 的 world.* 落点）
  tone: string; // 战役基调（一句话世界观/叙事偏好）
  pc: PlayerCharacter;
  npcs: NPC[];
  quests: Quest[];
  clues: Clue[];
  worldbook: WorldbookEntry[];
  memos: MemoNote[];
  timeline: TimelineEvent[];
  scene: SceneState;
  assets: AssetRef[]; // 用户上传的背景图/立绘
}

export interface PlayerCharacter {
  name: string;
  avatar?: string;
  persona: string; // 背景/外貌描述
  className?: string; // DND5e 职业（向后兼容：旧存档无此字段）
  race?: string; // DND5e 种族
  level?: number; // DND5e / 血族法师 等级（1~20）
  spells?: string[]; // 已知法术名列表（血族法师法术书，对应 data/spells.ts）
  attributes: Record<string, number>; // 力量/敏捷/意志…按规则预设生成
  skills: Record<string, number>;
  resources: Resource[]; // HP/SAN/MP/金钱/弹药…
  inventory: Item[];
  statusEffects: StatusEffect[]; // 流血/恐慌/鼓舞…含持续轮数
}

export interface Resource {
  key: string;
  label: string;
  cur: number;
  max: number;
  style: 'bar' | 'number' | 'badge';
  color?: string;
}

export interface Item {
  name: string;
  note?: string;
  qty?: number;
}

export interface StatusEffect {
  name: string;
  desc?: string;
  remain?: number;
}

export interface NPC {
  id: string;
  name: string;
  avatar?: string;
  publicInfo: {
    appearance: string;
    personality: string;
    occupation?: string;
    location?: string;
  };
  secret: {
    // ★ 只注入 ST 上下文，玩家侧默认打码
    motive: string; // 真实动机
    secrets: string[]; // 掌握的秘密/谎言
    fears: string[]; // 恐惧与底线
    agenda: string[]; // 它自己的日程与打算
  };
  affection: number; // 对玩家好感度 [-100,100]
  attitudeStage: string; // 由好感度区间映射：敌对/警惕/中立/友善/信赖
  relations: { targetId: string; label: string; value: number }[]; // 与其他 NPC 的关系
  emotion: EmotionTag; // 当前情绪，驱动立绘差分
  alive: boolean;
}

export type EmotionTag =
  | 'calm'
  | 'happy'
  | 'angry'
  | 'fear'
  | 'sad'
  | 'surprised'
  | 'hurt'
  | 'scheming';

export type QuestStatus = 'locked' | 'active' | 'completed' | 'failed';

export interface Quest {
  id: string;
  name: string;
  type: 'main' | 'side';
  status: QuestStatus;
  desc: string;
  milestones: { name: string; done: boolean }[];
}

export interface Clue {
  id: string;
  name: string;
  found: boolean;
  foundAt?: string;
  linkedQuest?: string;
  desc: string;
}

export interface MemoNote {
  id: string;
  target?: string;
  content: string;
  reveal_when?: string;
  createdAt: number;
}

export type WorldbookTrigger = 'constant' | 'keyword' | 'semantic';

export interface WorldbookEntry {
  id: string;
  name: string;
  enabled: boolean;
  group?: string; // 分组：地理/势力/历史/规则…
  trigger: WorldbookTrigger; // 常驻 / 关键词 / 语义召回(v3)
  keywords: string[];
  secondaryKeywords?: string[]; // 次要关键词（支持与逻辑、正则）
  probability: number; // 1~100，命中后再掷概率
  priority: number; // 注入排序
  depth: number; // 注入深度（距最新消息的楼层数）
  content: string;
}

export type MoodKey = 'daily' | 'night' | 'battle' | 'mystery' | 'holy' | 'despair';

export interface SceneState {
  location: string;
  time: string;
  time_of_day?: string;
  weather?: string;
  mood?: string; // 自由值；前端归一化到 MoodKey 六套色板
  lighting?: string;
  music?: string;
  bgImage?: string; // 当前背景 asset key / 内置图 id
}

export type ChatRole = 'user' | 'assistant' | 'system-check' | 'system-diff';

export interface ChatMessage {
  id: string;
  floor: number; // 楼层号（撤回/分支用）
  role: ChatRole;
  content: string; // 已剥离协议块的显示文本
  rawContent?: string; // 调试模式可看的原文
  stateSnapshotId?: string; // 该楼层对应的状态快照（MVU 式楼层绑定）
  swipes?: string[]; // 回复分支
  swipeIndex?: number;
  time: number;
}

export interface TimelineEvent {
  id: string;
  time: string; // 游戏内时间
  text: string;
  floor?: number;
}

export interface AssetRef {
  id: string;
  kind: 'bg' | 'avatar';
  dataUrl: string;
  tags?: { location?: string; weather?: string; time_of_day?: string };
}

/* ───────────────────────── 扩展类型（非 spec 原文，属于核心层契约） ───────────────────────── */

/** 楼层快照：campaign 可变状态子集的深拷贝（R6.1） */
export interface SnapshotState {
  pc: PlayerCharacter;
  npcs: NPC[];
  quests: Quest[];
  clues: Clue[];
  variables: Record<string, unknown>;
  scene: SceneState;
  memos: MemoNote[];
  summary: string;
  timeline: TimelineEvent[];
}

export interface StateSnapshot {
  id: string;
  campaignId: string;
  floor: number;
  createdAt: number;
  state: SnapshotState;
}

export type CheckLevel = 'critical' | 'extreme' | 'hard' | 'success' | 'fail' | 'fumble';

/** 判定结果（明骰结果对玩家可见；暗骰仅 ST 上下文）。level 可缺省：前端不裁决时（如 d20 系技能判定无自报 DC）由主持人按回执判定 */
export interface CheckResult {
  label: string;
  expr: string;
  roll: number;
  target?: number;
  level?: CheckLevel;
}

export interface DiceLogEntry {
  id: string;
  campaignId: string;
  time: number;
  label: string;
  expr: string;
  rolls: number[]; // 全部骰面
  total: number;
  target?: number;
  level?: CheckLevel;
  mode: 'open' | 'hidden';
  revealed: boolean; // 暗骰是否已被玩家揭晓
}

/** 快捷指令（快捷回复按钮） */
export interface QuickCommand {
  id: string;
  group: string;
  label: string;
  payload: { kind: 'text' | 'slash'; value: string };
}

/** ktp_state diff 记录 */
export interface StateDiff {
  text: string;
  ok: boolean;
}
