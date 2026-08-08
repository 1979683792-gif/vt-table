/**
 * 判定卡（spec 7.7 / design.md §5）：
 * 骰面数字等宽大字滚动 ~1s → 定格真实结果 → 成功等级"印章"（旋转 -6deg 描边章）。
 * 暗骰卡只显示"主持人进行了暗骰……"。
 */
import { memo, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Dices, EyeOff } from 'lucide-react';
import { LEVEL_LABEL } from '@/engine/dice';
import type { CheckLevel } from '@/types';
import type { CheckCardPayload } from './relayStore';
import { resolvePendingCheck } from './relay';

const STAMP_COLOR: Record<CheckLevel, string> = {
  critical: '#d6c08a', // 大成功 金
  extreme: '#7fa77b', // 极难 绿
  hard: '#6aa9a5', // 困难 青
  success: '#7fa77b', // 常规成功 绿
  fail: '#b0544f', // 失败 红
  fumble: '#8c3833', // 大失败 深红
};

/** 滚动动画：reducedMotion 时直接定格 */
function useRollingNumber(final: number, reduced: boolean): { shown: number; done: boolean } {
  const [shown, setShown] = useState(() => (reduced ? final : 0));
  const [done, setDone] = useState(reduced);
  useEffect(() => {
    if (reduced) return; // 初始 state 已定格
    const start = performance.now();
    const duration = 1000;
    const timer = window.setInterval(() => {
      const t = performance.now() - start;
      if (t >= duration) {
        setShown(final);
        setDone(true);
        window.clearInterval(timer);
      } else {
        const span = Math.max(2, Math.min(100, Math.abs(final) + 10));
        setShown(1 + Math.floor(Math.random() * span));
      }
    }, 55);
    return () => window.clearInterval(timer);
  }, [final, reduced]);
  return { shown, done };
}

function CheckCardInner({
  payload,
  reducedMotion,
  msgId,
}: {
  payload: CheckCardPayload;
  reducedMotion: boolean;
  msgId?: string;
}) {
  const { shown, done } = useRollingNumber(payload.total, reducedMotion);

  // 等待用户点击的明骰卡：每次骰子由玩家自己点击决定
  if (payload.pending) {
    return (
      <motion.div
        className="mx-auto my-4 flex w-full max-w-[420px] flex-col items-center gap-2 rounded-xl border border-vt-accent bg-[rgba(20,24,32,0.5)] px-5 py-4 text-center"
        initial={reducedMotion ? false : { opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3 }}
      >
        <div className="flex items-center justify-center gap-2 text-xs tracking-widest text-vt-dim">
          <Dices size={13} className="text-vt-accent" />
          <span className="truncate">{payload.label}</span>
        </div>
        <div className="font-dice text-[11px] text-vt-sys">
          {payload.expr}
          {payload.target !== undefined ? ` vs ${payload.target}` : ''}
        </div>
        <button
          className="rounded-lg border border-vt-accent px-4 py-1 text-xs text-vt-accent transition-colors hover:bg-vt-accent-soft disabled:opacity-40"
          disabled={!msgId}
          title="由你亲自掷出这次判定的结果"
          onClick={() => msgId && resolvePendingCheck(msgId)}
        >
          🎲 点击掷骰
        </button>
      </motion.div>
    );
  }

  if (payload.mode === 'hidden') {
    return (
      <div className="mx-auto my-4 flex w-full max-w-[420px] items-center justify-center gap-2 rounded-xl border border-vt-accent bg-[rgba(20,24,32,0.5)] px-4 py-3 text-vt-sys">
        <EyeOff size={15} />
        <span className="text-sm italic">主持人进行了暗骰……（{payload.label}）</span>
      </div>
    );
  }

  const stampColor = payload.level ? STAMP_COLOR[payload.level] : 'var(--vt-accent)';
  const facesText =
    payload.rolls.length > 1
      ? `${payload.expr} → [${payload.rolls.join(', ')}]`
      : payload.expr;

  return (
    <motion.div
      className="relative mx-auto my-4 w-full max-w-[420px] rounded-xl border border-vt-accent bg-[rgba(20,24,32,0.5)] px-5 pb-5 pt-4 text-center"
      initial={reducedMotion ? false : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
    >
      <div className="mb-1 flex items-center justify-center gap-2 text-xs tracking-widest text-vt-dim">
        <Dices size={13} className="text-vt-accent" />
        <span className="truncate">{payload.label}</span>
      </div>
      <div className="font-dice text-[11px] text-vt-sys">{facesText}</div>
      <div
        className="font-dice my-1 text-5xl font-bold tabular-nums"
        style={{ color: done ? 'var(--vt-text)' : 'var(--vt-text-dim)' }}
      >
        {shown}
        {payload.target !== undefined && (
          <span className="ml-2 align-middle text-lg font-normal text-vt-sys">/ {payload.target}</span>
        )}
      </div>
      {payload.kept.length > 1 && (
        <div className="font-dice text-[11px] text-vt-sys">计入 [{payload.kept.join(' + ')}]</div>
      )}
      {payload.level && done && (
        <motion.div
          className="pointer-events-none absolute right-4 top-3 select-none rounded-sm border-2 px-2 py-0.5 text-sm font-bold tracking-[0.2em]"
          style={{
            color: stampColor,
            borderColor: stampColor,
            boxShadow: `inset 0 0 0 1px ${stampColor}`,
          }}
          initial={reducedMotion ? false : { opacity: 0, scale: 1.6, rotate: 6 }}
          animate={{ opacity: 0.92, scale: 1, rotate: -6 }}
          transition={{ type: 'spring', stiffness: 320, damping: 16 }}
        >
          {LEVEL_LABEL[payload.level]}
        </motion.div>
      )}
      {payload.level && !done && <div className="h-6" />}
      {done && <div className="mt-2 text-[10px] text-vt-sys">结果已填入输入框，补充描述后发送给主持人</div>}
    </motion.div>
  );
}

const CheckCard = memo(CheckCardInner);
export default CheckCard;
