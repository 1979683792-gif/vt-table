/**
 * 交接提示词测试：交接头部 + assemble 各层出现在输出中。
 */
import { describe, it, expect } from 'vitest';
import type { ChatMessage } from '@/types';
import { newCampaign } from '@/stores/campaignStore';
import { buildHandoffPrompt, HANDOFF_HEADER, HANDOFF_INPUT } from './handoff';

function msg(floor: number, role: ChatMessage['role'], content: string): ChatMessage {
  return { id: `m${floor}`, floor, role, content, time: Date.now() };
}

describe('buildHandoffPrompt', () => {
  it('包含交接头部、assemble 层标题与交接输入', () => {
    const c = newCampaign('交接测试', 'coc7');
    c.tone = '测试基调';
    c.summary = '此前摘要。';
    c.pc.name = '测试员';
    c.scene.location = '旧宅';
    const history = [msg(1, 'user', '我推开门。'), msg(2, 'assistant', '门后一片漆黑。')];

    const text = buildHandoffPrompt(c, history);

    expect(text.startsWith(HANDOFF_HEADER)).toBe(true);
    // assemble 各层标题
    for (const layer of [
      '【主持人准则】',
      '【战役基调】',
      '【当前场景】',
      '【玩家角色卡】',
      '【长期记忆】',
      '【近期对话】',
      '【输出指令】',
      '【玩家本轮行动】',
    ]) {
      expect(text).toContain(layer);
    }
    expect(text).toContain(HANDOFF_INPUT);
    expect(text).toContain('旧宅');
    expect(text).toContain('我推开门。');
    expect(text).toContain('此前摘要。');
  });

  it('空历史也能生成', () => {
    const c = newCampaign('空团', 'dnd5e');
    const text = buildHandoffPrompt(c, []);
    expect(text.startsWith(HANDOFF_HEADER)).toBe(true);
    expect(text).toContain(HANDOFF_INPUT);
  });
});
