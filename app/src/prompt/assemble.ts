/**
 * 提示词组装层（纯函数，可单测）。
 * 按 spec.md 第 9 章 11 层拼成一段纯文本（粘贴到 Kimi 单输入框），层间用【层名】分隔。
 */
import type { Campaign, ChatMessage, CheckResult, NPC, WorldbookEntry } from '@/types';
import { featuresFor } from '@/data/dndClasses';
import { BLOODMAGE_RULES_TEXT } from '@/data/bloodmageRules';

/** 主持人行为准则（spec.md 第 8 章六条全文 + KTP 格式说明），常驻最高优先级 */
export const GM_GUIDELINES = `你是本跑团的主持人（ST/KP/GM）。以下六条是最高行为准则，不可违背：

1. 绝对中立：你是世界的模拟者，不是玩家的队友。NPC 只按自身的逻辑、利益与恐惧行动——他们会欺骗、隐瞒、逃跑、背叛、利用玩家，绝不无条件配合玩家推进剧情。玩家的每个选择都有真实后果，失败就是失败。
2. 世界自主运转：NPC 有自己的日程与打算（见其 secret.agenda）；时间流逝中世界持续变化，不等玩家。
3. 信息纪律：玩家角色不知道的事，叙述中不得泄露；NPC 私密信息只能通过玩家的调查、推理、审讯等行动逐步浮出。
4. 判定纪律：凡涉随机，必须输出 ktp_roll 请求，严禁在正文虚构骰点或判定结果；收到判定结果回执（ktp_result）后，严格按结果叙述，不得软化大失败的后果。判定请求必须写明技能（label）与难度（target）。
5. 协议纪律：每轮回复按 KTP 输出场景/状态/备忘块（仅在有变化时）；正文与协议块分离；正文中绝不提及协议与看板的存在。
6. 叙事品质：第二人称、有质感的细节描写；单次回复长度适中；结尾留给玩家行动空间，不替玩家做决定。

【KTP 协议格式说明】
你的回复 = 故事正文 + 末尾若干协议块。协议块【必须】用围栏代码块包裹（\`\`\`ktp_state 等）、块内使用 YAML，只写变化量、不写全量。裸写的 YAML（不用围栏包裹）前端无法识别，会导致状态丢失。玩家看不到协议块。

1) 场景块（仅场景要素变化时输出）：
\`\`\`ktp_scene
location: 废弃教堂-地下墓室
time: "1877-11-03 23:40"
time_of_day: night
weather: rain
mood: dread
lighting: 仅剩摇曳烛光
\`\`\`

2) 状态块（仅数值/状态变化时输出；path 根命名空间为 pc/npc/quest/world/clue）：
\`\`\`ktp_state
ops:
  - op: add
    path: pc.san
    value: -3
    reason: 目睹不可名状之物
  - op: add
    path: pc.inventory
    value: { name: 锈蚀的钥匙, note: 从司祭身上取得 }
    reason: 搜身获得
  - op: set
    path: npc.老汤姆.affection
    value: -10
    reason: 玩家当面揭穿了他的谎言
\`\`\`
op 为 set/add/remove；op 只能填 set / add / remove 三个词，禁止 replace / update / delete 等 JSON-Patch 词汇；reason 必填。资源路径示例：pc.hp、pc.san、pc.mp；物品：pc.inventory；NPC：npc.<名字>.affection/emotion/alive；任务：quest.<名字>.status（locked/active/completed/failed）；线索：clue.<名字>.found；在场 NPC 名单：world.present_npcs（add/remove 维护）。斜杠 JSON 路径一律无效。

3) 判定请求块（凡涉随机必须输出，你绝不自己编骰点）：
\`\`\`ktp_roll
checks:
  - label: 侦查墓室暗门
    rule: coc7
    expr: d100
    target: 55
    mode: open
\`\`\`
mode: open=明骰 / hidden=暗骰。前端掷骰后会以 ktp_result 回执告知你结果。
注意：rule 填当前战役的规则系统 key（coc7 / dnd5e / bloodmage / custom），不要照抄本示例的值；expr 与 target 按该体系给出（d20 体系如 expr: d20+3、target: 12 为难度等级；coc7 体系如 expr: d100、target: 55 为技能值）。

4) 备忘块（你的暗线笔记，玩家不可见，每轮回注给你）：
\`\`\`ktp_memo
notes:
  - target: 老汤姆
    content: 他其实认识凶手，打算明晚去码头销赃
    reveal_when: 玩家拿到码头货运单
\`\`\``;

/** 注入模式：full=11 层全量；light=简版指令+状态快照+回执+近期对话（首轮全量在 Kimi 对话内仍可见，不必每轮重发） */
export type AssembleMode = 'full' | 'light';

export interface AssembleOptions {
  charBudget?: number; // 总字符预算，默认 12000
  recentFloors?: number; // 近 N 楼原文，默认 20
  replyLength?: string; // 期望回复长度提示（如 "300~600 字"）
  pendingResults?: CheckResult[]; // 待注入的判定结果回执
  pendingActions?: string[]; // 待注入的前端行动记录（无掷骰的施法等）
  rollFn?: () => number; // 世界书概率掷骰（0~1），测试可注入
  mode?: AssembleMode; // 注入模式，默认 full
}

/** 轻量模式的简版输出指令（完整 YAML 样例首轮已注入，此处只提醒纪律，不重复样例） */
export const LIGHT_OUTPUT_REMINDER =
  '本对话首轮已注入主持人准则、世界书与人物卡全档，继续遵守，不要遗忘。' +
  '回复 = 故事正文 + 末尾 KTP 协议块（围栏代码块 + YAML，只写变化量，仅在有变化时输出），' +
  '四种块：ktp_scene 场景 / ktp_state 状态 / ktp_roll 判定请求 / ktp_memo 备忘。' +
  '协议块【必须】用围栏代码块包裹（```ktp_state 等），裸写的 YAML 前端无法识别，会导致状态丢失。' +
  '凡涉随机必须输出 ktp_roll，严禁在正文虚构骰点或判定结果；正文中绝不提及协议与看板的存在。' +
  'ktp_state 的 ops 必须是 YAML 列表，每项含 op/path/value/reason 四字段（reason 必填），勿写成单对象、勿用 operations: 代替；op 只能填 set / add / remove 三个词，禁止 replace / update / delete 等 JSON-Patch 词汇。' +
  '判定请求只能用 ktp_roll 块给出，且必须写明 label（含技能名）与 target（难度），严禁在正文以散文要求玩家掷骰。' +
  '状态路径必须是点分格式：物品 add pc.inventory（value 写 {name: 物品名, note: 来源}）、资源 pc.hp/pc.mp/pc.be/pc.san、npc.<名字>.affection、quest.<名字>.status；禁止 /inventory/items 这类斜杠路径。';

export interface AssembleSection {
  name: string;
  chars: number;
}

export interface AssembleResult {
  text: string;
  sections: AssembleSection[];
  worldbookHits: string[]; // 本轮命中的世界书条目名（供"本轮回忆"展示）
}

const RULE_LABEL: Record<string, string> = {
  coc7: 'COC 7版',
  dnd5e: 'DND 5e',
  bloodmage: '血族法师（私人房规）',
  custom: '自定义规则',
};

function msgText(m: ChatMessage): string {
  if (m.swipes && m.swipes.length > 0) return m.swipes[m.swipeIndex ?? 0] ?? m.content;
  return m.content;
}

function matchKeyword(text: string, kw: string): boolean {
  if (!kw) return false;
  // 支持 /regex/ 写法，其余按子串
  if (kw.length > 2 && kw.startsWith('/') && kw.endsWith('/')) {
    try {
      return new RegExp(kw.slice(1, -1)).test(text);
    } catch {
      return text.includes(kw);
    }
  }
  return text.includes(kw);
}

/** 世界书命中判定：常驻必含；关键词条目在窗口文本命中主关键词（+次要关键词与逻辑）后按 probability 掷 */
function selectWorldbook(
  entries: WorldbookEntry[],
  windowText: string,
  rollFn: () => number,
): { selected: WorldbookEntry[]; hits: string[] } {
  const selected: WorldbookEntry[] = [];
  const hits: string[] = [];
  for (const e of entries) {
    if (!e.enabled) continue;
    if (e.trigger === 'constant') {
      selected.push(e);
      continue;
    }
    if (e.trigger !== 'keyword') continue; // semantic 为 v3，跳过
    const mainHit = e.keywords.some((kw) => matchKeyword(windowText, kw));
    if (!mainHit) continue;
    const secondary = e.secondaryKeywords ?? [];
    if (secondary.length > 0 && !secondary.every((kw) => matchKeyword(windowText, kw))) continue;
    const prob = e.probability > 0 ? e.probability : 100;
    if (rollFn() * 100 >= prob) continue;
    selected.push(e);
    hits.push(e.name);
  }
  selected.sort((a, b) => b.priority - a.priority);
  return { selected, hits };
}

function npcCard(npc: NPC, full: boolean): string {
  const p = npc.publicInfo;
  const lines = [
    `【${npc.name}】${npc.alive ? '' : '（已死亡）'}`,
    `外貌：${p.appearance || '—'}；性格：${p.personality || '—'}` +
      (p.occupation ? `；职业：${p.occupation}` : '') +
      (p.location ? `；所在地：${p.location}` : ''),
  ];
  if (full) {
    const s = npc.secret;
    lines.push(`好感度：${npc.affection}（${npc.attitudeStage}）；当前情绪：${npc.emotion}`);
    lines.push(
      `[ST 私密] 真实动机：${s.motive || '—'}`,
      `[ST 私密] 秘密/谎言：${s.secrets.join('；') || '—'}`,
      `[ST 私密] 恐惧与底线：${s.fears.join('；') || '—'}`,
      `[ST 私密] 自己的日程打算：${s.agenda.join('；') || '—'}`,
    );
  }
  return lines.join('\n');
}

function truncate(text: string, budget: number): string {
  if (budget <= 0) return '';
  if (text.length <= budget) return text;
  return text.slice(0, Math.max(0, budget - 12)) + '\n……（已截断）';
}

const ROLE_LABEL: Record<string, string> = {
  user: '玩家',
  assistant: 'ST',
  'system-check': '判定',
  'system-diff': '系统',
};

/** 判定结果回执块（ktp_result）+ 可选前端行动记录段，注入近期对话层 */
function resultReceiptText(results: CheckResult[], actions?: string[]): string {
  const parts: string[] = [];
  if (results.length > 0) {
    const resLines = ['```ktp_result', 'checks:'];
    for (const c of results) {
      resLines.push(
        `  - label: ${c.label}`,
        `    expr: ${c.expr}`,
        `    roll: ${c.roll}`,
        ...(c.target !== undefined ? [`    target: ${c.target}`] : []),
        ...(c.level !== undefined ? [`    level: ${c.level}`] : []),
      );
    }
    resLines.push('```');
    parts.push(`[前端判定回执]\n${resLines.join('\n')}`);
  }
  if (actions && actions.length > 0) parts.push(`[前端行动记录]\n${actions.join('\n')}`);
  return parts.join('\n');
}

/** 近 N 楼原文：从最新往最旧装，直到预算耗尽 */
function recentHistoryText(chatHistory: ChatMessage[], recentN: number, budget: number): string {
  const recentMsgs = chatHistory.slice(-recentN);
  const historyLines: string[] = [];
  let remain = budget;
  for (let i = recentMsgs.length - 1; i >= 0; i--) {
    const m = recentMsgs[i];
    const line = `[第${m.floor}楼·${ROLE_LABEL[m.role] ?? m.role}] ${msgText(m)}`;
    if (line.length > remain && historyLines.length > 0) break;
    historyLines.unshift(line);
    remain -= line.length;
  }
  return historyLines.join('\n');
}

/** 当前状态快照（轻量模式 / API 场景化注入用）：场景/资源/在场 NPC/进行中任务，一行式紧凑文本 */
export function stateSnapshotText(campaign: Campaign): string {
  const sc = campaign.scene;
  const presentNpcs = Array.isArray(campaign.variables.present_npcs)
    ? (campaign.variables.present_npcs as string[])
    : [];
  const pc = campaign.pc;
  const lines: string[] = [];
  const sceneBits = [
    sc.location && `地点 ${sc.location}`,
    sc.time && `时间 ${sc.time}`,
    sc.weather && `天气 ${sc.weather}`,
    sc.mood && `氛围 ${sc.mood}`,
  ].filter(Boolean);
  if (sceneBits.length > 0) lines.push(`场景：${sceneBits.join(' · ')}`);
  if (pc.resources.length > 0) {
    lines.push(`${pc.name}：${pc.resources.map((r) => `${r.label}:${r.cur}/${r.max}`).join('、')}`);
  }
  if (presentNpcs.length > 0) lines.push(`在场 NPC：${presentNpcs.join('、')}`);
  const activeQuests = campaign.quests.filter((q) => q.status === 'active');
  if (activeQuests.length > 0) {
    lines.push(`进行中任务：${activeQuests.map((q) => `${q.name}（${q.status}）`).join('、')}`);
  }
  return lines.join('\n');
}

/* ──────── API 场景化注入的独立构建块（不影响 assemble() 输出） ──────── */

/** 常驻世界书（trigger='constant'）按 priority 排序拼接，超预算截断 */
export function constantWorldbookText(campaign: Campaign, budget = 1200): string {
  const entries = campaign.worldbook
    .filter((e) => e.enabled && e.trigger === 'constant')
    .sort((a, b) => b.priority - a.priority);
  let text = '';
  for (const e of entries) {
    const chunk = `◆ ${e.name}${e.group ? `（${e.group}）` : ''}\n${e.content}\n`;
    if (text.length > 0 && text.length + chunk.length > budget) break;
    text += chunk;
  }
  return text.trim();
}

/** 进行中任务（含里程碑勾选）+ 已获得线索 + ST 备忘录全文 + 长期记忆摘要 */
export function questMemoSummaryText(campaign: Campaign): string {
  const parts: string[] = [];
  const activeQuests = campaign.quests.filter((q) => q.status === 'active');
  const foundClues = campaign.clues.filter((c) => c.found);
  const questLines = [
    ...activeQuests.map(
      (q) =>
        `◈ [${q.type === 'main' ? '主线' : '支线'}] ${q.name}：${q.desc}` +
        (q.milestones.length > 0
          ? `（${q.milestones.map((m) => `${m.done ? '☑' : '☐'}${m.name}`).join(' ')}）`
          : ''),
    ),
    ...(foundClues.length > 0 ? [`已获得线索：${foundClues.map((c) => c.name).join('、')}`] : []),
  ];
  if (questLines.length > 0) parts.push(questLines.join('\n'));
  const memo = campaign.memos
    .map(
      (m) =>
        `· ${m.target ? `[${m.target}] ` : ''}${m.content}${m.reveal_when ? `（浮出条件：${m.reveal_when}）` : ''}`,
    )
    .join('\n');
  if (memo) parts.push(`ST 备忘录：\n${memo}`);
  if (campaign.summary) parts.push(`长期记忆：${campaign.summary}`);
  return parts.join('\n\n');
}

/** 玩家角色卡·战斗态：姓名/Lv/种族/职业 + 属性 + 技能 + 资源 + 法术 + 状态效果 + 物品 */
export function pcCombatText(campaign: Campaign): string {
  const pc = campaign.pc;
  return [
    `姓名：${pc.name}` +
      (pc.level !== undefined || pc.race || pc.className
        ? `（${[pc.level !== undefined ? `Lv.${pc.level}` : '', pc.race ?? '', pc.className ?? '']
            .filter(Boolean)
            .join(' ')}）`
        : ''),
    Object.keys(pc.attributes).length > 0 &&
      `属性：${Object.entries(pc.attributes)
        .map(([k, v]) => `${k}${v}`)
        .join('、')}`,
    Object.keys(pc.skills).length > 0 &&
      `技能：${Object.entries(pc.skills)
        .map(([k, v]) => `${k}${v}`)
        .join('、')}`,
    pc.resources.length > 0 &&
      `资源：${pc.resources.map((r) => `${r.label} ${r.cur}/${r.max}`).join('、')}`,
    pc.spells && pc.spells.length > 0 && `已知法术：${pc.spells.join('、')}`,
    pc.statusEffects.length > 0 &&
      `状态效果：${pc.statusEffects.map((s) => `${s.name}${s.remain !== undefined ? `（剩余${s.remain}轮）` : ''}`).join('、')}`,
    pc.inventory.length > 0 &&
      `物品：${pc.inventory.map((i) => `${i.name}${i.qty && i.qty > 1 ? `×${i.qty}` : ''}${i.note ? `（${i.note}）` : ''}`).join('、')}`,
  ]
    .filter(Boolean)
    .join('\n');
}

/** 在场活着的 NPC 全量卡（含 ST 私密），npcCard(n, true) 拼接 */
export function presentNpcText(campaign: Campaign): string {
  const presentNpcs = Array.isArray(campaign.variables.present_npcs)
    ? (campaign.variables.present_npcs as string[])
    : [];
  const presentSet = new Set(presentNpcs);
  return campaign.npcs
    .filter((n) => n.alive && presentSet.has(n.name))
    .map((n) => npcCard(n, true))
    .join('\n\n');
}

/** 各层 → 【层名】分段拼装 + 玩家本轮行动收尾 */
function packLayers(
  layers: { title: string; body: string }[],
  userInput: string,
): { text: string; sections: AssembleSection[] } {
  const sections: AssembleSection[] = [];
  const parts: string[] = [];
  for (const l of layers) {
    if (!l.body) {
      sections.push({ name: l.title, chars: 0 });
      continue;
    }
    const seg = `【${l.title}】\n${l.body}`;
    sections.push({ name: l.title, chars: seg.length });
    parts.push(seg);
  }
  const inputSeg = `【玩家本轮行动】\n${userInput}`;
  sections.push({ name: '玩家本轮行动', chars: inputSeg.length });
  parts.push(inputSeg);
  return { text: parts.join('\n\n'), sections };
}

/**
 * 轻量模式：简版输出指令 + 当前状态快照 + 判定回执 + 近期对话 + 玩家行动。
 * 跳过主持人准则/战役基调/世界书/NPC 卡/备忘录/长期摘要（首轮全量已在 Kimi 对话上下文内）。
 */
function assembleLight(
  campaign: Campaign,
  chatHistory: ChatMessage[],
  userInput: string,
  opts: AssembleOptions,
  budget: number,
  recentN: number,
): AssembleResult {
  const outputBody =
    LIGHT_OUTPUT_REMINDER +
    `回复长度${opts.replyLength ?? '适中（约 300~600 字）'}，第二人称叙述，结尾留给玩家行动空间。`;
  const snapshotBody = stateSnapshotText(campaign);
  const receiptBody = resultReceiptText(opts.pendingResults ?? [], opts.pendingActions);
  const fixed =
    outputBody.length + snapshotBody.length + receiptBody.length + userInput.length + 200; // 层标题与分隔开销
  const chatBody = recentHistoryText(chatHistory, recentN, Math.max(0, budget - fixed));

  const { text, sections } = packLayers(
    [
      { title: '输出指令·简版', body: outputBody },
      { title: '当前状态快照', body: snapshotBody },
      { title: '判定回执', body: receiptBody },
      { title: '近期对话', body: chatBody },
    ],
    userInput,
  );
  return { text, sections, worldbookHits: [] };
}

export function assemble(
  campaign: Campaign,
  chatHistory: ChatMessage[],
  userInput: string,
  opts: AssembleOptions = {},
): AssembleResult {
  const budget = opts.charBudget ?? 12000;
  const recentN = opts.recentFloors ?? 20;
  const rollFn = opts.rollFn ?? Math.random;

  if ((opts.mode ?? 'full') === 'light') {
    return assembleLight(campaign, chatHistory, userInput, opts, budget, recentN);
  }

  // 各层预算占比（spec.md 第 9 章），第 10 层近期对话吃余量
  const B = {
    guide: Math.floor(budget * 0.08),
    tone: Math.floor(budget * 0.04),
    worldbook: Math.floor(budget * 0.2),
    scene: Math.floor(budget * 0.04),
    pc: Math.floor(budget * 0.08),
    npc: Math.floor(budget * 0.12),
    quest: Math.floor(budget * 0.06),
    memo: Math.floor(budget * 0.08),
    summary: Math.floor(budget * 0.1),
    output: Math.floor(budget * 0.02),
  };

  /* 第 1 层：主持人准则 */
  const guideLayer = truncate(GM_GUIDELINES, Math.max(B.guide, GM_GUIDELINES.length)); // 准则不截断

  /* 第 2 层：战役基调（血族法师房规则全文追加在本层，紧随主持人准则之后，不截断） */
  const baseTone = `战役：${campaign.name}；规则系统：${RULE_LABEL[campaign.ruleSystem] ?? campaign.ruleSystem}。${campaign.tone || ''}`.trim();
  const isBloodmage = campaign.ruleSystem === 'bloodmage';
  const toneText = isBloodmage ? `${baseTone}\n${BLOODMAGE_RULES_TEXT}` : baseTone;
  const toneLayer = truncate(toneText, isBloodmage ? Math.max(B.tone, toneText.length) : B.tone);

  /* 命中判定窗口：近 4 楼 + 本次输入（R9.1） */
  const windowText =
    chatHistory.slice(-4).map(msgText).join('\n') + '\n' + userInput;

  /* 第 3 层：世界书 */
  const { selected: wbEntries, hits: worldbookHits } = selectWorldbook(
    campaign.worldbook,
    windowText,
    rollFn,
  );
  let wbText = '';
  let wbBudget = B.worldbook;
  for (const e of wbEntries) {
    const chunk = `◆ ${e.name}${e.group ? `（${e.group}）` : ''}\n${e.content}\n`;
    if (wbBudget - chunk.length < 0 && wbEntries.indexOf(e) > 0) {
      // 超预算截断低优先级条目（至少保留第一条）
      break;
    }
    wbText += chunk;
    wbBudget -= chunk.length;
  }
  const worldbookLayer = wbText.trim();

  /* 第 4 层：当前场景 */
  const sc = campaign.scene;
  const presentNpcs = Array.isArray(campaign.variables.present_npcs)
    ? (campaign.variables.present_npcs as string[])
    : [];
  const sceneLayer = truncate(
    [
      sc.location && `地点：${sc.location}`,
      sc.time && `时间：${sc.time}`,
      sc.time_of_day && `时段：${sc.time_of_day}`,
      sc.weather && `天气：${sc.weather}`,
      sc.mood && `氛围：${sc.mood}`,
      sc.lighting && `光线：${sc.lighting}`,
      presentNpcs.length > 0 && `在场 NPC：${presentNpcs.join('、')}`,
    ]
      .filter(Boolean)
      .join('；'),
    B.scene,
  );

  /* 第 5 层：玩家角色卡 */
  const pc = campaign.pc;
  const pcLayer = truncate(
    [
      `姓名：${pc.name}` +
        (pc.level !== undefined || pc.race || pc.className
          ? `（${[pc.level !== undefined ? `Lv.${pc.level}` : '', pc.race ?? '', pc.className ?? '']
              .filter(Boolean)
              .join(' ')}）`
          : ''),
      campaign.ruleSystem === 'dnd5e' &&
        pc.className &&
        (() => {
          const feats = featuresFor(pc.className, pc.level ?? 1);
          return (
            feats.length > 0 &&
            `职业特质：${feats.map((f) => `Lv${f.level} ${f.name}`).join('、')}（叙事时请尊重这些能力）`
          );
        })(),
      pc.persona && `背景/外貌：${pc.persona}`,
      pc.spells && pc.spells.length > 0 && `已知法术：${pc.spells.join('、')}`,
      Object.keys(pc.attributes).length > 0 &&
        `属性：${Object.entries(pc.attributes)
          .map(([k, v]) => `${k}${v}`)
          .join('、')}`,
      Object.keys(pc.skills).length > 0 &&
        `技能：${Object.entries(pc.skills)
          .map(([k, v]) => `${k}${v}`)
          .join('、')}`,
      pc.resources.length > 0 &&
        `资源：${pc.resources.map((r) => `${r.label} ${r.cur}/${r.max}`).join('、')}`,
      pc.inventory.length > 0 &&
        `物品：${pc.inventory.map((i) => `${i.name}${i.qty && i.qty > 1 ? `×${i.qty}` : ''}${i.note ? `（${i.note}）` : ''}`).join('、')}`,
      pc.statusEffects.length > 0 &&
        `状态效果：${pc.statusEffects.map((s) => `${s.name}${s.remain !== undefined ? `（剩余${s.remain}轮）` : ''}`).join('、')}`,
    ]
      .filter(Boolean)
      .join('\n'),
    B.pc,
  );

  /* 第 6 层：NPC 卡（在场全量含 secret + 提及简档） */
  const presentSet = new Set(presentNpcs);
  const fullNpcs = campaign.npcs.filter((n) => n.alive && presentSet.has(n.name));
  const mentioned = campaign.npcs.filter(
    (n) => n.alive && !presentSet.has(n.name) && windowText.includes(n.name),
  );
  const npcLayer = truncate(
    [
      ...fullNpcs.map((n) => npcCard(n, true)),
      ...mentioned.map((n) => npcCard(n, false)),
    ].join('\n\n'),
    B.npc,
  );

  /* 第 7 层：任务与线索 */
  const activeQuests = campaign.quests.filter((q) => q.status === 'active');
  const foundClues = campaign.clues.filter((c) => c.found);
  const questLayer = truncate(
    [
      ...activeQuests.map(
        (q) =>
          `◈ [${q.type === 'main' ? '主线' : '支线'}] ${q.name}：${q.desc}` +
          (q.milestones.length > 0
            ? `（${q.milestones.map((m) => `${m.done ? '☑' : '☐'}${m.name}`).join(' ')}）`
            : ''),
      ),
      ...(foundClues.length > 0 ? [`已获得线索：${foundClues.map((c) => c.name).join('、')}`] : []),
    ].join('\n'),
    B.quest,
  );

  /* 第 8 层：ST 备忘录全文 */
  const memoLayer = truncate(
    campaign.memos
      .map(
        (m) =>
          `· ${m.target ? `[${m.target}] ` : ''}${m.content}${m.reveal_when ? `（浮出条件：${m.reveal_when}）` : ''}`,
      )
      .join('\n'),
    B.memo,
  );

  /* 第 9 层：长期记忆摘要 */
  const summaryLayer = truncate(campaign.summary || '', B.summary);

  /* 第 11 层：输出指令 */
  const outputLayer = truncate(
    `请以「故事正文 + 末尾 KTP 协议块」的格式回复（协议块仅在对应事项有变化时输出；涉随机必须输出 ktp_roll）。回复长度${opts.replyLength ?? '适中（约 300~600 字）'}，第二人称叙述，结尾留给玩家行动空间。`,
    Math.max(B.output, 200),
  );

  /* 第 10 层：近 N 楼原文 + 判定回执（吃余量，从最旧楼层开始丢） */
  const usedSoFar =
    guideLayer.length +
    toneLayer.length +
    worldbookLayer.length +
    sceneLayer.length +
    pcLayer.length +
    npcLayer.length +
    questLayer.length +
    memoLayer.length +
    summaryLayer.length +
    outputLayer.length +
    userInput.length +
    400; // 层标题与分隔开销
  const receipt = resultReceiptText(opts.pendingResults ?? [], opts.pendingActions);
  const chatBudget = Math.max(0, budget - usedSoFar - receipt.length);
  const historyText = recentHistoryText(chatHistory, recentN, chatBudget);
  const chatLayer = [historyText, receipt].filter(Boolean).join('\n');

  /* 拼装 */
  const layers: { title: string; body: string }[] = [
    { title: '主持人准则', body: guideLayer },
    { title: '战役基调', body: toneLayer },
    { title: '世界书', body: worldbookLayer },
    { title: '当前场景', body: sceneLayer },
    { title: '玩家角色卡', body: pcLayer },
    { title: 'NPC 情报', body: npcLayer },
    { title: '任务与线索', body: questLayer },
    { title: 'ST 备忘录', body: memoLayer },
    { title: '长期记忆', body: summaryLayer },
    { title: '近期对话', body: chatLayer },
    { title: '输出指令', body: outputLayer },
  ];

  const { text, sections } = packLayers(layers, userInput);
  return { text, sections, worldbookHits };
}
