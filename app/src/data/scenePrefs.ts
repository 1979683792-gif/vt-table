/**
 * 表现层偏好（场景代理新增，不动核心 uiStore）：
 * - weatherFx：天气粒子层开关（spec.md R7.8.5「可关」）
 * - charBudget：提示词组装字符预算（spec.md 第 9 章，供 assemble() 的 charBudget 使用）
 * - manualBg：顶栏手动浏览选中的背景 file（spec.md R7.8.4 手动切换）
 * 持久化到 localStorage。
 */
import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';

export const DEFAULT_CHAR_BUDGET = 12000;
export const DEFAULT_WARN_CHARS = 9000;
export const DEFAULT_WARN_FLOORS = 40;

interface ScenePrefs {
  weatherFx: boolean;
  charBudget: number;
  /** 换对话提醒：本轮提示词字数阈值 */
  warnChars: number;
  /** 换对话提醒：本段对话推进楼层阈值 */
  warnFloors: number;
  /** 手动浏览选中的背景（index.json 的 file 值或 gen: id）；null = 跟随场景 */
  manualBg: string | null;

  setWeatherFx: (v: boolean) => void;
  setCharBudget: (n: number) => void;
  setWarnChars: (n: number) => void;
  setWarnFloors: (n: number) => void;
  setManualBg: (file: string | null) => void;
}

export const useScenePrefs = create<ScenePrefs>()(
  persist(
    (set) => ({
      weatherFx: true,
      charBudget: DEFAULT_CHAR_BUDGET,
      warnChars: DEFAULT_WARN_CHARS,
      warnFloors: DEFAULT_WARN_FLOORS,
      manualBg: null,

      setWeatherFx: (v) => set({ weatherFx: v }),
      setCharBudget: (n) =>
        set({ charBudget: Math.max(2000, Math.min(30000, Math.floor(n))) }),
      setWarnChars: (n) =>
        set({ warnChars: Math.max(2000, Math.min(30000, Math.floor(n))) }),
      setWarnFloors: (n) =>
        set({ warnFloors: Math.max(5, Math.min(500, Math.floor(n))) }),
      setManualBg: (file) => set({ manualBg: file }),
    }),
    {
      name: 'curtain-table-scene-prefs',
      storage: createJSONStorage(() => localStorage),
    },
  ),
);
