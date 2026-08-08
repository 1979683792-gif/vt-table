/**
 * relay：「联动粘贴模式」主循环粘合层（relay.md §2 / spec 7.1）。
 * 纯逻辑，不含组件。ChatFlow 与 InputArea 共用。
 *
 * 消息 content 编码约定（chatStore 不可改，派生消息负载用前缀标记）：
 *  - system-check：`::vt-check::` + JSON(CheckCardPayload)
 *  - assistant 内嵌场景分隔卡：content 以 `::vt-scene::` + 分隔文本 + `\n` 开头（随 swipe 分支走）
 *  - 本轮回忆行：`::vt-recall::` + JSON({ hits: string[] })
 *  - 摘要更新提醒：`::vt-summary::`
 */
import { parseKtpBlocks } from '@/ktp/parser';
import type { ParseResult } from '@/ktp/parser';
import { assemble } from '@/prompt/assemble';
import type { AssembleMode } from '@/prompt/assemble';
import { buildApiMessages, buildResultReceipt, decodeMessage } from '@/prompt/apiMessages';
import type { ApiInjectMode } from '@/prompt/apiMessages';
import { buildSummaryRequest, validateSummary } from '@/prompt/summaryPrompt';
import { callChatCompletion } from '@/utils/apiClient';
import { useApiPrefs } from '@/data/apiPrefs';
import type { KtpScene } from '@/ktp/schema';
import { LEVEL_LABEL, effectiveAdjudicationRule } from '@/engine/dice';
import type { ChatMessage, CheckResult } from '@/types';
import { useChatStore } from '@/stores/chatStore';
import { useCampaignStore } from '@/stores/campaignStore';
import { useDiceStore } from '@/stores/diceStore';
import { useUiStore } from '@/stores/uiStore';
import { useScenePrefs } from '@/data/scenePrefs';
import { useRelayStore } from './relayStore';
import type { CheckCardPayload } from './relayStore';

export const MK = {
  check: '::vt-check::',
  scene: '::vt-scene::',
  recall: '::vt-recall::',
  summary: '::vt-summary::',
} as const;

const OOC_PREFIX = '[OOC]';

/* ────────────────────────── 工具 ────────────────────────── */

/** 复制到剪贴板（navigator.clipboard，fallback textarea） */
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
      ta.focus();
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
}

function appendSys(content: string) {
  return useChatStore.getState().append({ role: 'system-diff', content });
}

/**
 * 结算施法/异能点击时入队的资源扣减（发送给主持人成功后调用）：
 * 应用 pendingStateOps → 灰字 diffs → 清空队列。队列空时无操作。
 */
function flushPendingStateOps(): void {
  const relay = useRelayStore.getState();
  const ops = relay.pendingStateOps;
  if (ops.length === 0) return;
  const diffs = useCampaignStore.getState().applyState(ops);
  for (const d of diffs) appendSys(d.text);
  useRelayStore.getState().clearPendingStateOps();
}

function lastAssistant(): ChatMessage | undefined {
  const msgs = useChatStore.getState().messages;
  for (let i = msgs.length - 1; i >= 0; i--) if (msgs[i].role === 'assistant') return msgs[i];
  return undefined;
}

/** 场景块 → 分隔卡文本（仅地点/时间/时段变化时产生） */
function sceneDividerText(block: KtpScene): string | null {
  const cur = useCampaignStore.getState().campaign?.scene;
  if (!cur) return null;
  const locChanged = !!block.location && block.location !== cur.location;
  const timeChanged =
    (!!block.time && block.time !== cur.time) ||
    (!!block.time_of_day && block.time_of_day !== cur.time_of_day);
  if (!locChanged && !timeChanged) return null;
  const timePart = block.time ?? block.time_of_day ?? '';
  const parts = [timePart, block.location ?? ''].filter((s) => !!s);
  if (parts.length === 0) return null;
  return `—— ${parts.join('，')} ——`;
}

/** 组装修史：剔除 OOC / 派生提示消息，把编码负载翻成可读行 */
export function transformForAssemble(msgs: ChatMessage[]): ChatMessage[] {
  const out: ChatMessage[] = [];
  for (const m of msgs) {
    if (m.role === 'user' && m.content.startsWith(OOC_PREFIX)) continue;
    if (m.content.startsWith(MK.recall) || m.content.startsWith(MK.summary)) continue;
    if (m.content.startsWith(MK.check)) {
      try {
        const p = JSON.parse(m.content.slice(MK.check.length)) as CheckCardPayload;
        const level = p.level ? LEVEL_LABEL[p.level] : '无判定';
        const line =
          p.mode === 'hidden'
            ? `暗骰「${p.label}」（结果对玩家保密）`
            : `判定「${p.label}」：${p.expr}=${p.total}${p.target !== undefined ? ` vs ${p.target}` : ''} → ${level}`;
        out.push({ ...m, content: line });
      } catch {
        out.push({ ...m, content: '一次判定。' });
      }
      continue;
    }
    if (m.content.startsWith(MK.scene)) {
      const nl = m.content.indexOf('\n');
      const divider = nl === -1 ? m.content.slice(MK.scene.length) : m.content.slice(MK.scene.length, nl);
      const body = nl === -1 ? '' : m.content.slice(nl + 1);
      out.push({ ...m, content: `场景转换：${divider}\n${body}`.trim() });
      continue;
    }
    out.push(m);
  }
  return out;
}

/* ────────────────────────── 发送（组装 → 复制） ────────────────────────── */

/**
 * 本轮注入模式判定（纯函数）：campaign.variables.sendsSinceConvStart 为 0/缺省 → full；
 * ≥1（首轮全量已在 Kimi 对话上下文内）→ light。
 */
export function decideSendMode(sendsSinceConvStart: unknown): AssembleMode {
  return typeof sendsSinceConvStart === 'number' && sendsSinceConvStart >= 1 ? 'light' : 'full';
}

/** 发送后递增 sendsSinceConvStart 与 roundsSinceSummary 计数（走 campaignStore 持久化） */
function bumpSendsSinceConvStart() {
  const cur = useCampaignStore.getState().campaign;
  if (!cur) return;
  const n =
    typeof cur.variables.sendsSinceConvStart === 'number' ? cur.variables.sendsSinceConvStart : 0;
  const r =
    typeof cur.variables.roundsSinceSummary === 'number' ? cur.variables.roundsSinceSummary : 0;
  const next = structuredClone(cur);
  next.variables = {
    ...next.variables,
    sendsSinceConvStart: n + 1,
    roundsSinceSummary: r + 1,
  };
  void useCampaignStore.getState().save(next);
}

/** 玩家输入 → append user → assemble → 复制 → 常驻浮条。返回 false 表示无战役。 */
export async function sendPlayerInput(
  input: string,
  opts?: { mode?: AssembleMode },
): Promise<boolean> {
  const text = input.trim();
  if (!text) return true;
  const campaign = useCampaignStore.getState().campaign;
  if (!campaign) return false;

  if (text.startsWith('/')) {
    execSlash(text);
    return true;
  }

  const chat = useChatStore.getState();
  const historyBefore = transformForAssemble(chat.messages);
  chat.append({ role: 'user', content: text });

  const relay = useRelayStore.getState();
  const ui = useUiStore.getState();
  const mode = opts?.mode ?? decideSendMode(campaign.variables.sendsSinceConvStart);

  const result = assemble(campaign, historyBefore, text, {
    pendingResults: relay.pendingResults,
    pendingActions: relay.pendingActions,
    recentFloors: ui.recentFloors,
    replyLength: ui.replyLength,
    charBudget: useScenePrefs.getState().charBudget,
    mode,
  });

  // /recall 强制注入：assemble 无此参数，在组装文本后追加召回段
  let promptText = result.text;
  const forcedNames = relay.forcedRecall;
  if (forcedNames.length > 0) {
    const entries = campaign.worldbook.filter((e) => forcedNames.includes(e.name));
    if (entries.length > 0) {
      promptText +=
        '\n\n【强制召回·世界书】\n' +
        entries.map((e) => `◆ ${e.name}${e.group ? `（${e.group}）` : ''}\n${e.content}`).join('\n');
    }
  }

  const ok = await copyText(promptText);
  flushPendingStateOps(); // 提示词已复制完成 → 结算点击施法/异能时入队的资源扣减
  const hits = Array.from(new Set([...result.worldbookHits, ...forcedNames]));
  relay.setOutbox({ text: promptText, chars: promptText.length, worldbookHits: hits, at: Date.now() });
  relay.setPendingResults([]);
  relay.clearPendingActions();
  relay.clearForcedRecall();
  relay.setAwaitingReply(true);
  bumpSendsSinceConvStart();
  if (!ok) appendSys('剪贴板写入失败，请手动全选复制浮条中的提示词。');
  return true;
}

/* ────────────────────────── API 游玩模式（外接 OpenAI 兼容 API） ────────────────────────── */

/**
 * API 注入场景判定：sendsSinceConvStart 为 0/缺省（首轮/换对话）→ 'full'；
 * 手动覆盖 sendModeOverride==='full'（全量单次）→ 'full'；否则按 uiStore.scenePhase。
 */
export function decideApiInjectMode(): ApiInjectMode {
  const campaign = useCampaignStore.getState().campaign;
  const n = campaign?.variables.sendsSinceConvStart;
  if (typeof n !== 'number' || n < 1) return 'full';
  if (useRelayStore.getState().sendModeOverride === 'full') return 'full';
  return useUiStore.getState().scenePhase;
}

/** 读 campaign.variables.conversationStartFloor（number 才返回） */
function convStartFloor(): number | undefined {
  const v = useCampaignStore.getState().campaign?.variables.conversationStartFloor;
  return typeof v === 'number' ? v : undefined;
}

/** 统计 messages 总字符数（注入量估算） */
function messagesChars(messages: { content: string }[]): number {
  return messages.reduce((n, m) => n + m.content.length, 0);
}

/* ── 自动摘要（L2 章节摘要层，仅 API 模式；需求文档 §4） ── */

/** 读 campaign.variables 中的数值键（非 number 返回 undefined） */
function varNumber(key: string): number | undefined {
  const v = useCampaignStore.getState().campaign?.variables[key];
  return typeof v === 'number' ? v : undefined;
}

/** 当前对话段内 user/assistant 历史（floor >= conversationStartFloor）解码为可读行 */
function historyTextSinceConvStart(): { text: string; rounds: number } {
  const floor = convStartFloor();
  const msgs = useChatStore
    .getState()
    .messages.filter((m) => (m.role === 'user' || m.role === 'assistant') && (floor === undefined || m.floor >= floor));
  const lines: string[] = [];
  let userTurns = 0;
  for (const m of msgs) {
    const d = decodeMessage(m);
    if (!d || d.role === 'gray') continue;
    if (d.role === 'user') userTurns++;
    lines.push(`[第${m.floor}楼·${d.role === 'user' ? '玩家' : 'ST'}] ${d.content}`);
  }
  return { text: lines.join('\n'), rounds: userTurns };
}

/**
 * 自动摘要：构建摘要请求（思考关闭、maxTokens 2000）→ 校验补遗 → 写入长期记忆 →
 * 历史清理（conversationStartFloor 推进到最近 2 轮/4 条 user+assistant 的最小 floor）。
 * manual=true 时不受 autoSummary 开关限制（历史太短则提示并返回 false）。
 * 失败不阻断发送：灰字中文报错，按原上下文继续。返回是否成功整理。
 */
export async function performAutoSummary(manual?: boolean): Promise<boolean> {
  const prefs = useApiPrefs.getState();
  if (!prefs.enabled) return false;
  const campaign = useCampaignStore.getState().campaign;
  if (!campaign) return false;
  const relay = useRelayStore.getState();
  if (relay.summarizing) return false;
  if (!prefs.autoSummary && !manual) return false;

  const { text: historyText, rounds } = historyTextSinceConvStart();
  if (rounds < 2) {
    if (manual) appendSys('剧情还太短，无需整理。');
    return false;
  }

  relay.setSummarizing(true);
  try {
    const raw = await callChatCompletion(
      { ...prefs, thinking: 'disabled' },
      buildSummaryRequest(campaign, historyText),
      { maxTokens: 2000 },
    );
    const { text } = validateSummary(raw, campaign);
    const campaignStore = useCampaignStore.getState();
    campaignStore.applySummary(text);

    // 清理历史：仅保留最近 2 轮（最后 4 条 user/assistant）作为衔接缓冲
    const mainMsgs = useChatStore
      .getState()
      .messages.filter((m) => m.role === 'user' || m.role === 'assistant');
    const keep = mainMsgs.slice(-4);
    const cur = useCampaignStore.getState().campaign ?? campaign;
    const next = structuredClone(cur);
    if (keep.length > 0) {
      next.variables = {
        ...next.variables,
        conversationStartFloor: Math.min(...keep.map((m) => m.floor)),
      };
    }
    const summaryCount =
      (typeof cur.variables.summaryCount === 'number' ? cur.variables.summaryCount : 0) + 1;
    next.variables = { ...next.variables, roundsSinceSummary: 0, summaryCount };
    void campaignStore.save(next);

    useRelayStore.getState().recordApiStats('summary', historyText.length);
    appendSys(`剧情档案已整理（第 ${summaryCount} 次），长期记忆已更新，历史已精简。`);
    return true;
  } catch (e) {
    appendSys(
      `剧情整理失败：${e instanceof Error ? e.message : String(e)}，将按原上下文继续。`,
    );
    return false;
  } finally {
    useRelayStore.getState().setSummarizing(false);
  }
}

/** 自动摘要触发判定（需求 §4.1 组合规则：轮次/token 任一即触发） */
export function shouldAutoSummary(): boolean {
  const prefs = useApiPrefs.getState();
  if (!prefs.enabled || !prefs.autoSummary) return false;
  const rounds = varNumber('roundsSinceSummary') ?? 0;
  if (rounds >= prefs.summaryRoundLimit) return true;
  const est = useRelayStore.getState().lastApiStats?.estTokens ?? 0;
  return est >= prefs.summaryTokenLimit;
}

/**
 * API 模式发送主流程：append user → buildApiMessages（场景化注入）→ 调 API → handleAiReply。
 * 明骰 ktp_roll 不再自动掷骰连发——生成 pending 判定卡等用户点击，点击后结果片段预填
 * 输入框（resolvePendingCheck），由玩家补充描述后发送，回执随消息注入。
 * 失败返回 false（调用方保留输入框原文）。
 */
export async function sendPlayerInputViaApi(input: string): Promise<boolean> {
  const text = input.trim();
  if (!text) return true;
  const campaign = useCampaignStore.getState().campaign;
  if (!campaign) return false;

  if (text.startsWith('/')) {
    execSlash(text);
    return true;
  }

  const chat = useChatStore.getState();
  const relay = useRelayStore.getState();
  const historyBefore = chat.messages;
  chat.append({ role: 'user', content: text });

  // 自动摘要：轮次/token 任一达阈，先整理剧情、精简历史，再按新上下文发送
  if (shouldAutoSummary()) await performAutoSummary();

  relay.setApiLoading(true);
  try {
    // 上一轮遗留的判定回执与行动记录（如手动 /roll、必定成功类施法）随本轮注入，注入后即消费
    const pending = relay.pendingResults;
    const pendingActs = relay.pendingActions;
    relay.setPendingResults([]);
    relay.clearPendingActions();
    const ui = useUiStore.getState();
    const fresh = useCampaignStore.getState().campaign ?? campaign;
    const mode = decideApiInjectMode();
    const messages = buildApiMessages(fresh, historyBefore, text, {
      recentFloors: ui.recentFloors,
      replyLength: ui.replyLength,
      charBudget: useScenePrefs.getState().charBudget,
      pendingResults: pending,
      pendingActions: pendingActs,
      mode,
      conversationStartFloor: convStartFloor(),
      contextScale: useApiPrefs.getState().contextScale,
    });
    const chars = messagesChars(messages);
    // 长剧情 + KTP 协议块需要充足输出额度；DeepSeek 思考模式的思维链也计入 max_tokens
    const raw = await callChatCompletion(useApiPrefs.getState(), messages, { maxTokens: 8192 });
    flushPendingStateOps(); // 发送成功 → 结算入队的资源扣减（发送失败则保留队列下次再扣）
    await handleAiReply(raw);
    bumpSendsSinceConvStart();
    const relayNow = useRelayStore.getState();
    relayNow.recordApiStats(mode, chars);
    if (relayNow.sendModeOverride === 'full') relayNow.setSendModeOverride(null); // 全量单次：发送后复位
    return true;
  } catch (e) {
    appendSys(
      `API 调用失败：${e instanceof Error ? e.message : String(e)}\n你的输入已保留在输入框，可修正后重试。`,
    );
    return false;
  } finally {
    useRelayStore.getState().setApiLoading(false);
  }
}

/**
 * 判定回执轮（API 模式）：把 pendingResults 以 ktp_result 回执发给模型拿后续叙述。
 * 守卫：无战役 / 未启用 API / apiLoading 中 → 跳过（回执留待下次携带）。
 * 不再有自动连发：新回复若再含明骰 → 又成为 pending 卡等用户点击。
 */
export async function sendCheckReceiptViaApi(): Promise<void> {
  const campaign = useCampaignStore.getState().campaign;
  if (!campaign || !useApiPrefs.getState().enabled) return;
  const relay = useRelayStore.getState();
  if (relay.apiLoading) return;
  const results = relay.pendingResults;
  const actions = relay.pendingActions;
  if (results.length === 0 && actions.length === 0) return;
  relay.setPendingResults([]);
  relay.clearPendingActions();

  relay.setApiLoading(true);
  try {
    const ui = useUiStore.getState();
    const fresh = useCampaignStore.getState().campaign ?? campaign;
    const messages = buildApiMessages(fresh, useChatStore.getState().messages, buildResultReceipt(results, actions), {
      recentFloors: ui.recentFloors,
      replyLength: ui.replyLength,
      charBudget: useScenePrefs.getState().charBudget,
      mode: 'receipt',
      conversationStartFloor: convStartFloor(),
      contextScale: useApiPrefs.getState().contextScale,
    });
    const chars = messagesChars(messages);
    const raw = await callChatCompletion(useApiPrefs.getState(), messages, { maxTokens: 8192 });
    await handleAiReply(raw);
    useRelayStore.getState().recordApiStats('receipt', chars);
  } catch (e) {
    appendSys(`API 回执发送失败：${e instanceof Error ? e.message : String(e)}\n判定回执将随下一次发送自动带上。`);
    // 回执放回 pendingResults/pendingActions（保留期间可能新增的其他回执）
    const now = useRelayStore.getState();
    now.setPendingResults([...results, ...now.pendingResults]);
    useRelayStore.setState({ pendingActions: [...actions, ...useRelayStore.getState().pendingActions] });
  } finally {
    useRelayStore.getState().setApiLoading(false);
  }
}

/* ────────────────────────── 粘回回复（主循环） ────────────────────────── */

/** applyDerived 的产出（应用与发消息两阶段分离，保证 assistant 楼先于派生消息） */
interface DerivedOutcome {
  diffTexts: string[];
  summaryApplied: boolean;
  payloads: CheckCardPayload[];
  results: CheckResult[];
  divider: string | null;
  /** ktp_state 失败 op 的纠错提示（经 pendingActions 回注给 AI，形成自我纠正闭环） */
  failedNotices: string[];
}

/** 应用解析结果中的派生块（state/scene/memo/summary/roll），只改状态、不发消息 */
function applyDerived(
  parsed: ParseResult,
  opts: { knownChecks?: CheckCardPayload[]; embedSceneDivider: boolean },
): DerivedOutcome {
  const campaignStore = useCampaignStore.getState();
  const dice = useDiceStore.getState();

  const out: DerivedOutcome = {
    diffTexts: [],
    summaryApplied: false,
    payloads: [],
    results: [],
    divider: null,
    failedNotices: [],
  };

  for (const block of parsed.blocks) {
    switch (block.kind) {
      case 'ktp_state': {
        const diffs = campaignStore.applyState(block.data.ops);
        if (diffs.length > 0) {
          out.diffTexts.push(diffs.map((d) => (d.ok ? d.text : `（未生效）${d.text}`)).join('\n'));
        }
        // 失败 op → 纠错提示回注 AI（附原始 path 与错误，指导改用点分路径重发）
        diffs.forEach((d, i) => {
          if (d.ok) return;
          const op = block.data.ops[i];
          const err = d.text.includes('：') ? d.text.slice(d.text.indexOf('：') + 1) : d.text;
          out.failedNotices.push(
            `状态变更未生效：${op?.path ?? '?'}（${err}），请改用点分路径（物品：pc.inventory，资源：pc.hp/pc.mp/pc.be）重发该变更`,
          );
        });
        break;
      }
      case 'ktp_scene': {
        if (opts.embedSceneDivider) {
          const d = sceneDividerText(block.data);
          if (d) out.divider = d;
        }
        campaignStore.applyScene(block.data);
        break;
      }
      case 'ktp_memo':
        campaignStore.applyMemo(block.data.notes);
        break;
      case 'ktp_summary':
        campaignStore.applySummary(block.data.summary);
        out.summaryApplied = true;
        break;
      default:
        break; // ktp_roll 在下面统一处理；ktp_init 由开局向导消费
    }
  }

  /* ktp_roll 逐条处理 → 判定卡负载 → 回执（明骰 pending 等用户点击，暗骰立即掷） */
  const rollBlocks = parsed.blocks.filter((b) => b.kind === 'ktp_roll');
  let checkIdx = 0;
  for (const rb of rollBlocks) {
    if (rb.kind !== 'ktp_roll') continue;
    for (const c of rb.data.checks) {
      let payload: CheckCardPayload;
      const known = opts.knownChecks?.[checkIdx];
      if (known) {
        payload = known; // 分支重放：复用原结果（含 pending 卡原样复用），不重掷
      } else if (c.mode === 'open') {
        // 明骰由用户自己点击决定：先挂 pending 判定卡，点击后经 resolvePendingCheck 掷骰
        payload = {
          logId: '',
          label: c.label,
          expr: c.expr,
          rolls: [],
          kept: [],
          total: 0,
          target: c.target,
          mode: 'open',
          pending: true,
          rule: c.rule,
        };
      } else {
        const { entry, outcome, check } = dice.execute({
          label: c.label,
          expr: c.expr,
          // 战役规则权威：块内 rule 仅兜底（AI 可能照抄示例写错体系）
          rule: effectiveAdjudicationRule(campaignStore.campaign?.ruleSystem, c.rule),
          target: c.target,
          mode: c.mode,
        });
        payload = {
          logId: entry.id,
          label: c.label,
          expr: c.expr,
          rolls: outcome.rolls,
          kept: outcome.kept,
          total: outcome.total,
          target: c.target,
          level: check?.level,
          mode: c.mode,
        };
      }
      checkIdx++;
      out.payloads.push(payload);
      if (payload.level) {
        out.results.push({
          label: payload.mode === 'hidden' ? `（暗）${payload.label}` : payload.label,
          expr: payload.expr,
          roll: payload.total,
          target: payload.target,
          level: payload.level,
        });
      }
    }
  }
  return out;
}

/** 派生消息落对话流（在 assistant 楼之后调用）；pending 判定卡注册到 pendingChecks */
function emitDerived(out: DerivedOutcome) {
  const chat = useChatStore.getState();
  for (const t of out.diffTexts) appendSys(t);
  // 状态变更失败的纠错提示随既有 [前端行动记录] 通道回注 AI（粘贴/API 双通道通用）
  for (const n of out.failedNotices) useRelayStore.getState().addPendingAction(n);
  if (out.summaryApplied) appendSys('长期记忆摘要已更新。');
  const pendingIds: string[] = [];
  for (const p of out.payloads) {
    const msg = chat.append({ role: 'system-check', content: MK.check + JSON.stringify(p) });
    if (p.pending) pendingIds.push(msg.id);
  }
  if (pendingIds.length > 0) useRelayStore.getState().addPendingChecks(pendingIds);
}

/**
 * 用户点击 pending 判定卡 → 掷骰 → 更新卡片 → 结果入 pendingResults（随下次发送注入），
 * 同时把结果片段预填到输入框，由玩家补充描述后自己发给主持人（不再自动发回执）。
 */
export function resolvePendingCheck(msgId: string): void {
  const chat = useChatStore.getState();
  const relay = useRelayStore.getState();
  const msg = chat.messages.find((m) => m.id === msgId);
  relay.removePendingCheck(msgId); // 防御性清理：消息可能已被 rewind 截断
  if (!msg || !msg.content.startsWith(MK.check)) return;

  let payload: CheckCardPayload;
  try {
    payload = JSON.parse(msg.content.slice(MK.check.length)) as CheckCardPayload;
  } catch {
    return;
  }
  if (!payload.pending) return;

  const campaign = useCampaignStore.getState().campaign;
  const { entry, outcome, check } = useDiceStore.getState().execute({
    label: payload.label,
    expr: payload.expr,
    rule: effectiveAdjudicationRule(campaign?.ruleSystem, payload.rule),
    target: payload.target,
    mode: 'open',
  });
  const rolled: CheckCardPayload = {
    logId: entry.id,
    label: payload.label,
    expr: payload.expr,
    rolls: outcome.rolls,
    kept: outcome.kept,
    total: outcome.total,
    target: payload.target,
    level: check?.level,
    mode: 'open',
  };
  chat.updateMessage(msgId, { content: MK.check + JSON.stringify(rolled) });
  if (check) {
    useRelayStore.getState().addPendingResult({
      label: payload.label,
      expr: payload.expr,
      roll: outcome.total,
      target: payload.target,
      level: check.level,
    });
  }
  // 结果片段预填输入框（玩家补充描述后发送，回执随消息注入）
  useRelayStore
    .getState()
    .requestPrefill(
      `（判定「${payload.label}」：${payload.expr}=${outcome.total}${payload.target !== undefined ? ` vs ${payload.target}` : ''}${check?.level ? ` → ${LEVEL_LABEL[check.level]}` : ''}）`,
      { append: true },
    );
}

function parseErrorSys(parsed: ParseResult) {
  if (parsed.errors.length === 0) return;
  appendSys(
    '协议块解析失败（正文已保留）：\n' +
      parsed.errors
        .map((e) => `· 第 ${e.index + 1} 块 ${e.kind}：${e.message}\n  原文片段：${e.raw.slice(0, 160)}`)
        .join('\n') +
      '\n可将此错误连同原文发给主持人，要求按格式重发该块。',
  );
}

/** 恢复通道提示：裸写的协议块被自动修复时提醒（relay.md 格式纪律） */
function recoveredSys(parsed: ParseResult) {
  if (parsed.recovered.length === 0) return;
  appendSys('检测到未包裹的协议块，已自动修复（建议提醒主持人规范格式）');
}

/** 散文掷骰提示：正文疑似要求判定却未用 ktp_roll 块（仅 API 模式提醒，粘贴模式靠用户肉眼） */
function proseRollHintSys(parsed: ParseResult) {
  if (!useApiPrefs.getState().enabled) return;
  if (parsed.blocks.some((b) => b.kind === 'ktp_roll')) return;
  if (!/检定|判定|掷骰|扔骰/.test(parsed.displayText)) return;
  appendSys(
    '主持人可能在正文中要求掷骰（未使用 ktp_roll 块）：点击左侧技能即可掷骰，结果会填入输入框，补充描述后发送给主持人；也可用快捷指令『提醒主持人格式』。',
  );
}

/**
 * 粘回 AI 回复 → 解析 → 应用 → 入对话流。
 * asBranch=true 时作为最近一条 assistant 消息的新分支（relay.md §5）。
 */
export async function handleAiReply(raw: string, opts?: { asBranch?: boolean }): Promise<void> {
  const text = raw.trim();
  if (!text) return;
  const relay = useRelayStore.getState();

  if (opts?.asBranch) {
    const target = lastAssistant();
    if (target) {
      const parsed = parseKtpBlocks(text);
      useChatStore.getState().addSwipe(target.id, parsed.displayText);
      // swipe 下标以 chatStore 为准（跨会话时 relay.branches 可能缺历史分支，需对齐补齐）
      const fresh = useChatStore.getState().messages.find((m) => m.id === target.id);
      const newIdx = (fresh?.swipes?.length ?? 1) - 1;
      const cur = relay.branches[target.id] ?? {
        raws: [target.rawContent ?? ''],
        checks: [undefined],
      };
      const raws = cur.raws.slice();
      const checks = cur.checks.slice();
      while (raws.length < newIdx) {
        raws.push('');
        checks.push(undefined);
      }
      raws[newIdx] = text;
      checks[newIdx] = undefined;
      relay.setBranch(target.id, { raws, checks });
      // 场景分隔卡在 switchSwipe 重放时以回滚后场景为基准嵌回 swipe 文本
      await switchSwipe(target.id, newIdx);
      relay.setAwaitingReply(false);
      return;
    }
    // 没有可挂的 assistant 消息，退化为普通新回复
  }

  const chat = useChatStore.getState();
  const parsed = parseKtpBlocks(text);

  // 快照必须在应用任何协议块之前，楼层绑定到 assistant 楼（R6.1/R7.11）
  const assistantFloor = chat.nextFloor();
  const snap = useCampaignStore.getState().snapshotAt(assistantFloor);

  const derived = applyDerived(parsed, { embedSceneDivider: true });

  const content = (derived.divider ? MK.scene + derived.divider + '\n' : '') + parsed.displayText;
  const msg = chat.append({
    role: 'assistant',
    content,
    rawContent: text,
    stateSnapshotId: snap?.id,
  });
  relay.setBranch(msg.id, { raws: [text], checks: [derived.payloads] });
  relay.setPendingResults(derived.results);
  emitDerived(derived);

  // 本轮回忆（R7.2.3）：该楼组装时命中的世界书条目
  const hits = relay.outbox?.worldbookHits ?? [];
  if (hits.length > 0) appendSys(MK.recall + JSON.stringify({ hits }));

  // 长期记忆摘要提醒（relay.md §4）：每 20 楼；API 自动摘要开启时改由自动整理接管，不再提醒
  const prefs = useApiPrefs.getState();
  if (assistantFloor % 20 === 0 && !(prefs.enabled && prefs.autoSummary)) appendSys(MK.summary);

  parseErrorSys(parsed);
  recoveredSys(parsed);
  proseRollHintSys(parsed);
  relay.setAwaitingReply(false);
}

/* ────────────────────────── swipe 分支切换（状态回滚 + 重放） ────────────────────────── */

export async function switchSwipe(msgId: string, index: number): Promise<void> {
  const chat = useChatStore.getState();
  const relay = useRelayStore.getState();
  const msg = chat.messages.find((m) => m.id === msgId);
  if (!msg || msg.role !== 'assistant') return;

  const branch = relay.branches[msgId];
  let raw: string | undefined = branch?.raws[index];
  if (raw === undefined || raw === '') raw = index === 0 ? msg.rawContent : undefined;

  // 截断该楼之后的派生消息 + 回滚到该楼快照（pre-ops 状态）
  const removedIds = chat.messages.filter((m) => m.floor > msg.floor).map((m) => m.id);
  await chat.rewindToFloor(msg.floor);
  relay.clearPendingStateOps(); // 回滚后未发送的资源扣减作废
  relay.removeBranchesOf(removedIds.filter((id) => id !== msgId));
  chat.setSwipeIndex(msgId, index);

  if (!raw) {
    appendSys('该分支的协议数据不在本次会话中，仅切换了显示文本。');
    return;
  }
  const parsed = parseKtpBlocks(raw);
  const knownChecks = branch?.checks?.[index];
  const derived = applyDerived(parsed, { knownChecks, embedSceneDivider: true });
  emitDerived(derived);
  // 场景分隔卡以回滚后的场景为基准重算，嵌回当前 swipe 文本
  const fresh = useChatStore.getState().messages.find((m) => m.id === msgId);
  if (fresh?.swipes) {
    const cur = fresh.swipes[index] ?? fresh.content;
    const stripped = cur.startsWith(MK.scene) ? cur.slice(cur.indexOf('\n') + 1) : cur;
    const next = (derived.divider ? MK.scene + derived.divider + '\n' : '') + stripped;
    if (next !== cur) {
      const swipes = fresh.swipes.slice();
      swipes[index] = next;
      useChatStore.getState().updateMessage(msgId, { swipes });
    }
  }
  // 记录本次重放产生的判定卡，供下次切回复用
  if (branch) {
    const checks = branch.checks.slice();
    checks[index] = derived.payloads;
    relay.setBranch(msgId, { ...branch, checks });
  } else {
    relay.setBranch(msgId, { raws: [raw], checks: [derived.payloads] });
  }
  relay.setPendingResults(derived.results);
  recoveredSys(parsed);
  // rewind 截断后 pendingChecks 可能残留失效 id，按现存消息过滤一遍
  const existingIds = new Set(useChatStore.getState().messages.map((m) => m.id));
  for (const id of useRelayStore.getState().pendingChecks) {
    if (!existingIds.has(id)) useRelayStore.getState().removePendingCheck(id);
  }
}

/** 重新生成（relay.md §5）：回滚到该楼快照；API 模式直接重调 API 作为新分支，粘贴模式重新组装复制 */
export async function regenerate(msgId: string): Promise<void> {
  const chat = useChatStore.getState();
  const campaign = useCampaignStore.getState().campaign;
  const msg = chat.messages.find((m) => m.id === msgId);
  if (!msg || !campaign || msg.role !== 'assistant') return;
  const userMsg = [...chat.messages].reverse().find((m) => m.role === 'user' && m.floor < msg.floor);
  if (!userMsg) {
    appendSys('找不到该楼对应的玩家输入，无法重新生成。');
    return;
  }
  if (msg.stateSnapshotId) await useCampaignStore.getState().rollbackTo(msg.stateSnapshotId);
  useRelayStore.getState().clearPendingStateOps(); // 重新生成视为放弃未发送的资源扣减

  if (useApiPrefs.getState().enabled) {
    // API 模式：history 传原始消息（buildApiMessages 自己解码），回复作为新分支
    const relay = useRelayStore.getState();
    relay.setApiLoading(true);
    try {
      const fresh = useCampaignStore.getState().campaign ?? campaign;
      const history = chat.messages.filter((m) => m.floor < userMsg.floor);
      const ui = useUiStore.getState();
      const mode = decideApiInjectMode();
      const messages = buildApiMessages(fresh, history, userMsg.content, {
        recentFloors: ui.recentFloors,
        replyLength: ui.replyLength,
        charBudget: useScenePrefs.getState().charBudget,
        mode,
        conversationStartFloor: convStartFloor(),
        contextScale: useApiPrefs.getState().contextScale,
      });
      const chars = messagesChars(messages);
      const raw = await callChatCompletion(useApiPrefs.getState(), messages, { maxTokens: 8192 });
      await handleAiReply(raw, { asBranch: true });
      const relayNow = useRelayStore.getState();
      relayNow.recordApiStats(mode, chars);
      if (relayNow.sendModeOverride === 'full') relayNow.setSendModeOverride(null);
    } catch (e) {
      appendSys(`API 重新生成失败：${e instanceof Error ? e.message : String(e)}`);
    } finally {
      useRelayStore.getState().setApiLoading(false);
    }
    return;
  }

  const history = transformForAssemble(chat.messages.filter((m) => m.floor < userMsg.floor));
  const ui = useUiStore.getState();
  const relay = useRelayStore.getState();
  const result = assemble(campaign, history, userMsg.content, {
    pendingResults: [],
    recentFloors: ui.recentFloors,
    replyLength: ui.replyLength,
    charBudget: useScenePrefs.getState().charBudget,
  });
  const ok = await copyText(result.text);
  relay.setOutbox({
    text: result.text,
    chars: result.text.length,
    worldbookHits: result.worldbookHits,
    at: Date.now(),
  });
  relay.setAwaitingReply(true);
  appendSys(
    ok
      ? `已按第 ${userMsg.floor} 楼的行动重新组装提示词（${result.text.length} 字）。到 Kimi 重发后，粘回时请勾选「作为新分支」。`
      : '重新组装完成，但剪贴板写入失败，请手动复制。',
  );
}

/** 摘要请求（relay.md §4）：一键复制给 Kimi */
export async function buildAndCopySummaryRequest(): Promise<void> {
  const campaign = useCampaignStore.getState().campaign;
  if (!campaign) return;
  const chat = useChatStore.getState();
  const recent = transformForAssemble(chat.messages)
    .slice(-20)
    .map((m) => `[第${m.floor}楼·${m.role === 'user' ? '玩家' : m.role === 'assistant' ? 'ST' : '系统'}] ${m.content}`)
    .join('\n');
  const text = `请把以下跑团记录压缩为新的长期记忆摘要（800 字以内），保留关键人物关系、未解悬念、当前目标与资源状况。仅用 ktp_summary 块回复，不要输出故事正文。

【旧摘要】
${campaign.summary || '（无）'}

【近期剧情】
${recent || '（暂无）'}

回复格式：
\`\`\`ktp_summary
summary: 新摘要全文
\`\`\``;
  const ok = await copyText(text);
  appendSys(ok ? '摘要请求已复制。到 Kimi 发送后，把回复粘回即可更新长期记忆。' : '剪贴板写入失败。');
}

/* ────────────────────────── 斜杠命令（spec 7.10） ────────────────────────── */

function parseSetValue(s: string): unknown {
  const t = s.trim();
  if (/^-?\d+(\.\d+)?$/.test(t)) return Number(t);
  if (t === 'true') return true;
  if (t === 'false') return false;
  if ((t.startsWith('{') && t.endsWith('}')) || (t.startsWith('[') && t.endsWith(']'))) {
    try {
      return JSON.parse(t);
    } catch {
      /* 按字符串处理 */
    }
  }
  return t;
}

/** 斜杠命令：不走 assemble。返回 true=已识别（无论成败），false=未知命令。 */
export function execSlash(input: string): boolean {
  const chat = useChatStore.getState();
  const campaignStore = useCampaignStore.getState();
  const dice = useDiceStore.getState();
  const relay = useRelayStore.getState();
  const campaign = campaignStore.campaign;

  const sp = input.indexOf(' ');
  const cmd = (sp === -1 ? input.slice(1) : input.slice(1, sp)).toLowerCase();
  const args = sp === -1 ? '' : input.slice(sp + 1).trim();

  const doRoll = (mode: 'open' | 'hidden') => {
    const exprEnd = args.search(/\s/);
    const expr = exprEnd === -1 ? args : args.slice(0, exprEnd);
    const label = (exprEnd === -1 ? '' : args.slice(exprEnd + 1).trim()) || (mode === 'hidden' ? '暗骰' : '手动判定');
    if (!expr) {
      appendSys(`用法：/${mode === 'hidden' ? 'hroll' : 'roll'} <表达式> [用途]`);
      return;
    }
    try {
      const { entry, outcome, check } = dice.execute({
        label,
        expr,
        rule: campaign?.ruleSystem,
        mode,
      });
      const payload: CheckCardPayload = {
        logId: entry.id,
        label,
        expr,
        rolls: outcome.rolls,
        kept: outcome.kept,
        total: outcome.total,
        level: check?.level,
        mode,
      };
      chat.append({ role: 'system-check', content: MK.check + JSON.stringify(payload) });
      if (mode === 'open') {
        appendSys(
          `明骰 ${expr}（${label}）→ ${outcome.total}${check?.level ? `，${LEVEL_LABEL[check.level]}` : ''}`,
        );
      } else {
        appendSys(`主持人进行了暗骰（${label}）。`);
      }
      if (check) {
        relay.addPendingResult({
          label: mode === 'hidden' ? `（暗）${label}` : label,
          expr,
          roll: outcome.total,
          level: check.level,
        });
      }
      // 明骰结果片段预填输入框（玩家补充描述后发送，回执随消息注入）；暗骰不预填
      if (mode === 'open') {
        relay.requestPrefill(
          `（明骰「${label}」：${expr}=${outcome.total}${check?.level ? ` → ${LEVEL_LABEL[check.level]}` : ''}）`,
          { append: true },
        );
      }
    } catch (e) {
      appendSys(`骰表达式错误：${e instanceof Error ? e.message : String(e)}`);
    }
  };

  switch (cmd) {
    case 'roll':
      doRoll('open');
      return true;
    case 'hroll':
      doRoll('hidden');
      return true;
    case 'set': {
      const m = args.match(/^(\S+)\s+([\s\S]+)$/);
      if (!m) {
        appendSys('用法：/set <path> <value>（如 /set pc.hp -3 或 /set world.present_npcs ["老汤姆"]）');
        return true;
      }
      const diffs = campaignStore.applyState([
        { op: 'set', path: m[1], value: parseSetValue(m[2]), reason: '手动调整' },
      ]);
      appendSys(diffs.length > 0 ? diffs.map((d) => d.text).join('\n') : `无效的状态路径：${m[1]}`);
      return true;
    }
    case 'time': {
      if (!args) {
        appendSys('用法：/time <游戏内时间文本>');
        return true;
      }
      campaignStore.applyScene({ time: args });
      appendSys(`游戏内时间推进：${args}`);
      return true;
    }
    case 'note': {
      if (!args) {
        appendSys('用法：/note <备忘内容>');
        return true;
      }
      campaignStore.applyMemo([{ content: args }]);
      appendSys('已记入 ST 备忘录。');
      return true;
    }
    case 'recall': {
      if (!args || !campaign) {
        appendSys('用法：/recall <关键词>');
        return true;
      }
      const hits = campaign.worldbook.filter(
        (e) => e.enabled && (e.name.includes(args) || e.keywords.some((k) => k.includes(args))),
      );
      if (hits.length === 0) {
        appendSys(`未找到匹配「${args}」的启用中世界书条目。`);
      } else {
        relay.setForcedRecall(hits.map((e) => e.name));
        appendSys(`已标记下轮强制注入：${hits.map((e) => e.name).join(' · ')}`);
      }
      return true;
    }
    case 'ooc': {
      if (!args) {
        appendSys('用法：/ooc <场外内容>');
        return true;
      }
      chat.append({ role: 'user', content: `${OOC_PREFIX} ${args}` });
      return true;
    }
    case 'bg':
      appendSys('背景切换与锁定在顶栏的背景控制中。');
      return true;
    default:
      appendSys(`未知命令：/${cmd}。可用：/roll /hroll /set /time /note /recall /ooc /bg`);
      return false;
  }
}
