/**
 * 自动摘要（L2 章节摘要层）的请求构建与校验（纯函数，可单测）。
 * 需求文档 §4.2：保留设定/角色关系/未完成任务，删除语气/琐事/氛围，
 * 格式【设定】【剧情进展】【待解决】，≤800 汉字。
 */
import type { ApiMessage } from './apiMessages';
import type { Campaign } from '@/types';

export const SUMMARY_PROMPT_VERSION = 'v1';

/** 摘要长度上限（汉字，注入 prompt 的硬约束） */
export const SUMMARY_CHAR_LIMIT = 800;

/**
 * 构建摘要请求：system 定角色与输出纪律，user 按文档 §4.2 模板填充
 * （旧摘要 + 对话历史由调用方按 conversationStartFloor 切片后 decode 拼接）。
 */
export function buildSummaryRequest(campaign: Campaign, historyText: string): ApiMessage[] {
  const user = `基于以下对话历史，生成一份剧情摘要。

【摘要要求】
1. 保留项（必须完整）：
   - 所有世界观设定、角色关系、重要道具
   - 当前未解决的主线任务和支线任务
   - 角色当前状态（HP、物品、关键决策）

2. 删除项（彻底去除）：
   - 具体对话语气、心理描写细节
   - 已完成的琐事、重复场景描写
   - 过渡性、氛围性文字

3. 格式规范：
   【设定】：核心世界观、角色关系、重要道具（简明列表）
   【剧情进展】：关键事件按时间线简述
   【待解决】：未完成任务、悬念、角色当前处境

4. 长度限制：严格控制在 ${SUMMARY_CHAR_LIMIT} 汉字以内。

【旧摘要】
${campaign.summary || '（无）'}

【对话历史】
${historyText || '（暂无）'}`;

  return [
    {
      role: 'system',
      content:
        '你是一位资深跑团主持人助理，擅长剧情梳理与信息归档。只输出摘要内容，不要解释、不要问候。',
    },
    { role: 'user', content: user },
  ];
}

/**
 * L1 永久设定关键词清单：战役名 + 角色名 + 活着的 NPC 名 + active 任务名 + 常驻世界书条目名。
 * （导出供剧情档案弹窗展示同一份清单。）
 */
export function l1Keywords(campaign: Campaign): string[] {
  const names: string[] = [campaign.name, campaign.pc.name];
  for (const n of campaign.npcs) if (n.alive) names.push(n.name);
  for (const q of campaign.quests) if (q.status === 'active') names.push(q.name);
  for (const e of campaign.worldbook) if (e.enabled && e.trigger === 'constant') names.push(e.name);
  return names.filter((s) => !!s && !!s.trim());
}

/**
 * 校验摘要是否保住 L1 关键词（需求 §4.3 校验步）；缺失的以【设定补遗】追加，返回补全后文本。
 */
export function validateSummary(summary: string, campaign: Campaign): { text: string; missing: string[] } {
  const text = summary.trim();
  const missing = l1Keywords(campaign).filter((k) => !text.includes(k));
  if (missing.length === 0) return { text, missing };
  return { text: `${text}\n【设定补遗】${missing.join('、')}`, missing };
}
