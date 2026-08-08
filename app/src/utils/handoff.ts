/**
 * 换对话交接提示词：头部说明 + 复用 assemble() 的完整 11 层输出。
 * 用户在 Kimi 开启新对话后粘贴此文本，新对话即可无缝接任主持。
 */
import { assemble } from '@/prompt/assemble';
import type { AssembleOptions } from '@/prompt/assemble';
import type { Campaign, ChatMessage } from '@/types';

export const HANDOFF_HEADER =
  '【跑团交接】这是一场正在进行的跑团，你是接任的主持人。以下为完整世界状态与剧情摘要，请无缝继续主持，并从玩家的下一条行动开始回复。严格遵守先前的主持人准则与 KTP 协议。';

export const HANDOFF_INPUT = '（交接完成，等待我的行动）';

export function buildHandoffPrompt(
  campaign: Campaign,
  chatHistory: ChatMessage[],
  opts: AssembleOptions = {},
): string {
  // 交接恒为 full：新对话需要完整 11 层注入
  const result = assemble(campaign, chatHistory, HANDOFF_INPUT, { ...opts, mode: 'full' });
  return `${HANDOFF_HEADER}\n\n${result.text}`;
}
