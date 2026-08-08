/**
 * ChatFlow：中栏对话流（spec 4.1/7.1/7.11，design.md §5）。
 * - assistant：衬线居中栏 720px、17px/1.9、marked 渲染；内嵌场景分隔卡
 * - user：右侧无衬线气泡；可编辑 / 从此处重跑
 * - system-diff：居中 italic 灰字；本轮回忆行可展开；摘要提醒带复制按钮
 * - system-check：判定卡（CheckCard）
 * hover 工具栏：swipe 分支切换（状态回滚+重放）、重新生成、回到第 N 楼、debug 原文
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { marked } from 'marked';
import {
  ChevronLeft,
  ChevronRight,
  History,
  Pencil,
  RefreshCw,
  Code2,
  Copy,
  AlertTriangle,
} from 'lucide-react';
import type { ChatMessage } from '@/types';
import { useChatStore } from '@/stores/chatStore';
import { useCampaignStore } from '@/stores/campaignStore';
import { useDiceStore } from '@/stores/diceStore';
import { useUiStore } from '@/stores/uiStore';
import { useApiPrefs } from '@/data/apiPrefs';
import CheckCard from './CheckCard';
import type { CheckCardPayload } from './relayStore';
import { useRelayStore } from './relayStore';
import {
  MK,
  switchSwipe,
  regenerate,
  buildAndCopySummaryRequest,
} from './relay';

/* ── 共用 ── */

function SceneDivider({ text }: { text: string }) {
  return (
    <div className="my-6 flex items-center gap-4 text-vt-sys">
      <div className="h-px flex-1 bg-current opacity-30" />
      <span className="font-serif-sc text-sm tracking-[0.35em]">{text}</span>
      <div className="h-px flex-1 bg-current opacity-30" />
    </div>
  );
}

/** 回到第 N 楼（含派生消息与分支数据清理） */
async function rewindHere(m: ChatMessage) {
  const chat = useChatStore.getState();
  const removed = chat.messages.filter((x) => x.floor > m.floor).map((x) => x.id);
  await chat.rewindToFloor(m.floor);
  useRelayStore.getState().removeBranchesOf(removed);
  useRelayStore.getState().clearPendingStateOps(); // 回滚后未发送的资源扣减作废
}

function ToolButton({
  title,
  onClick,
  children,
  disabled,
}: {
  title: string;
  onClick?: () => void;
  children: React.ReactNode;
  disabled?: boolean;
}) {
  return (
    <button
      className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-vt-sys transition-colors hover:bg-white/5 hover:text-vt-dim disabled:opacity-30"
      title={title}
      onClick={onClick}
      disabled={disabled}
    >
      {children}
    </button>
  );
}

/* ── 本轮回忆行（R7.2.3） ── */

function RecallLine({ m }: { m: ChatMessage }) {
  const [open, setOpen] = useState(false);
  const worldbook = useCampaignStore((s) => s.campaign?.worldbook);
  const hits: string[] = useMemo(() => {
    try {
      return (JSON.parse(m.content.slice(MK.recall.length)) as { hits: string[] }).hits ?? [];
    } catch {
      return [];
    }
  }, [m.content]);
  if (hits.length === 0) return null;
  const entries = hits
    .map((name) => worldbook?.find((e) => e.name === name))
    .filter((e): e is NonNullable<typeof e> => !!e);
  return (
    <div className="my-1 text-center">
      <button
        className="text-[11px] text-vt-sys/70 transition-colors hover:text-vt-sys"
        onClick={() => setOpen(!open)}
        title="点击查看注入原文"
      >
        本轮回忆：{hits.join(' · ')}
      </button>
      {open && entries.length > 0 && (
        <div className="mx-auto mt-2 max-w-[560px] space-y-2 rounded-lg border border-vt-accent bg-[rgba(20,24,32,0.5)] p-3 text-left">
          {entries.map((e) => (
            <div key={e.id}>
              <div className="text-[11px] text-vt-accent">◆ {e.name}</div>
              <div className="whitespace-pre-wrap text-xs leading-relaxed text-vt-dim">{e.content}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ── 摘要提醒（relay.md §4） ── */

function SummaryHint() {
  return (
    <div className="my-3 flex items-center justify-center gap-3 text-xs italic text-vt-sys">
      <span>—— 已走过 20 楼，该更新长期记忆摘要了 ——</span>
      <button
        className="flex items-center gap-1 rounded border border-vt-accent px-2 py-0.5 not-italic text-vt-accent transition-colors hover:bg-vt-accent-soft"
        onClick={() => void buildAndCopySummaryRequest()}
      >
        <Copy size={11} />
        复制摘要请求
      </button>
    </div>
  );
}

/* ── assistant 消息 ── */

function AssistantMessage({
  m,
  animate,
}: {
  m: ChatMessage;
  animate: boolean;
}) {
  const reducedMotion = useUiStore((s) => s.reducedMotion);
  const debugMode = useUiStore((s) => s.debugMode);
  const displayContent = useChatStore((s) => s.displayContent);
  const apiEnabled = useApiPrefs((s) => s.enabled);
  const [rawOpen, setRawOpen] = useState(false);

  const content = displayContent(m);
  let divider: string | null = null;
  let body = content;
  if (body.startsWith(MK.scene)) {
    const nl = body.indexOf('\n');
    divider = nl === -1 ? body.slice(MK.scene.length) : body.slice(MK.scene.length, nl);
    body = nl === -1 ? '' : body.slice(nl + 1);
  }
  const html = useMemo(
    () => marked.parse(body, { breaks: true, async: false }) as string,
    [body],
  );

  const swipes = m.swipes ?? [];
  const idx = m.swipeIndex ?? 0;
  const fakeDice =
    debugMode &&
    !!m.rawContent &&
    !m.rawContent.includes('ktp_roll') &&
    /骰|掷|d100|d20/i.test(body);

  return (
    <motion.div
      className="group relative px-2 py-2"
      initial={animate && !reducedMotion ? { opacity: 0, y: 12 } : false}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
    >
      {divider && <SceneDivider text={divider} />}
      {fakeDice && (
        <div className="mx-auto mb-2 flex max-w-[720px] items-center gap-2 rounded border border-[#c98f4a]/40 bg-[#c98f4a]/10 px-3 py-1 text-xs text-[#c98f4a]">
          <AlertTriangle size={12} />
          正文疑似虚构骰点，但本轮回复未携带 ktp_roll（调试提示）
        </div>
      )}
      <div
        className="font-serif-sc mx-auto max-w-[720px] text-[17px] leading-[1.9] text-vt [&_p]:my-3 [&_em]:text-vt-dim [&_strong]:text-vt-accent [&_blockquote]:border-l-2 [&_blockquote]:border-vt-accent [&_blockquote]:pl-4 [&_blockquote]:text-vt-dim [&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-6 [&_h1]:my-4 [&_h1]:text-xl [&_h2]:my-3 [&_h2]:text-lg [&_h3]:my-2 [&_h3]:text-base [&_code]:font-dice [&_code]:text-sm [&_hr]:my-6 [&_hr]:border-vt-accent"
        dangerouslySetInnerHTML={{ __html: html }}
      />
      {/* hover 工具栏 */}
      <div className="mt-1 flex items-center justify-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
        <span className="mr-1 text-[10px] text-vt-sys/60">第 {m.floor} 楼</span>
        {swipes.length > 1 && (
          <>
            <ToolButton title="上一分支" disabled={idx <= 0} onClick={() => void switchSwipe(m.id, idx - 1)}>
              <ChevronLeft size={13} />
            </ToolButton>
            <span className="text-[11px] tabular-nums text-vt-sys">
              分支 {idx + 1}/{swipes.length}
            </span>
            <ToolButton
              title="下一分支"
              disabled={idx >= swipes.length - 1}
              onClick={() => void switchSwipe(m.id, idx + 1)}
            >
              <ChevronRight size={13} />
            </ToolButton>
          </>
        )}
        <ToolButton
          title={apiEnabled ? '重新生成（回滚该楼状态并通过 API 重发，作为新分支）' : '重新生成（回滚该楼状态并重新组装复制）'}
          onClick={() => void regenerate(m.id)}
        >
          <RefreshCw size={12} />
          重新生成
        </ToolButton>
        <ToolButton title={`回到第 ${m.floor} 楼（截断其后消息并回滚状态）`} onClick={() => void rewindHere(m)}>
          <History size={12} />
          回到此楼
        </ToolButton>
        {debugMode && m.rawContent && (
          <ToolButton title="查看 KTP 原文" onClick={() => setRawOpen(!rawOpen)}>
            <Code2 size={12} />
            原文
          </ToolButton>
        )}
      </div>
      {rawOpen && debugMode && m.rawContent && (
        <pre className="font-dice mx-auto mt-2 max-h-72 max-w-[720px] overflow-auto rounded-lg border border-vt-accent bg-black/40 p-3 text-left text-[11px] leading-relaxed text-vt-dim">
          {m.rawContent}
        </pre>
      )}
    </motion.div>
  );
}

/* ── user 消息 ── */

function UserMessage({ m, animate }: { m: ChatMessage; animate: boolean }) {
  const reducedMotion = useUiStore((s) => s.reducedMotion);
  const [editing, setEditing] = useState(false);
  const [editText, setEditText] = useState(m.content);
  const isOoc = m.content.startsWith('[OOC]');

  const rerun = async () => {
    const chat = useChatStore.getState();
    const removed = chat.messages.filter((x) => x.floor >= m.floor).map((x) => x.id);
    await chat.rewindToFloor(m.floor - 1);
    const relay = useRelayStore.getState();
    relay.removeBranchesOf(removed);
    relay.clearPendingStateOps(); // 回滚后未发送的资源扣减作废
    relay.requestPrefill(editText.trim());
  };

  return (
    <motion.div
      className="group flex justify-end px-2 py-1"
      initial={animate && !reducedMotion ? { opacity: 0, y: 12 } : false}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
    >
      <div className="max-w-[75%]">
        {editing ? (
          <div className="w-[min(520px,80vw)] rounded-xl border border-vt-accent bg-[rgba(20,24,32,0.7)] p-2">
            <textarea
              className="h-24 w-full resize-y bg-transparent p-1 text-sm text-vt outline-none"
              value={editText}
              onChange={(e) => setEditText(e.target.value)}
              autoFocus
            />
            <div className="flex justify-end gap-2 pt-1 text-xs">
              <button className="text-vt-sys hover:text-vt-dim" onClick={() => setEditing(false)}>
                取消
              </button>
              <button
                className="text-vt-accent hover:underline"
                onClick={() => {
                  useChatStore.getState().updateMessage(m.id, { content: editText.trim() });
                  setEditing(false);
                }}
              >
                保存
              </button>
              <button
                className="rounded border border-vt-accent px-2 py-0.5 text-vt-accent hover:bg-vt-accent-soft"
                title="截断此楼之后的内容，把新文本填回输入区重新发送"
                onClick={() => {
                  setEditing(false);
                  void rerun();
                }}
              >
                保存并从此处重跑
              </button>
            </div>
          </div>
        ) : (
          <div
            className={
              'rounded-2xl rounded-br-sm px-4 py-2.5 text-sm leading-relaxed ' +
              (isOoc
                ? 'border border-dashed border-vt-accent text-vt-dim'
                : 'bg-[rgba(201,168,106,0.12)] text-vt')
            }
          >
            <span className="whitespace-pre-wrap">{m.content}</span>
          </div>
        )}
        {!editing && (
          <div className="mt-0.5 flex justify-end gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
            <ToolButton
              title="编辑"
              onClick={() => {
                setEditText(m.content);
                setEditing(true);
              }}
            >
              <Pencil size={11} />
            </ToolButton>
            <ToolButton title={`回到第 ${m.floor} 楼`} onClick={() => void rewindHere(m)}>
              <History size={11} />
            </ToolButton>
          </div>
        )}
      </div>
    </motion.div>
  );
}

/* ── system 消息 ── */

function SystemMessage({ m, animate }: { m: ChatMessage; animate: boolean }) {
  const reducedMotion = useUiStore((s) => s.reducedMotion);
  const body = (() => {
    if (m.content.startsWith(MK.recall)) return <RecallLine m={m} />;
    if (m.content.startsWith(MK.summary)) return <SummaryHint />;
    return (
      <div className="my-1.5 whitespace-pre-line text-center text-xs italic leading-relaxed text-vt-sys">
        {m.content}
      </div>
    );
  })();
  return (
    <motion.div
      initial={animate && !reducedMotion ? { opacity: 0 } : false}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.3 }}
    >
      {body}
    </motion.div>
  );
}

/** 模块加载时间 ≈ 应用启动：比它新的消息才播入场动画（历史消息不播） */
const APP_STARTED_AT = Date.now();

/* ── 主组件 ── */

export default function ChatFlow() {
  const campaignId = useCampaignStore((s) => s.campaign?.id);
  const messages = useChatStore((s) => s.messages);
  const reducedMotion = useUiStore((s) => s.reducedMotion);
  const apiLoading = useRelayStore((s) => s.apiLoading);
  const scrollRef = useRef<HTMLDivElement>(null);

  // 加载消息与骰子日志（Table 壳不负责 store 注水）
  useEffect(() => {
    if (!campaignId) return;
    void useChatStore.getState().loadMessages(campaignId);
    void useDiceStore.getState().loadLogs(campaignId);
  }, [campaignId]);

  // 自动滚动到底
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length, apiLoading]);

  // 时间轴/外部模块请求定位到指定楼层（panels 约定事件 vt:scroll-floor）
  useEffect(() => {
    const onScrollFloor = (e: Event) => {
      const floor = (e as CustomEvent<{ floor?: number }>).detail?.floor;
      if (floor == null) return;
      const target = scrollRef.current?.querySelector(`[data-floor="${floor}"]`);
      target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    };
    window.addEventListener('vt:scroll-floor', onScrollFloor);
    return () => window.removeEventListener('vt:scroll-floor', onScrollFloor);
  }, []);

  return (
    <div ref={scrollRef} className="h-full overflow-y-auto px-3 py-4 sm:px-6">
      {messages.length === 0 ? (
        <div className="flex h-full items-center justify-center">
          <p className="max-w-[420px] text-center text-sm italic leading-loose text-vt-sys">
            帷幕已拉开，故事尚未落笔。
            <br />
            在下方输入你的第一个行动，复制到 Kimi 发送，再把回复粘回来。
          </p>
        </div>
      ) : (
        <div className="mx-auto max-w-[860px]">
          {messages.map((m) => {
            const animate = m.time > APP_STARTED_AT - 800;
            let inner: React.ReactNode;
            if (m.role === 'assistant') inner = <AssistantMessage m={m} animate={animate} />;
            else if (m.role === 'user') inner = <UserMessage m={m} animate={animate} />;
            else if (m.role === 'system-check') {
              let payload: CheckCardPayload | null = null;
              try {
                payload = JSON.parse(m.content.slice(MK.check.length)) as CheckCardPayload;
              } catch {
                payload = null;
              }
              inner = payload ? (
                <CheckCard payload={payload} reducedMotion={reducedMotion} msgId={m.id} />
              ) : (
                <div className="my-1.5 text-center text-xs italic text-vt-sys">（判定记录损坏）</div>
              );
            } else inner = <SystemMessage m={m} animate={animate} />;
            return (
              <div key={m.id} data-floor={m.floor}>
                {inner}
              </div>
            );
          })}
          {/* API 模式加载态：打字机指示 */}
          {apiLoading && (
            <div className="my-4 flex items-center justify-center gap-1.5 text-xs italic text-vt-sys">
              <span className="mr-1">主持人正在叙述</span>
              {[0, 1, 2].map((i) => (
                <motion.span
                  key={i}
                  className="inline-block h-1.5 w-1.5 rounded-full bg-vt-sys"
                  animate={reducedMotion ? undefined : { opacity: [0.2, 1, 0.2] }}
                  transition={{ duration: 1.2, repeat: Infinity, delay: i * 0.25 }}
                />
              ))}
            </div>
          )}
          <div className="h-2" />
        </div>
      )}
    </div>
  );
}
