/**
 * diceStore：骰子日志、快捷骰、明/暗骰执行与判定、暗骰揭晓。
 */
import { create } from 'zustand';
import { nanoid } from 'nanoid';
import type { DiceLogEntry, CheckResult, QuickCommand } from '@/types';
import { roll, judge } from '@/engine/dice';
import type { RollOutcome } from '@/engine/dice';
import { db } from './db';
import { QUICK_COMMAND_PRESETS } from '@/data/quickCommands';

export interface DiceExecResult {
  entry: DiceLogEntry;
  outcome: RollOutcome;
  check?: CheckResult;
}

interface DiceStore {
  campaignId: string | null;
  logs: DiceLogEntry[];
  quickCommands: QuickCommand[];

  loadLogs: (campaignId: string) => Promise<void>;
  clear: () => void;

  /**
   * 执行一次掷骰。rule 缺省时只掷不判定。
   * hidden 模式 revealed=false（玩家侧打码，可手动揭晓）。
   */
  execute: (opts: {
    label: string;
    expr: string;
    rule?: string;
    target?: number;
    mode: 'open' | 'hidden';
  }) => DiceExecResult;

  /** 暗骰揭晓（玩家手动） */
  reveal: (id: string) => void;
  removeLog: (id: string) => void;
  clearLogs: () => Promise<void>;

  setQuickCommands: (cmds: QuickCommand[]) => void;
}

export const useDiceStore = create<DiceStore>((set, get) => {
  const persist = (entry: DiceLogEntry) => {
    void db.diceLogs.put(entry);
  };

  return {
    campaignId: null,
    logs: [],
    quickCommands: QUICK_COMMAND_PRESETS,

    loadLogs: async (campaignId) => {
      const logs = await db.diceLogs.where('campaignId').equals(campaignId).sortBy('time');
      set({ campaignId, logs });
    },
    clear: () => set({ campaignId: null, logs: [] }),

    execute: ({ label, expr, rule, target, mode }) => {
      const outcome = roll(expr);
      let level: CheckResult['level'] | undefined;
      if (rule) level = judge(rule, outcome.total, target, outcome.natural);
      const entry: DiceLogEntry = {
        id: nanoid(10),
        campaignId: get().campaignId ?? '',
        time: Date.now(),
        label,
        expr,
        rolls: outcome.rolls,
        total: outcome.total,
        target,
        level,
        mode,
        revealed: mode === 'open',
      };
      set({ logs: [...get().logs, entry] });
      if (entry.campaignId) persist(entry);
      const check: CheckResult | undefined = level
        ? { label, expr, roll: outcome.total, target, level }
        : undefined;
      return { entry, outcome, check };
    },

    reveal: (id) => {
      const next = get().logs.map((l) => (l.id === id ? { ...l, revealed: true } : l));
      set({ logs: next });
      const updated = next.find((l) => l.id === id);
      if (updated) persist(updated);
    },

    removeLog: (id) => {
      set({ logs: get().logs.filter((l) => l.id !== id) });
      void db.diceLogs.delete(id);
    },

    clearLogs: async () => {
      const cid = get().campaignId;
      set({ logs: [] });
      if (cid) await db.diceLogs.where('campaignId').equals(cid).delete();
    },

    setQuickCommands: (cmds) => set({ quickCommands: cmds }),
  };
});
