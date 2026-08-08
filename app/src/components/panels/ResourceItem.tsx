/**
 * 资源条目渲染：bar 进度条 / number 数字 / badge 徽章。
 * 数值变化闪动 + ±n 浮字上飘（framer-motion，reducedMotion 降级）。
 * HP/SAN 低于 30% 时资源条呼吸警示。
 */
import { memo, useState } from 'react';
import { motion } from 'framer-motion';
import type { Resource } from '@/types';
import { useUiStore } from '@/stores/uiStore';
import { DeltaFloat } from './shared';
import { resourceColor } from './panelUtils';

function isVital(key: string): boolean {
  const k = key.toLowerCase();
  return k === 'hp' || k === 'san' || k.includes('生命') || k.includes('理智');
}

const ResourceItem = memo(function ResourceItem({ res }: { res: Resource }) {
  const reducedMotion = useUiStore((s) => s.reducedMotion);
  const color = resourceColor(res.key, res.color);

  // React 官方「由 props 派生前值」模式：渲染期比较并调整 state
  const [hist, setHist] = useState({ cur: res.cur, diff: 0, seq: 0 });
  if (hist.cur !== res.cur) {
    setHist({ cur: res.cur, diff: res.cur - hist.cur, seq: hist.seq + 1 });
  }
  const diff = hist.diff;

  const pct = res.max > 0 ? Math.max(0, Math.min(100, (res.cur / res.max) * 100)) : 0;
  const low = isVital(res.key) && res.max > 0 && res.cur / res.max < 0.3;

  return (
    <div className="relative">
      <div className="mb-1 flex items-baseline justify-between text-xs">
        <span className="text-vt-dim">{res.label}</span>
        <span className="font-dice relative text-vt">
          {!reducedMotion && diff !== 0 && <DeltaFloat key={hist.seq} delta={diff} />}
          {res.style === 'bar' ? (
            <>
              {res.cur}
              <span className="text-vt-sys">/{res.max}</span>
            </>
          ) : (
            res.cur
          )}
        </span>
      </div>

      {res.style === 'bar' && (
        <motion.div
          key={diff !== 0 ? `${res.key}-${res.cur}` : res.key}
          className="h-2 overflow-hidden rounded-full"
          style={{ background: 'rgba(255,255,255,0.08)' }}
          initial={reducedMotion ? false : { boxShadow: `0 0 0 1px ${color}` }}
          animate={{ boxShadow: '0 0 0 0 rgba(0,0,0,0)' }}
          transition={{ duration: 0.8 }}
        >
          <motion.div
            className="h-full rounded-full"
            style={{ background: color }}
            initial={false}
            animate={{ width: `${pct}%`, opacity: low && !reducedMotion ? [1, 0.45, 1] : 1 }}
            transition={
              low && !reducedMotion
                ? {
                    width: { type: 'spring', stiffness: 120, damping: 20 },
                    opacity: { duration: 1.6, repeat: Infinity, ease: 'easeInOut' },
                  }
                : { width: { type: 'spring', stiffness: 120, damping: 20 } }
            }
          />
        </motion.div>
      )}

      {res.style === 'badge' && (
        <span
          className="inline-block rounded-full border px-2 py-0.5 font-dice text-[11px]"
          style={{ color, borderColor: color, background: 'rgba(255,255,255,0.04)' }}
        >
          {res.label} {res.cur}
        </span>
      )}

      {low && (
        <p className="mt-0.5 text-[10px] italic" style={{ color: 'var(--vt-fail)' }}>
          {res.label} 告急
        </p>
      )}
    </div>
  );
});

export default ResourceItem;
