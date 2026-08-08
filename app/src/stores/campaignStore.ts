/**
 * campaignStore：当前战役完整状态 + KTP 应用 + 快照 + 看板 CRUD。
 * 所有变更即时写入 Dexie。
 */
import { create } from 'zustand';
import { nanoid } from 'nanoid';
import type {
  Campaign,
  PlayerCharacter,
  NPC,
  Quest,
  Clue,
  WorldbookEntry,
  MemoNote,
  StateDiff,
  StateSnapshot,
  RuleSystem,
} from '@/types';
import type { KtpStateOp, KtpScene, KtpMemoNote, KtpInit } from '@/ktp/schema';
import { applyStateOps, affectionToStage } from '@/ktp/apply';
import { createSnapshot, rollbackToSnapshot } from '@/ktp/snapshot';
import { db } from './db';

export function emptyPc(): PlayerCharacter {
  return {
    name: '调查员',
    persona: '',
    attributes: {},
    skills: {},
    resources: [],
    inventory: [],
    statusEffects: [],
  };
}

export function newCampaign(name: string, ruleSystem: RuleSystem): Campaign {
  return {
    id: nanoid(10),
    name,
    ruleSystem,
    createdAt: Date.now(),
    lastPlayedAt: Date.now(),
    summary: '',
    variables: {},
    tone: '',
    pc: emptyPc(),
    npcs: [],
    quests: [],
    clues: [],
    worldbook: [],
    memos: [],
    timeline: [],
    scene: { location: '', time: '', mood: 'daily' },
    assets: [],
  };
}

interface CampaignStore {
  campaign: Campaign | null;
  loading: boolean;

  load: (id: string) => Promise<boolean>;
  unload: () => void;
  create: (name: string, ruleSystem: RuleSystem) => Promise<Campaign>;
  save: (c: Campaign) => Promise<void>;

  /** ktp_state 应用（R5.3：失败的 op 跳过），返回中文 diffs */
  applyState: (ops: KtpStateOp[]) => StateDiff[];
  applyScene: (scene: KtpScene) => void;
  applyMemo: (notes: KtpMemoNote[]) => MemoNote[];
  applySummary: (summary: string) => void;

  /** 楼层快照（R6.1） */
  snapshotAt: (floor: number) => StateSnapshot | null;
  rollbackTo: (snapshotId: string) => Promise<boolean>;
  snapshotsAfter: (floor: number) => Promise<void>; // 删除 floor 之后的快照

  /** 手改角色卡（权威覆盖 R7.3.4） */
  updatePc: (patch: Partial<PlayerCharacter>) => void;
  updateCampaignMeta: (patch: Partial<Pick<Campaign, 'name' | 'tone' | 'summary'>>) => void;

  /** 世界书/NPC/任务/线索/备忘 CRUD */
  upsertWorldbook: (entry: WorldbookEntry) => void;
  removeWorldbook: (id: string) => void;
  upsertNpc: (npc: NPC) => void;
  removeNpc: (id: string) => void;
  upsertQuest: (quest: Quest) => void;
  removeQuest: (id: string) => void;
  upsertClue: (clue: Clue) => void;
  removeClue: (id: string) => void;
  upsertMemo: (memo: MemoNote) => void;
  removeMemo: (id: string) => void;
}

function persist(c: Campaign | null) {
  if (c) void db.campaigns.put({ ...c, lastPlayedAt: Date.now() });
}

function upsertById<T extends { id: string }>(arr: T[], item: T): T[] {
  const idx = arr.findIndex((x) => x.id === item.id);
  if (idx === -1) return [...arr, item];
  const next = arr.slice();
  next[idx] = item;
  return next;
}

export const useCampaignStore = create<CampaignStore>((set, get) => {
  /** 通用修改入口：setCampaign 修改并持久化 */
  const mutate = (fn: (c: Campaign) => Campaign) => {
    const cur = get().campaign;
    if (!cur) return;
    const next = fn(structuredClone(cur));
    next.lastPlayedAt = Date.now();
    set({ campaign: next });
    persist(next);
  };

  return {
    campaign: null,
    loading: false,

    load: async (id) => {
      set({ loading: true });
      const c = await db.campaigns.get(id);
      set({ campaign: c ?? null, loading: false });
      return !!c;
    },
    unload: () => set({ campaign: null }),
    create: async (name, ruleSystem) => {
      const c = newCampaign(name, ruleSystem);
      await db.campaigns.put(c);
      set({ campaign: c });
      return c;
    },
    save: async (c) => {
      await db.campaigns.put(c);
      set({ campaign: c });
    },

    applyState: (ops) => {
      const cur = get().campaign;
      if (!cur) return [];
      const { campaign: next, diffs } = applyStateOps(cur, ops);
      next.lastPlayedAt = Date.now();
      set({ campaign: next });
      persist(next);
      return diffs;
    },

    applyScene: (scene) => {
      mutate((c) => {
        c.scene = { ...c.scene, ...scene };
        return c;
      });
    },

    applyMemo: (notes) => {
      const added: MemoNote[] = notes.map((n) => ({
        id: nanoid(8),
        target: n.target,
        content: n.content,
        reveal_when: n.reveal_when,
        createdAt: Date.now(),
      }));
      if (added.length > 0) {
        mutate((c) => {
          c.memos = [...c.memos, ...added];
          return c;
        });
      }
      return added;
    },

    applySummary: (summary) => {
      mutate((c) => {
        c.summary = summary;
        return c;
      });
    },

    snapshotAt: (floor) => {
      const cur = get().campaign;
      if (!cur) return null;
      const snap = createSnapshot(cur, floor);
      void db.snapshots.put(snap);
      return snap;
    },

    rollbackTo: async (snapshotId) => {
      const cur = get().campaign;
      if (!cur) return false;
      const snap = await db.snapshots.get(snapshotId);
      if (!snap || snap.campaignId !== cur.id) return false;
      const next = rollbackToSnapshot(cur, snap);
      next.lastPlayedAt = Date.now();
      set({ campaign: next });
      persist(next);
      return true;
    },

    snapshotsAfter: async (floor) => {
      const cur = get().campaign;
      if (!cur) return;
      await db.snapshots.where('campaignId').equals(cur.id).and((s) => s.floor > floor).delete();
    },

    updatePc: (patch) => {
      mutate((c) => {
        c.pc = { ...c.pc, ...patch };
        return c;
      });
    },

    updateCampaignMeta: (patch) => {
      mutate((c) => ({ ...c, ...patch }));
    },

    upsertWorldbook: (entry) =>
      mutate((c) => {
        c.worldbook = upsertById(c.worldbook, entry);
        return c;
      }),
    removeWorldbook: (id) =>
      mutate((c) => {
        c.worldbook = c.worldbook.filter((e) => e.id !== id);
        return c;
      }),
    upsertNpc: (npc) =>
      mutate((c) => {
        const withStage = { ...npc, attitudeStage: affectionToStage(npc.affection) };
        c.npcs = upsertById(c.npcs, withStage);
        return c;
      }),
    removeNpc: (id) =>
      mutate((c) => {
        c.npcs = c.npcs.filter((n) => n.id !== id);
        return c;
      }),
    upsertQuest: (quest) =>
      mutate((c) => {
        c.quests = upsertById(c.quests, quest);
        return c;
      }),
    removeQuest: (id) =>
      mutate((c) => {
        c.quests = c.quests.filter((q) => q.id !== id);
        return c;
      }),
    upsertClue: (clue) =>
      mutate((c) => {
        c.clues = upsertById(c.clues, clue);
        return c;
      }),
    removeClue: (id) =>
      mutate((c) => {
        c.clues = c.clues.filter((x) => x.id !== id);
        return c;
      }),
    upsertMemo: (memo) =>
      mutate((c) => {
        c.memos = upsertById(c.memos, memo);
        return c;
      }),
    removeMemo: (id) =>
      mutate((c) => {
        c.memos = c.memos.filter((m) => m.id !== id);
        return c;
      }),
  };
});

/** ktp_init（开局向导）：把 AI 生成的世界书/NPC 填充进当前战役 */
export function applyKtpInit(c: Campaign, init: KtpInit): Campaign {
  const next = structuredClone(c);
  for (const w of init.worldbook) {
    next.worldbook.push({
      id: nanoid(8),
      name: w.name,
      enabled: true,
      group: w.group,
      trigger: w.trigger,
      keywords: w.keywords,
      probability: 100,
      priority: w.priority,
      depth: 4,
      content: w.content,
    });
  }
  for (const n of init.npcs) {
    next.npcs.push({
      id: nanoid(8),
      name: n.name,
      publicInfo: {
        appearance: n.appearance,
        personality: n.personality,
        occupation: n.occupation,
        location: n.location,
      },
      secret: { motive: n.motive, secrets: n.secrets, fears: n.fears, agenda: n.agenda },
      affection: n.affection,
      attitudeStage: affectionToStage(n.affection),
      relations: [],
      emotion: 'calm',
      alive: true,
    });
  }
  return next;
}
