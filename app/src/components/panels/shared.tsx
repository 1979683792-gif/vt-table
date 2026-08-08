/**
 * 看板共享小组件（左栏角色卡 / 右栏世界看板共用）。
 */
import { useState } from 'react';
import type { ReactNode } from 'react';
import { motion } from 'framer-motion';
import { Eye, EyeOff } from 'lucide-react';
import { cn } from '@/lib/utils';

/* ── 小节标题 ── */
export function PanelSection({ title, extra }: { title: string; extra?: ReactNode }) {
  return (
    <div className="mb-2 flex items-center justify-between">
      <h3 className="font-serif-sc text-xs tracking-[0.2em] text-vt-dim">{title}</h3>
      {extra}
    </div>
  );
}

/* ── 空状态 ── */
export function EmptyHint({ text }: { text: string }) {
  return <p className="py-4 text-center text-xs italic text-vt-sys">{text}</p>;
}

/* ── 防剧透遮罩（design.md：blur 8px + 斜纹，点击二次确认才显示） ── */
export function Spoiler({
  children,
  label = '查看主持人情报',
  className,
}: {
  children: ReactNode;
  label?: string;
  className?: string;
}) {
  const [armed, setArmed] = useState(false); // 已点第一次，等待二次确认
  const [revealed, setRevealed] = useState(false);

  if (revealed) {
    return (
      <div className={cn('relative', className)}>
        {children}
        <button
          className="mt-1 flex items-center gap-1 text-[10px] text-vt-sys hover:text-vt-dim"
          onClick={() => {
            setRevealed(false);
            setArmed(false);
          }}
        >
          <EyeOff size={10} />
          重新遮罩
        </button>
      </div>
    );
  }

  return (
    <div className={cn('relative overflow-hidden rounded-md', className)}>
      <div className="pointer-events-none select-none" style={{ filter: 'blur(8px)' }} aria-hidden>
        {children}
      </div>
      {/* 斜纹 */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'repeating-linear-gradient(45deg, rgba(255,255,255,0.04) 0 6px, transparent 6px 12px)',
        }}
      />
      <button
        className={cn(
          'absolute inset-0 flex items-center justify-center gap-1 text-[11px] transition-colors',
          armed ? 'text-vt-accent' : 'text-vt-dim hover:text-vt',
        )}
        onClick={() => {
          if (armed) setRevealed(true);
          else {
            setArmed(true);
            window.setTimeout(() => setArmed(false), 3000);
          }
        }}
      >
        <Eye size={12} />
        {armed ? '涉及剧透，再次点击确认' : label}
      </button>
    </div>
  );
}

/* ── 世界书启停灯：蓝=常驻 / 绿=关键词 / 灰=关闭 ── */
export function WorldbookLamp({
  enabled,
  trigger,
  onClick,
}: {
  enabled: boolean;
  trigger: string;
  onClick: () => void;
}) {
  const color = !enabled ? '#6b675f' : trigger === 'constant' ? '#7d9bbd' : '#7fa77b';
  const title = !enabled
    ? '已关闭（点击启用）'
    : trigger === 'constant'
      ? '常驻注入（点击关闭）'
      : '关键词触发（点击关闭）';
  return (
    <button
      className="mt-0.5 shrink-0 rounded-full p-0.5"
      style={{ color }}
      onClick={onClick}
      title={title}
      aria-label={title}
    >
      <motion.span
        className="block h-2.5 w-2.5 rounded-full"
        style={{ background: color, boxShadow: enabled ? `0 0 6px ${color}` : 'none' }}
        animate={enabled ? { opacity: [1, 0.55, 1] } : { opacity: 0.6 }}
        transition={enabled ? { duration: 2.4, repeat: Infinity, ease: 'easeInOut' } : undefined}
      />
    </button>
  );
}

/* ── 浮字（数值变化 +3 / −5 上飘，单次） ── */
export function DeltaFloat({ delta }: { delta: number }) {
  return (
    <motion.span
      className="font-dice pointer-events-none absolute -top-1 right-0 whitespace-nowrap text-xs font-bold"
      style={{ color: delta < 0 ? 'var(--vt-fail)' : 'var(--vt-success)' }}
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: [0, 1, 1, 0], y: -22 }}
      transition={{ duration: 1.2, ease: 'easeOut' }}
    >
      {delta > 0 ? `+${delta}` : `−${Math.abs(delta)}`}
    </motion.span>
  );
}
