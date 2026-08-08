/**
 * 顶栏快捷骰（spec.md 4.1）：d4/d6/d8/d10/d12/d20/d100 随点随掷。
 * 纯趣味不进剧情，但仍记骰子日志（mode=open，label='快捷骰'）。
 */
import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Dices } from 'lucide-react';
import { QUICK_DICE } from '@/engine/dice';
import { useDiceStore } from '@/stores/diceStore';
import { useCampaignStore } from '@/stores/campaignStore';
import { useIsDesktop } from '@/hooks/use-media';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

interface LastRoll {
  expr: string;
  total: number;
  rolls: number[];
  at: number;
}

export default function QuickDice() {
  const isDesktop = useIsDesktop();
  const campaignId = useCampaignStore((s) => s.campaign?.id);
  const diceCampaignId = useDiceStore((s) => s.campaignId);
  const loadLogs = useDiceStore((s) => s.loadLogs);
  const execute = useDiceStore((s) => s.execute);
  const [last, setLast] = useState<LastRoll | null>(null);

  // 确保骰子日志挂在当前战役下（execute 仅在 campaignId 匹配时持久化）
  useEffect(() => {
    if (campaignId && diceCampaignId !== campaignId) void loadLogs(campaignId);
  }, [campaignId, diceCampaignId, loadLogs]);

  const quickRoll = (expr: string) => {
    try {
      const { outcome, entry } = execute({ label: '快捷骰', expr, mode: 'open' });
      setLast({ expr, total: outcome.total, rolls: outcome.rolls, at: entry.time });
    } catch {
      // 表达式合法，理论上不会失败；静默兜底
    }
  };

  const diceButtons = (
    <div className="flex items-center gap-1">
      {QUICK_DICE.map((d) => (
        <button
          key={d}
          onClick={() => quickRoll(d)}
          className="rounded-md px-1.5 py-1 font-dice text-[11px] text-vt-dim transition-colors hover:bg-vt-accent-soft hover:text-vt-accent"
          title={`掷 ${d}`}
        >
          {d}
        </button>
      ))}
    </div>
  );

  return (
    <div className="relative flex items-center">
      {isDesktop ? (
        diceButtons
      ) : (
        <Popover>
          <PopoverTrigger asChild>
            <button className="rounded-md p-2 text-vt-dim hover:text-vt" aria-label="快捷骰">
              <Dices size={17} />
            </button>
          </PopoverTrigger>
          <PopoverContent className="glass-panel w-auto border-vt-accent p-2" align="end">
            <div className="grid grid-cols-4 gap-1">{diceButtons}</div>
          </PopoverContent>
        </Popover>
      )}

      {/* 结果小浮层 */}
      <AnimatePresence>
        {last && (
          <motion.div
            key={last.at}
            initial={{ opacity: 0, y: -6, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4 }}
            transition={{ duration: 0.25 }}
            className="glass-panel-accent absolute right-0 top-full z-30 mt-2 min-w-[120px] px-3 py-2 text-center"
            onAnimationComplete={() => {
              // 4 秒后自动消失
              window.setTimeout(() => {
                setLast((cur) => (cur && cur.at === last.at ? null : cur));
              }, 4000);
            }}
          >
            <div className="font-dice text-2xl text-vt-accent">{last.total}</div>
            <div className="mt-0.5 font-dice text-[10px] text-vt-sys">
              {last.expr} = [{last.rolls.join(', ')}]
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
