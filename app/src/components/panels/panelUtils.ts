/**
 * 看板共享纯函数与常量（无组件导出）。
 */
import { nanoid } from 'nanoid';
import type { AssetRef } from '@/types';

/* ── 文件 → dataURL（FileReader） ── */
export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

/** 生成头像/背景 AssetRef */
export function makeAsset(
  kind: AssetRef['kind'],
  dataUrl: string,
  extra?: Partial<AssetRef>,
): AssetRef {
  return { id: nanoid(8), kind, dataUrl, ...extra };
}

/* ── 复制到剪贴板 ── */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      return true;
    } catch {
      return false;
    }
  }
}

/* ── 态度阶段徽章配色 ── */
export const ATTITUDE_COLORS: Record<string, string> = {
  敌对: '#b0544f',
  警惕: '#c98f4a',
  中立: '#6b675f',
  友善: '#7fa77b',
  信赖: '#c9a86a',
};

export const EMOTION_LABELS: Record<string, string> = {
  calm: '平静',
  happy: '愉悦',
  angry: '愤怒',
  fear: '恐惧',
  sad: '悲伤',
  surprised: '惊讶',
  hurt: '受伤',
  scheming: '盘算',
};

/* ── 任务状态配色 ── */
export const QUEST_STATUS: Record<string, { label: string; color: string }> = {
  locked: { label: '未触发', color: '#6b675f' },
  active: { label: '进行中', color: '#c9a86a' },
  completed: { label: '已完成', color: '#7fa77b' },
  failed: { label: '失败', color: '#b0544f' },
};

/** 资源默认配色：HP 红 / SAN 蓝 / MP 紫 / 金钱金 */
export function resourceColor(key: string, color?: string): string {
  if (color) return color;
  const k = key.toLowerCase();
  if (k === 'hp' || k.includes('生命') || k.includes('体力')) return '#b0544f';
  if (k === 'san' || k.includes('理智')) return '#7d9bbd';
  if (k === 'mp' || k.includes('魔')) return '#8a6fae';
  if (k === 'gp' || k.includes('金') || k.includes('钱')) return '#c9a86a';
  return 'var(--vt-accent)';
}
