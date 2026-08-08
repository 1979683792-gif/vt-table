/**
 * 任务 Tab：主线/支线分组（状态四色徽章 + 里程碑勾选，手改走 upsertQuest）；
 * 线索区：已获得/未获得两区，desc 展开，linkedQuest 标注。
 */
import { useMemo, useState } from 'react';
import { Check, ChevronDown, Trash2 } from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import { useCampaignStore } from '@/stores/campaignStore';
import { useUiStore } from '@/stores/uiStore';
import type { Clue, Quest } from '@/types';
import { EmptyHint, PanelSection } from './shared';
import { QUEST_STATUS } from './panelUtils';

function QuestItem({ quest }: { quest: Quest }) {
  const upsertQuest = useCampaignStore((s) => s.upsertQuest);
  const reducedMotion = useUiStore((s) => s.reducedMotion);
  const [open, setOpen] = useState(false);
  const st = QUEST_STATUS[quest.status] ?? QUEST_STATUS.locked;
  const doneCount = quest.milestones.filter((m) => m.done).length;

  return (
    <li className="rounded-md border border-white/5 bg-white/[0.03] px-2 py-1.5">
      <div className="flex items-center gap-2">
        <button className="min-w-0 flex-1 text-left" onClick={() => setOpen((v) => !v)}>
          <div className="flex items-center gap-1.5">
            <span className={`truncate text-xs ${quest.status === 'failed' ? 'text-vt-sys line-through' : 'text-vt'}`}>
              {quest.name}
            </span>
            <span
              className="shrink-0 rounded-full border px-1.5 text-[9px]"
              style={{ color: st.color, borderColor: st.color }}
            >
              {st.label}
            </span>
            {quest.milestones.length > 0 && (
              <span className="font-dice shrink-0 text-[9px] text-vt-sys">
                {doneCount}/{quest.milestones.length}
              </span>
            )}
          </div>
        </button>
        {(quest.desc || quest.milestones.length > 0) && (
          <motion.span
            className="shrink-0 text-vt-sys"
            animate={{ rotate: open ? 180 : 0 }}
            transition={{ duration: reducedMotion ? 0 : 0.2 }}
          >
            <ChevronDown size={12} />
          </motion.span>
        )}
      </div>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: reducedMotion ? 0 : 0.2 }}
            className="overflow-hidden"
          >
            <div className="mt-1.5 space-y-1 border-t border-white/5 pt-1.5">
              {quest.desc && <p className="text-[11px] leading-relaxed text-vt-dim">{quest.desc}</p>}
              {quest.milestones.length > 0 && (
                <ul className="space-y-0.5">
                  {quest.milestones.map((m, i) => (
                    <li key={i}>
                      <button
                        className="flex w-full items-center gap-1.5 text-left"
                        title="手动勾选（权威修改）"
                        onClick={() =>
                          upsertQuest({
                            ...quest,
                            milestones: quest.milestones.map((x, j) =>
                              j === i ? { ...x, done: !x.done } : x,
                            ),
                          })
                        }
                      >
                        <span
                          className="flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-sm border"
                          style={{
                            borderColor: m.done ? 'var(--vt-success)' : 'rgba(255,255,255,0.2)',
                            background: m.done ? 'var(--vt-success)' : 'transparent',
                            color: '#0d0f14',
                          }}
                        >
                          {m.done && <Check size={10} />}
                        </span>
                        <span className={`text-[11px] ${m.done ? 'text-vt-sys line-through' : 'text-vt-dim'}`}>
                          {m.name}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </li>
  );
}

const EMPTY_QUESTS: Quest[] = [];
const EMPTY_CLUES: Clue[] = [];

export default function QuestTab() {
  const quests = useCampaignStore((s) => s.campaign?.quests ?? EMPTY_QUESTS);
  const clues = useCampaignStore((s) => s.campaign?.clues ?? EMPTY_CLUES);
  const removeClue = useCampaignStore((s) => s.removeClue);
  const reducedMotion = useUiStore((s) => s.reducedMotion);
  const [openClues, setOpenClues] = useState<Record<string, boolean>>({});

  const mains = useMemo(() => quests.filter((q) => q.type === 'main'), [quests]);
  const sides = useMemo(() => quests.filter((q) => q.type === 'side'), [quests]);
  const found = useMemo(() => clues.filter((c) => c.found), [clues]);
  const unfound = useMemo(() => clues.filter((c) => !c.found), [clues]);
  const questName = (id?: string) => quests.find((q) => q.id === id)?.name;

  const clueRow = (c: (typeof clues)[number], dim: boolean) => (
    <li key={c.id} className="rounded-md border border-white/5 bg-white/[0.03] px-2 py-1">
      <div className="flex items-center gap-1.5">
        <button
          className="min-w-0 flex-1 text-left"
          onClick={() => setOpenClues((s) => ({ ...s, [c.id]: !s[c.id] }))}
        >
          <span className={`text-xs ${dim ? 'text-vt-sys' : 'text-vt'}`}>{c.name}</span>
          {c.linkedQuest && questName(c.linkedQuest) && (
            <span className="ml-1.5 rounded-full bg-vt-accent-soft px-1.5 text-[9px] text-vt-accent">
              {questName(c.linkedQuest)}
            </span>
          )}
        </button>
        {c.foundAt && <span className="shrink-0 text-[9px] text-vt-sys">{c.foundAt}</span>}
        <button
          className="shrink-0 text-vt-sys hover:text-[var(--vt-fail)]"
          title="删除线索"
          onClick={() => removeClue(c.id)}
        >
          <Trash2 size={10} />
        </button>
      </div>
      <AnimatePresence initial={false}>
        {openClues[c.id] && (
          <motion.p
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: reducedMotion ? 0 : 0.2 }}
            className="overflow-hidden text-[11px] leading-relaxed text-vt-dim"
          >
            {c.desc}
          </motion.p>
        )}
      </AnimatePresence>
    </li>
  );

  return (
    <div className="h-full overflow-y-auto px-3 pb-3 pt-3">
      <PanelSection title="主 线" />
      {mains.length === 0 ? <EmptyHint text="暂无主线任务" /> : <ul className="mb-4 space-y-1.5">{mains.map((q) => <QuestItem key={q.id} quest={q} />)}</ul>}

      <PanelSection title="支 线" />
      {sides.length === 0 ? <EmptyHint text="暂无支线任务" /> : <ul className="mb-4 space-y-1.5">{sides.map((q) => <QuestItem key={q.id} quest={q} />)}</ul>}

      <PanelSection title="线 索 · 已获得" />
      {found.length === 0 ? <EmptyHint text="尚未获得线索" /> : <ul className="mb-4 space-y-1">{found.map((c) => clueRow(c, false))}</ul>}

      <PanelSection title="线 索 · 未获得" />
      {unfound.length === 0 ? <EmptyHint text="没有待发现的线索" /> : <ul className="space-y-1">{unfound.map((c) => clueRow(c, true))}</ul>}
    </div>
  );
}
