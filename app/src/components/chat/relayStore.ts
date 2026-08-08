/**
 * relayStore：「联动粘贴模式」的会话级中继状态（relay.md）。
 * 不持久化——只保存当前会话的组装/回执/分支原始数据。
 */
import { create } from 'zustand';
import type { CheckResult, CheckLevel } from '@/types';
import type { AssembleMode } from '@/prompt/assemble';
import type { KtpStateOp } from '@/ktp/schema';

/** 判定卡负载（编码进 system-check 消息的 content） */
export interface CheckCardPayload {
  logId: string;
  label: string;
  expr: string;
  rolls: number[]; // 全部骰面
  kept: number[]; // 计入的骰面
  total: number;
  target?: number;
  level?: CheckLevel;
  mode: 'open' | 'hidden';
  /** true=等待用户点击掷骰（此时 rolls/kept 为 []、total 为 0、无 level） */
  pending?: boolean;
  /** pending 卡携带的 ktp_roll rule，供点击时掷骰判定用 */
  rule?: string;
}

/** 一条 assistant 消息的全部分支数据（内存态，刷新后降级为纯文本切换） */
export interface BranchData {
  raws: string[]; // 每个分支的 AI 回复原文（含 KTP 块）
  checks: (CheckCardPayload[] | undefined)[]; // 每个分支产生的判定卡（重放时复用，不重掷）
}

/** 最近一次组装并复制的提示词（常驻浮条 + 本轮回忆数据源） */
export interface OutboxInfo {
  text: string;
  chars: number;
  worldbookHits: string[];
  at: number;
}

interface RelayStore {
  /** 待注入下一轮组装的判定结果回执（relay.md §7） */
  pendingResults: CheckResult[];
  /** 待注入下一轮组装的前端行动记录（如必定成功/对方豁免类施法，无掷骰） */
  pendingActions: string[];
  /** /recall 标记的下轮强制注入世界书条目名 */
  forcedRecall: string[];
  outbox: OutboxInfo | null;
  /** 已复制提示词、等待粘回回复 */
  awaitingReply: boolean;
  /** API 模式：等待远端回复（对话流底部打字机指示） */
  apiLoading: boolean;
  /** API 模式：自动/手动摘要进行中（SendGauge 显示「正在整理剧情…」） */
  summarizing: boolean;
  pasteOpen: boolean;
  /** 换对话提醒横幅本次会话内已被用户关闭 */
  handoffDismissed: boolean;
  /** 本轮发送模式手动覆盖（null = 按 sendsSinceConvStart 自动判定；发送后复位） */
  sendModeOverride: AssembleMode | null;
  /** 请求 InputArea 预填文本（"从此处重跑" / 快捷指令 / 掷骰结果片段），nonce 触发 effect */
  prefill: { text: string; nonce: number; append?: boolean } | null;
  /** assistant 消息 id → 分支数据 */
  branches: Record<string, BranchData>;
  /** 等待用户点击掷骰的 system-check 消息 id（pending 判定卡） */
  pendingChecks: string[];
  /** 施法/异能点击时入队的资源扣减 op——等消息真正发给主持人后才结算（relay.flushPendingStateOps） */
  pendingStateOps: KtpStateOp[];
  /** 最近一次 API 发送的注入量统计 */
  lastApiStats: { mode: string; chars: number; estTokens: number; at: number } | null;
  /** 本次对话累计估算 token */
  apiTokensTotal: number;

  setPendingResults: (rs: CheckResult[]) => void;
  addPendingResult: (r: CheckResult) => void;
  addPendingAction: (s: string) => void;
  clearPendingActions: () => void;
  setForcedRecall: (names: string[]) => void;
  clearForcedRecall: () => void;
  setOutbox: (o: OutboxInfo | null) => void;
  setAwaitingReply: (v: boolean) => void;
  setApiLoading: (v: boolean) => void;
  setSummarizing: (v: boolean) => void;
  setPasteOpen: (v: boolean) => void;
  setHandoffDismissed: (v: boolean) => void;
  setSendModeOverride: (m: AssembleMode | null) => void;
  /** append=true 时追加到输入框现有草稿（换行分隔），否则整体替换 */
  requestPrefill: (text: string, opts?: { append?: boolean }) => void;
  setBranch: (msgId: string, data: BranchData) => void;
  addBranchRaw: (msgId: string, raw: string, checks?: CheckCardPayload[]) => number;
  removeBranchesOf: (msgIds: string[]) => void;
  addPendingChecks: (ids: string[]) => void;
  removePendingCheck: (id: string) => void;
  clearPendingChecks: () => void;
  queueStateOps: (ops: KtpStateOp[]) => void;
  clearPendingStateOps: () => void;
  /** 记录一次 API 发送的注入量（estTokens = ceil(chars/1.5)，累加 total） */
  recordApiStats: (mode: string, chars: number) => void;
  resetApiTokensTotal: () => void;
}

export const useRelayStore = create<RelayStore>((set, get) => ({
  pendingResults: [],
  pendingActions: [],
  forcedRecall: [],
  outbox: null,
  awaitingReply: false,
  apiLoading: false,
  summarizing: false,
  pasteOpen: false,
  handoffDismissed: false,
  sendModeOverride: null,
  prefill: null,
  branches: {},
  pendingChecks: [],
  pendingStateOps: [],
  lastApiStats: null,
  apiTokensTotal: 0,

  setPendingResults: (rs) => set({ pendingResults: rs }),
  addPendingResult: (r) => set({ pendingResults: [...get().pendingResults, r] }),
  addPendingAction: (s) => set({ pendingActions: [...get().pendingActions, s] }),
  clearPendingActions: () => set({ pendingActions: [] }),
  setForcedRecall: (names) => set({ forcedRecall: names }),
  clearForcedRecall: () => set({ forcedRecall: [] }),
  setOutbox: (o) => set({ outbox: o }),
  setAwaitingReply: (v) => set({ awaitingReply: v }),
  setApiLoading: (v) => set({ apiLoading: v }),
  setSummarizing: (v) => set({ summarizing: v }),
  setPasteOpen: (v) => set({ pasteOpen: v }),
  setHandoffDismissed: (v) => set({ handoffDismissed: v }),
  setSendModeOverride: (m) => set({ sendModeOverride: m }),
  requestPrefill: (text, opts) => set({ prefill: { text, nonce: Date.now(), append: opts?.append } }),

  setBranch: (msgId, data) => set({ branches: { ...get().branches, [msgId]: data } }),

  /** 追加一个分支，返回其 swipeIndex */
  addBranchRaw: (msgId, raw, checks) => {
    const cur = get().branches[msgId] ?? { raws: [], checks: [] };
    const next: BranchData = { raws: [...cur.raws, raw], checks: [...cur.checks, checks] };
    set({ branches: { ...get().branches, [msgId]: next } });
    return next.raws.length - 1;
  },

  removeBranchesOf: (msgIds) => {
    const next = { ...get().branches };
    for (const id of msgIds) delete next[id];
    set({ branches: next });
  },

  addPendingChecks: (ids) =>
    set({ pendingChecks: [...new Set([...get().pendingChecks, ...ids])] }),
  removePendingCheck: (id) => set({ pendingChecks: get().pendingChecks.filter((x) => x !== id) }),
  clearPendingChecks: () => set({ pendingChecks: [] }),
  queueStateOps: (ops) => set({ pendingStateOps: [...get().pendingStateOps, ...ops] }),
  clearPendingStateOps: () => set({ pendingStateOps: [] }),

  recordApiStats: (mode, chars) => {
    const estTokens = Math.ceil(chars / 1.5);
    set({
      lastApiStats: { mode, chars, estTokens, at: Date.now() },
      apiTokensTotal: get().apiTokensTotal + estTokens,
    });
  },
  resetApiTokensTotal: () => set({ apiTokensTotal: 0, lastApiStats: null }),
}));
