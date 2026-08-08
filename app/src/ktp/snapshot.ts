/**
 * 楼层快照（R6.1）：创建与回滚 campaign 可变状态子集。
 */
import { nanoid } from 'nanoid';
import type { Campaign, StateSnapshot, SnapshotState } from '@/types';

const SNAPSHOT_KEYS = [
  'pc',
  'npcs',
  'quests',
  'clues',
  'variables',
  'scene',
  'memos',
  'summary',
  'timeline',
] as const;

export function createSnapshot(campaign: Campaign, floor: number): StateSnapshot {
  const state = {} as SnapshotState;
  for (const k of SNAPSHOT_KEYS) {
    (state as unknown as Record<string, unknown>)[k] = structuredClone(campaign[k]);
  }
  return {
    id: nanoid(10),
    campaignId: campaign.id,
    floor,
    createdAt: Date.now(),
    state,
  };
}

/** 将快照状态回滚进 campaign，返回新 campaign（深拷贝，不改动入参） */
export function rollbackToSnapshot(campaign: Campaign, snapshot: StateSnapshot): Campaign {
  const next = structuredClone(campaign);
  for (const k of SNAPSHOT_KEYS) {
    (next as unknown as Record<string, unknown>)[k] = structuredClone(snapshot.state[k]);
  }
  return next;
}
