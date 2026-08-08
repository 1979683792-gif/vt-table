/**
 * Dexie 持久层：campaigns / messages / snapshots / diceLogs + 整档 JSON 导入导出。
 */
import Dexie, { type EntityTable } from 'dexie';
import type { Campaign, ChatMessage, StateSnapshot, DiceLogEntry } from '@/types';

export const db = new Dexie('curtain-table') as Dexie & {
  campaigns: EntityTable<Campaign, 'id'>;
  messages: EntityTable<ChatMessage & { campaignId: string }, 'id'>;
  snapshots: EntityTable<StateSnapshot, 'id'>;
  diceLogs: EntityTable<DiceLogEntry, 'id'>;
};

db.version(1).stores({
  campaigns: 'id, name, lastPlayedAt',
  messages: 'id, campaignId, floor',
  snapshots: 'id, campaignId, floor',
  diceLogs: 'id, campaignId, time',
});

/* ── 整档导出/导入 ── */

export interface ExportBundle {
  app: 'curtain-table';
  version: 1;
  exportedAt: number;
  campaign: Campaign;
  messages: ChatMessage[];
  snapshots: StateSnapshot[];
  diceLogs: DiceLogEntry[];
}

export async function exportCampaign(campaignId: string): Promise<ExportBundle> {
  const campaign = await db.campaigns.get(campaignId);
  if (!campaign) throw new Error('战役不存在');
  const [messages, snapshots, diceLogs] = await Promise.all([
    db.messages.where('campaignId').equals(campaignId).sortBy('floor'),
    db.snapshots.where('campaignId').equals(campaignId).toArray(),
    db.diceLogs.where('campaignId').equals(campaignId).sortBy('time'),
  ]);
  return {
    app: 'curtain-table',
    version: 1,
    exportedAt: Date.now(),
    campaign,
    messages: messages.map(({ campaignId: _cid, ...m }) => m),
    snapshots,
    diceLogs,
  };
}

/** 导入校验后落库；若 id 冲突则覆盖 */
export async function importCampaign(bundle: unknown): Promise<Campaign> {
  const b = bundle as Partial<ExportBundle>;
  if (!b || typeof b !== 'object') throw new Error('导入文件格式错误');
  if (b.app !== 'curtain-table') throw new Error('不是帷幕 Table 的导出文件');
  const c = b.campaign as Campaign | undefined;
  if (!c || typeof c.id !== 'string' || typeof c.name !== 'string' || !c.pc || !c.scene) {
    throw new Error('战役数据不完整');
  }
  const messages = Array.isArray(b.messages) ? b.messages : [];
  const snapshots = Array.isArray(b.snapshots) ? b.snapshots : [];
  const diceLogs = Array.isArray(b.diceLogs) ? b.diceLogs : [];
  await db.transaction('rw', [db.campaigns, db.messages, db.snapshots, db.diceLogs], async () => {
    await db.campaigns.put(c);
    await db.messages.where('campaignId').equals(c.id).delete();
    await db.messages.bulkPut(messages.map((m) => ({ ...m, campaignId: c.id })));
    await db.snapshots.where('campaignId').equals(c.id).delete();
    await db.snapshots.bulkPut(snapshots);
    await db.diceLogs.where('campaignId').equals(c.id).delete();
    await db.diceLogs.bulkPut(diceLogs);
  });
  return c;
}

export async function deleteCampaignData(campaignId: string): Promise<void> {
  await db.transaction('rw', [db.campaigns, db.messages, db.snapshots, db.diceLogs], async () => {
    await db.campaigns.delete(campaignId);
    await db.messages.where('campaignId').equals(campaignId).delete();
    await db.snapshots.where('campaignId').equals(campaignId).delete();
    await db.diceLogs.where('campaignId').equals(campaignId).delete();
  });
}
