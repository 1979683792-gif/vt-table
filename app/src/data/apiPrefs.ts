/**
 * 外接 API 游玩模式偏好（OpenAI 兼容接口，如 Moonshot/Kimi API）。
 * 仅存本地浏览器 localStorage，不上传任何服务器。
 */
import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';

export const DEFAULT_BASE_URL = 'https://api.moonshot.cn/v1';
export const DEFAULT_MODEL = 'moonshot-v1-8k';

export type ThinkingMode = 'default' | 'enabled' | 'disabled';
/** 上下文规模：省流=历史预算六折 / 标准 / 充裕=1.5 倍（prompt/apiMessages.HISTORY_CHAR_BUDGET 系数） */
export type ContextScale = 'saver' | 'standard' | 'roomy';

interface ApiPrefs {
  /** 启用 API 直连游玩模式（false = 联动粘贴模式） */
  enabled: boolean;
  baseUrl: string;
  apiKey: string;
  model: string;
  /** 思考模式：'default' 不传递字段（DeepSeek V4 默认开启思考） */
  thinking: ThinkingMode;
  /** 上下文规模：控制每轮发送的历史对话长度（token 大头） */
  contextScale: ContextScale;
  /** 自动摘要：每 N 轮或上下文超阈值时自动整理剧情为长期记忆并清理历史（仅 API 模式） */
  autoSummary: boolean;
  /** 自动摘要轮次上限（达到即触发） */
  summaryRoundLimit: number;
  /** 自动摘要 token 阈值（上轮注入估算达到即触发） */
  summaryTokenLimit: number;

  setEnabled: (v: boolean) => void;
  setBaseUrl: (v: string) => void;
  setApiKey: (v: string) => void;
  setModel: (v: string) => void;
  setThinking: (v: ThinkingMode) => void;
  setContextScale: (v: ContextScale) => void;
  setAutoSummary: (v: boolean) => void;
  setSummaryRoundLimit: (v: number) => void;
  setSummaryTokenLimit: (v: number) => void;
}

export const useApiPrefs = create<ApiPrefs>()(
  persist(
    (set) => ({
      enabled: false,
      baseUrl: DEFAULT_BASE_URL,
      apiKey: '',
      model: DEFAULT_MODEL,
      thinking: 'default',
      contextScale: 'standard',
      autoSummary: true,
      summaryRoundLimit: 15,
      summaryTokenLimit: 8000,

      setEnabled: (v) => set({ enabled: v }),
      setBaseUrl: (v) => set({ baseUrl: v.trim() }),
      setApiKey: (v) => set({ apiKey: v.trim() }),
      setModel: (v) => set({ model: v.trim() }),
      setThinking: (v) => set({ thinking: v }),
      setContextScale: (v) => set({ contextScale: v }),
      setAutoSummary: (v) => set({ autoSummary: v }),
      setSummaryRoundLimit: (v) => set({ summaryRoundLimit: Math.max(1, Math.floor(v) || 15) }),
      setSummaryTokenLimit: (v) => set({ summaryTokenLimit: Math.max(500, Math.floor(v) || 8000) }),
    }),
    {
      name: 'curtain-table-api-prefs',
      storage: createJSONStorage(() => localStorage),
    },
  ),
);
