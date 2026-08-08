/**
 * chatStore：消息列表、楼层号、swipe 分支、编辑、回到第 N 楼。
 */
import { create } from 'zustand';
import { nanoid } from 'nanoid';
import type { ChatMessage, ChatRole } from '@/types';
import { db } from './db';
import { useCampaignStore } from './campaignStore';

type StoredMessage = ChatMessage & { campaignId: string };

interface ChatStore {
  campaignId: string | null;
  messages: ChatMessage[];

  loadMessages: (campaignId: string) => Promise<void>;
  clear: () => void;

  /** 追加消息，自动分配楼层号；返回新消息 */
  append: (msg: Omit<ChatMessage, 'id' | 'floor' | 'time'> & { time?: number }) => ChatMessage;
  updateMessage: (id: string, patch: Partial<ChatMessage>) => void;
  removeMessage: (id: string) => void;

  /** swipe：为某条 AI 消息追加分支 / 切换分支 */
  addSwipe: (id: string, content: string) => void;
  setSwipeIndex: (id: string, index: number) => void;

  /** 回到第 N 楼：截断其后消息 + 状态快照回滚（调用方保证该楼有快照则回滚） */
  rewindToFloor: (floor: number) => Promise<void>;

  /** 当前使用的 swipe 内容 */
  displayContent: (m: ChatMessage) => string;

  nextFloor: () => number;
}

function persistMsg(campaignId: string, m: ChatMessage) {
  void db.messages.put({ ...m, campaignId });
}

export const useChatStore = create<ChatStore>((set, get) => ({
  campaignId: null,
  messages: [],

  loadMessages: async (campaignId) => {
    const rows = await db.messages.where('campaignId').equals(campaignId).sortBy('floor');
    set({ campaignId, messages: rows.map(({ campaignId: _c, ...m }) => m) });
  },
  clear: () => set({ campaignId: null, messages: [] }),

  append: (msg) => {
    const { campaignId, messages } = get();
    const floor = messages.length > 0 ? Math.max(...messages.map((m) => m.floor)) + 1 : 1;
    const full: ChatMessage = {
      id: nanoid(10),
      floor,
      time: Date.now(),
      ...msg,
    };
    set({ messages: [...messages, full] });
    if (campaignId) persistMsg(campaignId, full);
    return full;
  },

  updateMessage: (id, patch) => {
    const { campaignId, messages } = get();
    const next = messages.map((m) => (m.id === id ? { ...m, ...patch } : m));
    set({ messages: next });
    const updated = next.find((m) => m.id === id);
    if (campaignId && updated) persistMsg(campaignId, updated);
  },

  removeMessage: (id) => {
    const { campaignId, messages } = get();
    set({ messages: messages.filter((m) => m.id !== id) });
    if (campaignId) void db.messages.delete(id);
  },

  addSwipe: (id, content) => {
    const { campaignId, messages } = get();
    const next = messages.map((m) => {
      if (m.id !== id) return m;
      const swipes = [...(m.swipes ?? [m.content]), content];
      return { ...m, swipes, swipeIndex: swipes.length - 1 };
    });
    set({ messages: next });
    const updated = next.find((m) => m.id === id);
    if (campaignId && updated) persistMsg(campaignId, updated);
  },

  setSwipeIndex: (id, index) => {
    const { campaignId, messages } = get();
    const next = messages.map((m) => {
      if (m.id !== id || !m.swipes) return m;
      const clamped = Math.max(0, Math.min(index, m.swipes.length - 1));
      return { ...m, swipeIndex: clamped };
    });
    set({ messages: next });
    const updated = next.find((m) => m.id === id);
    if (campaignId && updated) persistMsg(campaignId, updated);
  },

  rewindToFloor: async (floor) => {
    const { campaignId, messages } = get();
    if (!campaignId) return;
    const kept = messages.filter((m) => m.floor <= floor);
    const removed = messages.filter((m) => m.floor > floor);
    set({ messages: kept });
    await db.messages.bulkDelete(removed.map((m) => m.id));
    // 状态快照回滚：找 <= floor 的最近快照
    const snap = await db.snapshots
      .where('campaignId')
      .equals(campaignId)
      .filter((s) => s.floor <= floor)
      .last();
    if (snap) {
      await useCampaignStore.getState().rollbackTo(snap.id);
    }
    await useCampaignStore.getState().snapshotsAfter(floor);
  },

  displayContent: (m) => {
    if (m.swipes && m.swipes.length > 0) return m.swipes[m.swipeIndex ?? 0] ?? m.content;
    return m.content;
  },

  nextFloor: () => {
    const { messages } = get();
    return messages.length > 0 ? Math.max(...messages.map((m) => m.floor)) + 1 : 1;
  },
}));

export type { ChatRole };
export type { StoredMessage };
