import { describe, expect, it } from 'vitest';
import { buildInitPrompt, buildOpeningPrompt, KTP_INIT_SAMPLE, KTP_SCENE_SAMPLE } from './wizardPrompts';
import { parseKtpBlocks } from '@/ktp/parser';
import { emptyPc } from '@/stores/campaignStore';

describe('wizardPrompts 开局向导提示词', () => {
  it('初始化提示词：包含世界描述、ktp_init 样例与数量要求', () => {
    const p = buildInitPrompt({
      worldDesc: '海边小镇接连失踪',
      tone: '克苏鲁基调',
      ruleLabel: 'COC 7版',
      pcName: '张明',
    });
    expect(p).toContain('海边小镇接连失踪');
    expect(p).toContain('5~10 条世界书');
    expect(p).toContain('2~3 个初始 NPC');
    expect(p).toContain('```ktp_init');
    expect(p).toContain('motive');
  });

  it('ktp_init 样例可被 parseKtpBlocks 解析为合法块', () => {
    const r = parseKtpBlocks(KTP_INIT_SAMPLE);
    expect(r.errors).toHaveLength(0);
    expect(r.blocks).toHaveLength(1);
    expect(r.blocks[0].kind).toBe('ktp_init');
  });

  it('ktp_scene 样例可被 parseKtpBlocks 解析为合法块', () => {
    const r = parseKtpBlocks(KTP_SCENE_SAMPLE);
    expect(r.errors).toHaveLength(0);
    expect(r.blocks[0].kind).toBe('ktp_scene');
  });

  it('开场提示词：包含角色卡与 ktp_scene 要求', () => {
    const pc = { ...emptyPc(), name: '张明', attributes: { 力量: 60 }, skills: { 侦查: 45 } };
    const p = buildOpeningPrompt({
      campaignName: '印斯茅斯之影',
      tone: '克苏鲁基调',
      ruleLabel: 'COC 7版',
      pc,
      worldDesc: '海边小镇',
    });
    expect(p).toContain('印斯茅斯之影');
    expect(p).toContain('张明');
    expect(p).toContain('力量60');
    expect(p).toContain('侦查45');
    expect(p).toContain('```ktp_scene');
    expect(p).toContain('开场正文');
  });
});
