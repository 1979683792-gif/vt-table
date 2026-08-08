/**
 * API 游玩模式的消息构建（纯函数，可单测）：
 * - system：full 模式 assemble 的 11 层文本，去掉【近期对话】与【玩家本轮行动】两段；
 * - messages：近 recentFloors 楼按 user/assistant 角色映射（system-check/system-diff 灰字
 *   合并进相邻 assistant，无相邻 assistant 则跳过；OOC / 回忆行 / 摘要提醒跳过）；
 * - 末尾一条 user：当前输入（附判定回执）。
 * 消息编码前缀与 relay.ts 的 MK 保持一致（system-check 负载 / 场景分隔卡 / 回忆行 / 摘要提醒）。
 */
import {
  assemble,
  stateSnapshotText,
  constantWorldbookText,
  questMemoSummaryText,
  pcCombatText,
  presentNpcText,
  LIGHT_OUTPUT_REMINDER,
} from './assemble';
import type { AssembleOptions } from './assemble';
import { buildResultBlock } from '@/ktp/parser';
import { LEVEL_LABEL } from '@/engine/dice';
import type { Campaign, ChatMessage, CheckResult } from '@/types';
import type { CheckCardPayload } from '@/components/chat/relayStore';
import type { ContextScale } from '@/data/apiPrefs';

export interface ApiMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

/** API 注入场景：full=首轮/换对话全量；daily=日常最省；montage=附任务/备忘/长期记忆；combat=附角色卡与在场 NPC；receipt=判定回执轮 */
export type ApiInjectMode = 'full' | 'daily' | 'montage' | 'combat' | 'receipt';

export interface BuildApiMessagesOptions {
  recentFloors?: number; // 近 N 楼，默认 20
  pendingResults?: CheckResult[]; // 附在末尾 user 消息的判定回执
  pendingActions?: string[]; // 附在末尾 user 消息的前端行动记录（无掷骰的施法等）
  charBudget?: number; // system 注入文本的字符预算（assemble full）
  replyLength?: string; // 期望回复长度提示
  mode?: ApiInjectMode; // 注入场景，默认 'full'（保持旧语义）
  conversationStartFloor?: number; // 新对话起点楼层（提供时历史从此切片）
  contextScale?: ContextScale; // 历史字符预算缩放，默认 'standard'
}

/** 各注入场景的历史对话字符预算（standard 档；contextScale 系数乘在其上） */
export const HISTORY_CHAR_BUDGET: Record<ApiInjectMode, number> = {
  full: 8000,
  montage: 6000,
  combat: 5000,
  daily: 4500,
  receipt: 2500,
};

const CONTEXT_SCALE_FACTOR: Record<ContextScale, number> = { saver: 0.6, standard: 1, roomy: 1.5 };

/** 单条历史消息超此长度做中段截断（保留头尾） */
const SINGLE_MSG_LIMIT = 1500;
const TRUNC_HEAD = 700;
const TRUNC_TAIL = 700;
const TRUNC_MARK = '\n……（中段略）……\n';

/** 超长单条消息中段截断：头 ~700 字 + 截断标记 + 尾 ~700 字 */
export function truncateMiddle(content: string): string {
  if (content.length <= SINGLE_MSG_LIMIT) return content;
  return content.slice(0, TRUNC_HEAD) + TRUNC_MARK + content.slice(-TRUNC_TAIL);
}

/* 与 relay.ts MK 一致的消息负载前缀 */
const MK_CHECK = '::vt-check::';
const MK_SCENE = '::vt-scene::';
const MK_RECALL = '::vt-recall::';
const MK_SUMMARY = '::vt-summary::';
const OOC_PREFIX = '[OOC]';

/** 判定回执文本（注入末尾 user 消息）：ktp_result 块 + 可选前端行动记录段 */
export function buildResultReceipt(results: CheckResult[], actions?: string[]): string {
  const parts: string[] = [];
  if (results.length > 0) parts.push(`[前端判定回执]\n${buildResultBlock(results)}`);
  if (actions && actions.length > 0) parts.push(`[前端行动记录]\n${actions.join('\n')}`);
  return parts.join('\n');
}

function swipeText(m: ChatMessage): string {
  if (m.swipes && m.swipes.length > 0) return m.swipes[m.swipeIndex ?? 0] ?? m.content;
  return m.content;
}

/** 把一条聊天消息翻译为 API 历史片段；返回 null 表示跳过（导出供摘要流程复用） */
export function decodeMessage(m: ChatMessage): { role: 'user' | 'assistant'; content: string } | { role: 'gray'; content: string } | null {
  const text = swipeText(m);
  if (m.role === 'user' && m.content.startsWith(OOC_PREFIX)) return null;
  if (m.content.startsWith(MK_RECALL) || m.content.startsWith(MK_SUMMARY)) return null;
  if (m.content.startsWith(MK_CHECK)) {
    try {
      const p = JSON.parse(m.content.slice(MK_CHECK.length)) as CheckCardPayload;
      const level = p.level ? LEVEL_LABEL[p.level] : '无判定';
      const line =
        p.mode === 'hidden'
          ? `暗骰「${p.label}」（结果对玩家保密）`
          : `判定「${p.label}」：${p.expr}=${p.total}${p.target !== undefined ? ` vs ${p.target}` : ''} → ${level}`;
      return { role: 'gray', content: line };
    } catch {
      return { role: 'gray', content: '一次判定。' };
    }
  }
  if (text.startsWith(MK_SCENE) || m.content.startsWith(MK_SCENE)) {
    const raw = m.content.startsWith(MK_SCENE) ? m.content : text;
    const nl = raw.indexOf('\n');
    const divider = nl === -1 ? raw.slice(MK_SCENE.length) : raw.slice(MK_SCENE.length, nl);
    const body = nl === -1 ? '' : raw.slice(nl + 1);
    return { role: 'assistant', content: `场景转换：${divider}\n${body}`.trim() };
  }
  if (m.role === 'system-check' || m.role === 'system-diff') return { role: 'gray', content: text };
  return { role: m.role, content: text };
}

/** full 注入文本去掉末尾的【近期对话】与【玩家本轮行动】段 */
export function buildApiSystemText(campaign: Campaign, opts?: AssembleOptions): string {
  const result = assemble(campaign, [], '', { ...opts, mode: 'full', pendingResults: [], pendingActions: [] });
  return result.text
    .replace(/\n\n【玩家本轮行动】[\s\S]*$/, '')
    .replace(/\n\n【近期对话】[\s\S]*$/, '')
    .trim();
}

/** 判定回执轮的专用短提醒 */
export const RECEIPT_REMINDER =
  '你已收到前端判定回执（ktp_result）。严格按回执结果叙述后果，不得软化大失败的后果；' +
  '协议纪律不变：故事正文 + 围栏 KTP 协议块（仅写变化量）。';

/** 按注入场景构建 system 文本（省 token：非 full 场景只带紧凑快照与场景化补充） */
export function buildApiSystemByMode(
  campaign: Campaign,
  mode: ApiInjectMode,
  opts?: AssembleOptions,
): string {
  if (mode === 'full') return buildApiSystemText(campaign, opts);

  const snapshot = stateSnapshotText(campaign);
  const snapshotSeg = snapshot ? `【当前状态快照】\n${snapshot}` : '';

  if (mode === 'receipt') {
    return [RECEIPT_REMINDER, snapshotSeg].filter(Boolean).join('\n\n');
  }

  const replyLen = opts?.replyLength ?? '适中（约 300~600 字）';
  const parts = [
    `${LIGHT_OUTPUT_REMINDER}回复长度${replyLen}，第二人称叙述，结尾留给玩家行动空间。`,
    snapshotSeg,
  ];
  const wb = constantWorldbookText(campaign);
  if (wb) parts.push(`【常驻世界书】\n${wb}`);

  // L2 章节摘要（长期记忆，动态替换）：daily / combat 常驻注入，montage 经 questMemoSummaryText 已含
  if (mode === 'daily' || mode === 'combat') {
    const summary = campaign.summary.trim();
    if (summary) parts.push(`【长期记忆】\n${summary.slice(0, 900)}`);
  }

  if (mode === 'montage') {
    const qms = questMemoSummaryText(campaign);
    if (qms) parts.push(`【任务·备忘·长期记忆】\n${qms}`);
  } else if (mode === 'combat') {
    const pc = pcCombatText(campaign);
    if (pc) parts.push(`【玩家角色卡·战斗态】\n${pc}`);
    const npcs = presentNpcText(campaign);
    if (npcs) parts.push(`【在场 NPC】\n${npcs}`);
  }
  return parts.filter(Boolean).join('\n\n');
}

export function buildApiMessages(
  campaign: Campaign,
  chatMessages: ChatMessage[],
  input: string,
  opts: BuildApiMessagesOptions = {},
): ApiMessage[] {
  const mode = opts.mode ?? 'full';
  const systemText = buildApiSystemByMode(campaign, mode, {
    charBudget: opts.charBudget,
    replyLength: opts.replyLength,
  });
  const out: ApiMessage[] = [{ role: 'system', content: systemText }];

  const pushMerge = (role: 'user' | 'assistant', content: string) => {
    if (!content.trim()) return;
    const last = out[out.length - 1];
    if (last && last.role === role) last.content += `\n\n${content}`;
    else out.push({ role, content });
  };

  // receipt 轮历史 capped at 10 楼；提供 conversationStartFloor 时先按对话起点切片
  const recentN =
    mode === 'receipt' ? Math.min(opts.recentFloors ?? 20, 10) : (opts.recentFloors ?? 20);
  const pool =
    typeof opts.conversationStartFloor === 'number'
      ? chatMessages.filter((m) => m.floor >= opts.conversationStartFloor!)
      : chatMessages;
  const recent = pool.slice(-recentN);

  // 逐条解码 + 单条中段截断
  const decoded: { role: 'user' | 'assistant' | 'gray'; content: string }[] = [];
  for (const m of recent) {
    const d = decodeMessage(m);
    if (!d) continue;
    decoded.push({ role: d.role, content: truncateMiddle(d.content) });
  }

  // 历史字符预算：从最新往最旧装填，超预算即停（但至少保留最新 2 条 user/assistant 内容）
  const budget = Math.floor(
    HISTORY_CHAR_BUDGET[mode] * CONTEXT_SCALE_FACTOR[opts.contextScale ?? 'standard'],
  );
  let used = 0;
  let keepFrom = 0;
  let keptMain = 0;
  for (let i = decoded.length - 1; i >= 0; i--) {
    const d = decoded[i];
    if (used + d.content.length > budget && keptMain >= 2) {
      keepFrom = i + 1;
      break;
    }
    used += d.content.length;
    if (d.role !== 'gray') keptMain++;
  }

  for (const d of decoded.slice(keepFrom)) {
    if (d.role === 'gray') {
      // 灰字（判定/系统提示）合并进相邻 assistant，无相邻 assistant 则跳过
      const last = out[out.length - 1];
      if (last?.role === 'assistant') last.content += `\n\n${d.content}`;
      continue;
    }
    pushMerge(d.role, d.content);
  }

  let userContent = input.trim();
  const receipt = buildResultReceipt(opts.pendingResults ?? [], opts.pendingActions);
  if (receipt) {
    userContent = (userContent ? `${userContent}\n\n` : '') + receipt;
  }
  pushMerge('user', userContent);
  return out;
}
