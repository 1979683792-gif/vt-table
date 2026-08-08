/**
 * uiStore：布局/氛围/调试等 UI 偏好，写 localStorage。
 */
import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import type { MoodKey } from '@/types';

interface UiStore {
  leftCollapsed: boolean;
  rightCollapsed: boolean;
  mobileLeftOpen: boolean;
  mobileRightOpen: boolean;
  mood: MoodKey;
  reducedMotion: boolean;
  debugMode: boolean;
  replyLength: string; // 期望回复长度提示，如 "300~600 字"
  recentFloors: number; // 组装的近 N 楼数
  bgLocked: boolean; // 背景锁定（剧情移动也不换）
  pcLocked: boolean; // 人物卡锁定（结算模式外不可修改）
  settleMode: boolean; // 主神空间结算中（可临时解锁人物卡）
  /** API 模式注入场景（日常/蒙太奇/战斗；full 由 relay.sendModeOverride 单次覆盖） */
  scenePhase: 'daily' | 'montage' | 'combat';

  toggleLeft: () => void;
  toggleRight: () => void;
  setMobileLeftOpen: (v: boolean) => void;
  setMobileRightOpen: (v: boolean) => void;
  setMood: (m: MoodKey) => void;
  setReducedMotion: (v: boolean) => void;
  setDebugMode: (v: boolean) => void;
  setReplyLength: (v: string) => void;
  setRecentFloors: (n: number) => void;
  setBgLocked: (v: boolean) => void;
  setPcLocked: (v: boolean) => void;
  setSettleMode: (v: boolean) => void;
  setScenePhase: (p: 'daily' | 'montage' | 'combat') => void;
}

export const useUiStore = create<UiStore>()(
  persist(
    (set) => ({
      leftCollapsed: false,
      rightCollapsed: false,
      mobileLeftOpen: false,
      mobileRightOpen: false,
      mood: 'daily',
      reducedMotion: false,
      debugMode: false,
      replyLength: '300~600 字',
      recentFloors: 20,
      bgLocked: false,
      pcLocked: true,
      settleMode: false,
      scenePhase: 'daily',

      toggleLeft: () => set((s) => ({ leftCollapsed: !s.leftCollapsed })),
      toggleRight: () => set((s) => ({ rightCollapsed: !s.rightCollapsed })),
      setMobileLeftOpen: (v) => set({ mobileLeftOpen: v }),
      setMobileRightOpen: (v) => set({ mobileRightOpen: v }),
      setMood: (m) => set({ mood: m }),
      setReducedMotion: (v) => set({ reducedMotion: v }),
      setDebugMode: (v) => set({ debugMode: v }),
      setReplyLength: (v) => set({ replyLength: v }),
      setRecentFloors: (n) => set({ recentFloors: Math.max(1, Math.min(100, Math.floor(n))) }),
      setBgLocked: (v) => set({ bgLocked: v }),
      setPcLocked: (v) => set({ pcLocked: v }),
      setSettleMode: (v) => set({ settleMode: v }),
      setScenePhase: (p) => set({ scenePhase: p }),
    }),
    {
      name: 'curtain-table-ui',
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({
        leftCollapsed: s.leftCollapsed,
        rightCollapsed: s.rightCollapsed,
        mood: s.mood,
        reducedMotion: s.reducedMotion,
        debugMode: s.debugMode,
        replyLength: s.replyLength,
        recentFloors: s.recentFloors,
        bgLocked: s.bgLocked,
        pcLocked: s.pcLocked,
        settleMode: s.settleMode,
        scenePhase: s.scenePhase,
      }),
    },
  ),
);

/** scene.mood 自由值 → 六套色板归一化 */
export function normalizeMood(mood?: string): MoodKey {
  const m = (mood ?? '').toLowerCase();
  if (['daily', 'calm', '日常', 'tense'].includes(m)) return 'daily';
  if (['night', 'dusk', 'dawn', '夜晚'].includes(m)) return 'night';
  if (['battle', 'combat', '战斗'].includes(m)) return 'battle';
  if (['mystery', 'dread', '诡秘', '恐怖'].includes(m)) return 'mystery';
  if (['holy', 'sacred', '神圣'].includes(m)) return 'holy';
  if (['despair', '绝望', 'hopeless'].includes(m)) return 'despair';
  return 'daily';
}
