/**
 * InputArea：底部输入区（spec 7.10 / relay.md §2）。
 * 快捷指令行 + 多行输入（Enter 发送 / Shift+Enter 换行）+ 发送即组装复制 +
 * 常驻"已复制"浮条 + 粘贴回复面板（支持"作为新分支"）+ 一次性引导气泡。
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  SendHorizontal,
  ClipboardPaste,
  Check,
  X,
  Copy,
  Keyboard,
  ExternalLink,
  Inbox,
  ArrowRightLeft,
  Archive,
  ScrollText,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { l1Keywords } from '@/prompt/summaryPrompt';
import { buildResultBlock } from '@/ktp/parser';
import type { QuickCommand } from '@/types';
import { useDiceStore } from '@/stores/diceStore';
import { useUiStore } from '@/stores/uiStore';
import { useChatStore } from '@/stores/chatStore';
import { useCampaignStore } from '@/stores/campaignStore';
import { useScenePrefs } from '@/data/scenePrefs';
import { buildHandoffPrompt } from '@/utils/handoff';
import { useRelayStore } from './relayStore';
import { useApiPrefs } from '@/data/apiPrefs';
import {
  sendPlayerInput,
  sendPlayerInputViaApi,
  handleAiReply,
  execSlash,
  copyText,
  transformForAssemble,
  decideSendMode,
  performAutoSummary,
} from './relay';

const ONBOARD_KEY = 'ct-table-onboarded';

/* ── 快捷指令按钮行 ── */

function QuickCommandBar({ onPick }: { onPick: (cmd: QuickCommand) => void }) {
  const quickCommands = useDiceStore((s) => s.quickCommands);
  const groups = useMemo(() => {
    const order: string[] = [];
    const map = new Map<string, QuickCommand[]>();
    for (const c of quickCommands) {
      if (!map.has(c.group)) {
        map.set(c.group, []);
        order.push(c.group);
      }
      map.get(c.group)!.push(c);
    }
    return order.map((g) => ({ group: g, cmds: map.get(g)! }));
  }, [quickCommands]);

  return (
    <div className="flex items-center gap-1 overflow-x-auto px-2 pt-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {groups.map((g) => (
        <div key={g.group} className="flex shrink-0 items-center gap-1">
          <span className="shrink-0 text-[10px] tracking-wider text-vt-sys/70">{g.group}</span>
          {g.cmds.map((c) => (
            <button
              key={c.id}
              className="shrink-0 rounded-full border border-vt-accent px-2.5 py-0.5 text-[11px] text-vt-dim transition-colors hover:bg-vt-accent-soft hover:text-vt"
              onClick={() => onPick(c)}
            >
              {c.label}
            </button>
          ))}
          <span className="mx-0.5 h-3 w-px shrink-0 bg-white/10 last:hidden" />
        </div>
      ))}
    </div>
  );
}

/* ── 常驻小仪表盘：本轮字数 · 本对话楼层，阈值联动变色 ── */

const API_MODE_LABEL: Record<string, string> = {
  full: '全量',
  daily: '日常',
  montage: '蒙太奇',
  combat: '战斗',
  receipt: '回执',
  summary: '摘要',
};

function SendGauge({ onOpenArchive }: { onOpenArchive?: () => void }) {
  const outbox = useRelayStore((s) => s.outbox);
  const messages = useChatStore((s) => s.messages);
  const warnChars = useScenePrefs((s) => s.warnChars);
  const warnFloors = useScenePrefs((s) => s.warnFloors);
  const apiEnabled = useApiPrefs((s) => s.enabled);
  const autoSummary = useApiPrefs((s) => s.autoSummary);
  const summaryRoundLimit = useApiPrefs((s) => s.summaryRoundLimit);
  const summaryTokenLimit = useApiPrefs((s) => s.summaryTokenLimit);
  const lastApiStats = useRelayStore((s) => s.lastApiStats);
  const apiTokensTotal = useRelayStore((s) => s.apiTokensTotal);
  const summarizing = useRelayStore((s) => s.summarizing);
  const startFloor = useCampaignStore((s) => {
    const v = s.campaign?.variables.conversationStartFloor;
    return typeof v === 'number' ? v : 0;
  });
  const summaryCount = useCampaignStore((s) => {
    const v = s.campaign?.variables.summaryCount;
    return typeof v === 'number' ? v : 0;
  });
  const roundsSinceSummary = useCampaignStore((s) => {
    const v = s.campaign?.variables.roundsSinceSummary;
    return typeof v === 'number' ? v : 0;
  });

  // API 模式：章节/轮次状态 + 上轮注入量估算与累计 token（字符数 ÷ 1.5 估算）
  if (apiEnabled) {
    if (summarizing) {
      return (
        <span className="shrink-0 animate-pulse whitespace-nowrap px-1 font-dice text-[10px] text-[#c9a86a]">
          正在整理剧情…
        </span>
      );
    }
    const est = lastApiStats?.estTokens ?? 0;
    // 临近触发（轮次差 ≤2 或 token ≥ 0.8×阈值）→ 琥珀预警
    const nearLimit = roundsSinceSummary >= summaryRoundLimit - 2 || est >= 0.8 * summaryTokenLimit;
    const colorCls =
      est >= 12000
        ? 'text-[var(--vt-fail)]'
        : est >= 8000 || nearLimit
          ? 'text-[#c98f4a]'
          : 'text-vt-sys';
    const chapter = autoSummary ? `第${summaryCount + 1}章 · 第${roundsSinceSummary}/${summaryRoundLimit}轮 · ` : '';
    return (
      <button
        className={`shrink-0 whitespace-nowrap px-1 font-dice text-[10px] ${colorCls}`}
        title="点击查看/编辑剧情档案（长期记忆摘要）；轮次或 token 临近阈值时变琥珀色预警，将自动整理剧情"
        onClick={onOpenArchive}
      >
        {chapter}
        {lastApiStats
          ? `上轮${API_MODE_LABEL[lastApiStats.mode] ?? lastApiStats.mode}≈${est.toLocaleString()} tok · 累计≈${apiTokensTotal.toLocaleString()} tok`
          : '尚无发送记录'}
      </button>
    );
  }

  const maxFloor = messages.reduce((m, x) => Math.max(m, x.floor), 0);
  const chars = outbox?.chars ?? 0;
  const floorsN = Math.max(0, maxFloor - startFloor);
  const ratio = Math.max(chars / warnChars, floorsN / warnFloors);
  const colorCls =
    ratio >= 1 ? 'text-[var(--vt-fail)]' : ratio >= 0.8 ? 'text-[#c98f4a]' : 'text-vt-sys';

  return (
    <span
      className={`shrink-0 whitespace-nowrap px-1 font-dice text-[10px] ${colorCls}`}
      title="字数过高或楼层过多时建议开启新对话，点右侧交接按钮"
    >
      <span className="hidden sm:inline">
        本轮 {chars.toLocaleString()} 字 · 本对话 {floorsN} 楼
      </span>
      <span className="sm:hidden">
        字{chars.toLocaleString()}·楼{floorsN}
      </span>
    </span>
  );
}

/* ── 轻量/完整 注入模式切换（默认自动，点击手动覆盖本轮） ── */

function SendModeToggle() {
  const sendsSince = useCampaignStore((s) => {
    const v = s.campaign?.variables.sendsSinceConvStart;
    return typeof v === 'number' ? v : 0;
  });
  const override = useRelayStore((s) => s.sendModeOverride);
  const setOverride = useRelayStore((s) => s.setSendModeOverride);

  const auto = decideSendMode(sendsSince);
  const effective = override ?? auto;
  const manual = override !== null;

  return (
    <button
      className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] transition-colors ${
        manual
          ? 'border-[#c9a86a] text-[#c9a86a]'
          : 'border-white/15 text-vt-sys hover:text-vt-dim'
      }`}
      title={
        manual
          ? `已手动覆盖本轮为「${effective === 'full' ? '完整' : '轻量'}」注入，再点恢复自动`
          : '本轮注入模式（自动判定）；AI 遗忘设定时可点此手动发一次完整注入'
      }
      onClick={() => setOverride(manual ? null : effective === 'full' ? 'light' : 'full')}
    >
      {effective === 'full' ? '完整' : '轻量'}
      {manual ? '·手动' : ''}
    </button>
  );
}

/* ── API 模式场景切换：全量(单次) / 日常 / 蒙太奇 / 战斗 ── */

const SCENE_PHASES = [
  { key: 'daily', label: '日常', title: '日常注入：最省 token（简版指令 + 当前状态快照 + 常驻世界书）' },
  { key: 'montage', label: '蒙太奇', title: '蒙太奇注入：附带任务/备忘/长期记忆，适合时间跳跃与剧情收束' },
  { key: 'combat', label: '战斗', title: '战斗注入：附带角色卡战斗态与在场 NPC 详情' },
] as const;

function ScenePhaseToggle() {
  const override = useRelayStore((s) => s.sendModeOverride);
  const setOverride = useRelayStore((s) => s.setSendModeOverride);
  const scenePhase = useUiStore((s) => s.scenePhase);
  const setScenePhase = useUiStore((s) => s.setScenePhase);

  const btnCls = (active: boolean) =>
    `shrink-0 rounded-full border px-2 py-0.5 text-[10px] transition-colors ${
      active ? 'border-[#c9a86a] text-[#c9a86a]' : 'border-white/15 text-vt-sys hover:text-vt-dim'
    }`;

  return (
    <span className="flex shrink-0 items-center gap-0.5">
      <button
        className={btnCls(override === 'full')}
        title="全量（单次）：下一轮注入完整设定一次，适合状态大幅变化后；发送后自动回到场景模式"
        onClick={() => setOverride(override === 'full' ? null : 'full')}
      >
        全量(单次)
      </button>
      {SCENE_PHASES.map((p) => (
        <button
          key={p.key}
          className={btnCls(override !== 'full' && scenePhase === p.key)}
          title={p.title}
          onClick={() => {
            setScenePhase(p.key);
            setOverride(null);
          }}
        >
          {p.label}
        </button>
      ))}
    </span>
  );
}

/* ── 剧情档案弹窗（L1 设定清单 + L2 长期记忆查看/编辑） ── */

function ArchiveDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const campaign = useCampaignStore((s) => s.campaign);
  const [draft, setDraft] = useState(campaign?.summary ?? '');
  const [loaded, setLoaded] = useState(open);

  // 打开时同步最新长期记忆（render 期派生，避免 effect 内 setState）
  if (open && !loaded) {
    setDraft(campaign?.summary ?? '');
    setLoaded(true);
  } else if (!open && loaded) {
    setLoaded(false);
  }

  if (!campaign) return null;
  const keywords = l1Keywords(campaign);

  const save = () => {
    useCampaignStore.getState().applySummary(draft.trim());
    onClose();
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-lg border-vt-accent bg-[var(--vt-base)] text-vt">
        <DialogHeader>
          <DialogTitle className="text-sm text-vt-accent">剧情档案 · {campaign.name}</DialogTitle>
          <DialogDescription className="text-[11px] text-vt-sys">
            规则系统 {campaign.ruleSystem} · 角色 {campaign.pc.name}
          </DialogDescription>
        </DialogHeader>
        <div className="text-[11px] leading-relaxed text-vt-sys">
          <span className="text-vt-dim">L1 永久设定关键词：</span>
          {keywords.length > 0 ? keywords.join('、') : '（无）'}
        </div>
        <textarea
          className="h-56 w-full resize-y rounded-lg border border-white/10 bg-black/30 p-2 text-sm leading-relaxed text-vt outline-none placeholder:text-vt-sys/60 focus:border-vt-accent"
          placeholder="长期记忆摘要（章节结算时自动整理，也可手动编辑）…"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
        <div className="flex justify-end gap-2">
          <button
            className="rounded border border-white/10 px-3 py-1 text-xs text-vt-dim hover:bg-white/5"
            onClick={onClose}
          >
            取消
          </button>
          <button
            className="rounded-lg bg-[rgba(201,168,106,0.85)] px-4 py-1 text-xs font-medium text-[#0d0f14] transition-opacity hover:opacity-90"
            onClick={save}
          >
            保存
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* ── 一次性引导气泡（relay.md §2） ── */

function OnboardingBubble({ onClose }: { onClose: () => void }) {
  const steps = [
    { icon: Keyboard, text: '输入你的行动（或点上方快捷指令）' },
    { icon: ExternalLink, text: '提示词自动复制 → 到 Kimi 粘贴发送' },
    { icon: Inbox, text: '把 AI 回复粘回「粘贴回复」，看板自动更新' },
  ];
  return (
    <motion.div
      className="glass-panel-accent absolute bottom-full left-0 right-0 z-30 mb-2 p-3"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 8 }}
    >
      <div className="mb-2 text-xs font-medium text-vt-accent">联动粘贴模式 · 三步上手</div>
      <div className="flex flex-col gap-2 sm:flex-row sm:gap-3">
        {steps.map((s, i) => (
          <div key={i} className="flex flex-1 items-center gap-2 text-xs text-vt-dim">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-vt-accent text-vt-accent">
              <s.icon size={12} />
            </span>
            <span>
              <span className="mr-1 text-vt-accent">{['①', '②', '③'][i]}</span>
              {s.text}
            </span>
          </div>
        ))}
      </div>
      <div className="mt-2 flex justify-end">
        <button
          className="rounded border border-vt-accent px-3 py-0.5 text-xs text-vt-accent hover:bg-vt-accent-soft"
          onClick={onClose}
        >
          知道了
        </button>
      </div>
    </motion.div>
  );
}

/* ── 换对话提醒横幅（任务 C）：字数 / 楼层阈值触发，可复制交接提示词 ── */

function HandoffBanner() {
  const outbox = useRelayStore((s) => s.outbox);
  const dismissed = useRelayStore((s) => s.handoffDismissed);
  const setDismissed = useRelayStore((s) => s.setHandoffDismissed);
  const warnChars = useScenePrefs((s) => s.warnChars);
  const warnFloors = useScenePrefs((s) => s.warnFloors);
  const apiEnabled = useApiPrefs((s) => s.enabled);
  const lastApiStats = useRelayStore((s) => s.lastApiStats);
  const messages = useChatStore((s) => s.messages);
  const startFloor = useCampaignStore((s) => {
    const v = s.campaign?.variables.conversationStartFloor;
    return typeof v === 'number' ? v : 0;
  });
  const [copied, setCopied] = useState(false);

  const maxFloor = messages.reduce((m, x) => Math.max(m, x.floor), 0);
  // API 模式以最近一轮实际注入字符数为准；粘贴模式以已复制提示词为准
  const chars = apiEnabled ? (lastApiStats?.chars ?? 0) : (outbox?.chars ?? 0);
  const charsHit = chars >= warnChars;
  const floorsN = maxFloor - startFloor;
  const floorsHit = floorsN >= warnFloors;
  if (dismissed || (!charsHit && !floorsHit)) return null;

  const reason =
    charsHit && floorsHit
      ? `本轮提示词已约 ${chars.toLocaleString()} 字，且本段对话已推进 ${floorsN} 楼`
      : charsHit
        ? `本轮提示词已约 ${chars.toLocaleString()} 字`
        : `本段对话已推进 ${floorsN} 楼`;

  const copyHandoff = async () => {
    const campaign = useCampaignStore.getState().campaign;
    if (!campaign) return;
    const ui = useUiStore.getState();
    const history = transformForAssemble(useChatStore.getState().messages);
    const text = buildHandoffPrompt(campaign, history, {
      recentFloors: ui.recentFloors,
      replyLength: ui.replyLength,
      charBudget: useScenePrefs.getState().charBudget,
    });
    const ok = await copyText(text);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } else {
      window.alert('剪贴板写入失败，请重试。');
    }
  };

  const markNewConversation = () => {
    const cur = useCampaignStore.getState().campaign;
    if (!cur) return;
    const next = structuredClone(cur);
    next.variables = {
      ...next.variables,
      conversationStartFloor: maxFloor,
      sendsSinceConvStart: 0, // 新对话首轮需要 full 全量注入
    };
    void useCampaignStore.getState().save(next);
    useRelayStore.getState().resetApiTokensTotal(); // 新对话重新累计 token
    useRelayStore.getState().clearPendingChecks(); // 旧对话遗留的待掷骰卡一并清理
    useRelayStore.getState().clearPendingStateOps(); // 未发送的资源扣减（施法/异能）一并作废
    setDismissed(false); // 条件已复位，横幅自然消失
  };

  return (
    <div className="mx-2 mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-[#c98f4a]/40 bg-[#c98f4a]/10 px-3 py-1.5">
      <span className="flex min-w-0 items-center gap-1.5 text-[11px] leading-snug text-[#c98f4a]">
        <ArrowRightLeft size={12} className="shrink-0" />
        {reason}。
        {apiEnabled
          ? '建议开启新对话——新对话首轮将自动注入完整设定。'
          : '若 Kimi 开始遗忘早期剧情，建议开启新对话——前端会自动交接全部世界状态。'}
      </span>
      <div className="ml-auto flex shrink-0 items-center gap-1.5">
        {!apiEnabled && (
          <button
            className="flex items-center gap-1 rounded border border-[#c98f4a]/60 px-2 py-0.5 text-[11px] text-[#c98f4a] hover:bg-[#c98f4a]/15"
            onClick={() => void copyHandoff()}
            title="复制交接提示词，到新对话直接粘贴"
          >
            {copied ? <Check size={11} /> : <Copy size={11} />}
            {copied ? '已复制' : '复制交接提示词'}
          </button>
        )}
        <button
          className="rounded border border-white/10 px-2 py-0.5 text-[11px] text-vt-dim hover:bg-white/5 hover:text-vt"
          onClick={markNewConversation}
          title="把当前楼层记为新对话起点"
        >
          我已开启新对话
        </button>
        <button
          className="text-vt-sys hover:text-vt-dim"
          aria-label="关闭提醒"
          title="本次会话内不再提醒"
          onClick={() => setDismissed(true)}
        >
          <X size={13} />
        </button>
      </div>
    </div>
  );
}

/* ── 粘贴回复面板 ── */

function PastePanel({ onClose }: { onClose: () => void }) {
  const [text, setText] = useState('');
  const [asBranch, setAsBranch] = useState(false);
  const [busy, setBusy] = useState(false);

  const readClipboard = async () => {
    try {
      const t = await navigator.clipboard.readText();
      if (t) setText(t);
    } catch {
      setText((cur) => cur); // 保留现有内容
      window.alert('无法读取剪贴板（浏览器未授权），请手动 Ctrl+V 粘贴。');
    }
  };

  const submit = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    try {
      await handleAiReply(text, { asBranch });
      setText('');
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <motion.div
      className="glass-panel-accent absolute bottom-full left-0 right-0 z-30 mb-2 flex flex-col gap-2 p-3"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 8 }}
    >
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-vt-accent">粘贴 Kimi 的完整回复</span>
        <div className="flex items-center gap-2">
          <button
            className="flex items-center gap-1 rounded border border-vt-accent px-2 py-0.5 text-[11px] text-vt-dim hover:bg-vt-accent-soft hover:text-vt"
            onClick={() => void readClipboard()}
          >
            <ClipboardPaste size={11} />
            读取剪贴板
          </button>
          <button className="text-vt-sys hover:text-vt-dim" onClick={onClose} aria-label="关闭">
            <X size={14} />
          </button>
        </div>
      </div>
      <textarea
        className="h-36 w-full resize-y rounded-lg border border-white/10 bg-black/30 p-2 text-sm leading-relaxed text-vt outline-none placeholder:text-vt-sys/60 focus:border-vt-accent"
        placeholder="把 Kimi 网页版里的整段回复粘贴到这里（故事正文 + 末尾协议块，协议块玩家不可见）…"
        value={text}
        onChange={(e) => setText(e.target.value)}
        autoFocus
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-vt-dim">
          <input
            type="checkbox"
            className="accent-[#c9a86a]"
            checked={asBranch}
            onChange={(e) => setAsBranch(e.target.checked)}
          />
          作为新分支粘回（挂到最近一楼 ST 回复的 swipe）
        </label>
        <button
          className="rounded-lg bg-[rgba(201,168,106,0.85)] px-4 py-1 text-xs font-medium text-[#0d0f14] transition-opacity hover:opacity-90 disabled:opacity-40"
          disabled={!text.trim() || busy}
          onClick={() => void submit()}
        >
          {busy ? '解析中…' : '提交回复'}
        </button>
      </div>
    </motion.div>
  );
}

/* ── 主组件 ── */

export default function InputArea() {
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const reducedMotion = useUiStore((s) => s.reducedMotion);
  const prefill = useRelayStore((s) => s.prefill);
  const pasteOpen = useRelayStore((s) => s.pasteOpen);
  const setPasteOpen = useRelayStore((s) => s.setPasteOpen);
  const awaitingReply = useRelayStore((s) => s.awaitingReply);
  const setAwaitingReply = useRelayStore((s) => s.setAwaitingReply);
  const outbox = useRelayStore((s) => s.outbox);
  const pendingResults = useRelayStore((s) => s.pendingResults);
  const apiEnabled = useApiPrefs((s) => s.enabled);
  const apiLoading = useRelayStore((s) => s.apiLoading);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [showOnboard, setShowOnboard] = useState(
    () => typeof window !== 'undefined' && !localStorage.getItem(ONBOARD_KEY),
  );

  // 外部请求预填（从此处重跑 / 快捷指令 / 掷骰结果片段；append 时换行追加到草稿）
  useEffect(() => {
    if (!prefill) return;
    setDraft((prev) =>
      prefill.append && prev.trim() ? `${prev}\n${prefill.text}` : prefill.text,
    );
    // 等草稿渲染后聚焦并把光标移到末尾
    const t = window.setTimeout(() => {
      const el = taRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
      }
    }, 0);
    return () => window.clearTimeout(t);
  }, [prefill]);

  const closeOnboard = () => {
    localStorage.setItem(ONBOARD_KEY, '1');
    setShowOnboard(false);
  };

  const send = async () => {
    const text = draft.trim();
    if (!text || sending || apiLoading) return;
    setSending(true);
    try {
      if (showOnboard) closeOnboard();
      if (apiEnabled) {
        // API 模式：直连 API，失败时保留输入框原文
        const ok = await sendPlayerInputViaApi(text);
        if (ok) setDraft('');
      } else {
        const override = useRelayStore.getState().sendModeOverride;
        await sendPlayerInput(text, override ? { mode: override } : undefined);
        useRelayStore.getState().setSendModeOverride(null); // 覆盖仅本轮生效
        setDraft('');
      }
    } finally {
      setSending(false);
      taRef.current?.focus();
    }
  };

  const onPickCommand = (cmd: QuickCommand) => {
    const v = cmd.payload.value;
    if (cmd.payload.kind === 'slash') {
      const hasArgs = v.trim().split(/\s+/).length > 1;
      if (hasArgs || !v.endsWith(' ')) {
        execSlash(v.trim()); // 参数齐全或无参命令（/bg）：直接执行
      } else {
        setDraft(v); // 待补参（/time 、/note ）：预填输入框
        taRef.current?.focus();
      }
    } else {
      setDraft((cur) => (cur ? cur + v : v));
      taRef.current?.focus();
    }
  };

  const copyResultReceipt = async () => {
    const ok = await copyText(buildResultBlock(pendingResults));
    if (!ok) window.alert('剪贴板写入失败');
  };

  return (
    <div className="relative flex h-full flex-col">
      {/* 常驻浮条：已复制提示词（仅粘贴模式） */}
      <AnimatePresence>
        {!apiEnabled && awaitingReply && outbox && (
          <motion.div
            className="glass-panel-accent absolute bottom-full left-0 right-0 z-20 mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2"
            initial={reducedMotion ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
          >
            <span className="flex items-center gap-1.5 text-xs text-vt-accent">
              <Check size={13} />
              提示词已复制（{outbox.chars} 字）
            </span>
            <span className="hidden text-xs text-vt-sys sm:inline">→ 去 Kimi 粘贴发送 → 回来点</span>
            <button
              className="flex items-center gap-1 rounded border border-vt-accent px-2 py-0.5 text-[11px] text-vt-accent hover:bg-vt-accent-soft"
              onClick={() => setPasteOpen(true)}
            >
              <ClipboardPaste size={11} />
              粘贴回复
            </button>
            {pendingResults.length > 0 && (
              <button
                className="flex items-center gap-1 rounded border border-white/10 px-2 py-0.5 text-[11px] text-vt-dim hover:bg-white/5"
                title="判定结果回执会随下轮提示词自动注入，也可手动复制发给 Kimi"
                onClick={() => void copyResultReceipt()}
              >
                <Copy size={11} />
                复制判定回执
              </button>
            )}
            <button
              className="ml-auto text-vt-sys hover:text-vt-dim"
              aria-label="收起"
              onClick={() => setAwaitingReply(false)}
            >
              <X size={13} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 粘贴回复面板 / 引导气泡 */}
      <AnimatePresence>
        {pasteOpen && <PastePanel onClose={() => setPasteOpen(false)} />}
        {showOnboard && !pasteOpen && <OnboardingBubble onClose={closeOnboard} />}
      </AnimatePresence>

      {/* 换对话提醒横幅 */}
      <HandoffBanner />

      {/* 剧情档案弹窗（L1 清单 + L2 长期记忆编辑） */}
      <ArchiveDialog open={archiveOpen} onClose={() => setArchiveOpen(false)} />

      {/* 快捷指令行（右端常驻：字数/楼层仪表盘 + 注入模式切换） */}
      <div className="flex items-center">
        <div className="min-w-0 flex-1">
          <QuickCommandBar onPick={onPickCommand} />
        </div>
        <div className="flex shrink-0 items-center gap-1 pr-2 pt-1.5">
          {apiEnabled && (
            <span
              className="shrink-0 rounded-full border border-[#6ac9a0]/60 px-2 py-0.5 text-[10px] text-[#6ac9a0]"
              title="API 直连模式：发送即调用外接 API，无需复制粘贴（设置 → API 接入）"
            >
              API 模式
            </span>
          )}
          <SendGauge onOpenArchive={() => setArchiveOpen(true)} />
          {apiEnabled && (
            <>
              <button
                className="shrink-0 rounded-full border border-white/15 px-2 py-0.5 text-[10px] text-vt-sys transition-colors hover:text-vt-dim"
                title="手动存档：立即整理剧情为长期记忆并清理历史（不受轮次/token 限制）"
                onClick={() => void performAutoSummary(true)}
              >
                <Archive size={10} className="mr-0.5 inline" />
                存档
              </button>
              <button
                className="shrink-0 rounded-full border border-white/15 px-2 py-0.5 text-[10px] text-vt-sys transition-colors hover:text-vt-dim"
                title="查看/编辑剧情档案（长期记忆摘要）"
                onClick={() => setArchiveOpen(true)}
              >
                <ScrollText size={10} className="mr-0.5 inline" />
                剧情档案
              </button>
            </>
          )}
          {apiEnabled ? <ScenePhaseToggle /> : <SendModeToggle />}
        </div>
      </div>

      {/* 输入行 */}
      <div className="flex min-h-0 flex-1 items-stretch gap-2 p-2">
        <textarea
          ref={taRef}
          className="min-h-0 flex-1 resize-none rounded-lg border border-white/10 bg-black/25 px-3 py-2 text-sm leading-relaxed text-vt outline-none placeholder:text-vt-sys/60 focus:border-vt-accent"
          placeholder={
            apiEnabled
              ? '输入你的行动…（Enter 直接发送给主持人 API，Shift+Enter 换行，/ 开头为命令）'
              : '输入你的行动…（Enter 发送并复制提示词，Shift+Enter 换行，/ 开头为命令）'
          }
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void send();
            }
          }}
        />
        <div className="flex shrink-0 flex-col justify-center gap-1.5">
          <button
            className="flex items-center gap-1.5 rounded-lg bg-[rgba(201,168,106,0.85)] px-3 py-1.5 text-xs font-medium text-[#0d0f14] transition-opacity hover:opacity-90 disabled:opacity-40"
            disabled={!draft.trim() || sending || apiLoading}
            onClick={() => void send()}
            title={apiEnabled ? '直接发送给外接 API（OpenAI 兼容）' : '组装 11 层提示词并复制到剪贴板'}
          >
            <SendHorizontal size={13} />
            {apiEnabled ? (apiLoading ? '主持人叙述中…' : '发送') : sending ? '组装中…' : '发送'}
          </button>
          {!apiEnabled && (
            <button
              className="flex items-center gap-1.5 rounded-lg border border-vt-accent px-3 py-1.5 text-xs text-vt-accent transition-colors hover:bg-vt-accent-soft"
              onClick={() => setPasteOpen(!pasteOpen)}
              title="把 Kimi 的回复粘贴回来"
            >
              <ClipboardPaste size={13} />
              粘贴回复
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
