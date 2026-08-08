/**
 * 角色卡（curtain-pc）导入导出测试：完整往返 / 坏档中文错误。
 */
import { describe, it, expect } from 'vitest';
import type { PlayerCharacter } from '@/types';
import { importPcCard, isPcCard, PC_CARD_FORMAT } from './pcCard';

const FULL_PC: PlayerCharacter = {
  name: '薇拉·桑托斯',
  avatar: 'data:image/png;base64,xyz',
  persona: '退役海军，右臂有旧伤。',
  className: '法师',
  race: '人类',
  level: 5,
  spells: ['魔法飞弹', '护盾术', '迷踪步'],
  attributes: { 力量: 10, 敏捷: 14, 体质: 12, 智力: 17, 感知: 11, 魅力: 9 },
  skills: { 奥秘: 5, 察觉: 2, 隐匿: 3 },
  resources: [
    { key: 'hp', label: 'HP', cur: 21, max: 38, style: 'bar', color: '#b0544f' },
    { key: 'mp', label: '法力', cur: 18, max: 26, style: 'bar' },
    { key: 'luck', label: '幸运币', cur: 3, max: 3, style: 'badge' },
  ],
  inventory: [
    { name: '银质匕首', qty: 1, note: '家传' },
    { name: '治疗药剂', qty: 3 },
  ],
  statusEffects: [{ name: '流血', remain: 2, desc: '每轮 -1 HP' }],
};

function roundTripCard(pc: PlayerCharacter = FULL_PC) {
  return {
    format: PC_CARD_FORMAT,
    version: 1,
    exportedAt: 1720000000000,
    ruleSystem: 'bloodmage',
    pc,
  };
}

describe('pcCard 角色卡导入导出', () => {
  it('完整往返：字段全量保留（成长后的 cur 如实记录）', () => {
    const { pc, ruleSystem } = importPcCard(roundTripCard());
    expect(ruleSystem).toBe('bloodmage');
    expect(pc).toEqual(FULL_PC); // avatar/spells/inventory/statusEffects/resources.cur 全保留
  });

  it('最小卡：缺省字段补默认值，未知键透传忽略', () => {
    const card = {
      format: PC_CARD_FORMAT,
      version: 1,
      ruleSystem: 'coc7',
      _readme: '说明性键',
      pc: { name: '调查员', extra: 'unknown' },
    };
    const { pc } = importPcCard(card);
    expect(pc.name).toBe('调查员');
    expect(pc.persona).toBe('');
    expect(pc.attributes).toEqual({});
    expect(pc.resources).toEqual([]);
    expect(pc.inventory).toEqual([]);
    expect(pc.statusEffects).toEqual([]);
    expect(pc.level).toBeUndefined();
  });

  it('isPcCard 嗅探', () => {
    expect(isPcCard(roundTripCard())).toBe(true);
    expect(isPcCard({ format: 'curtain-scenario-pack' })).toBe(false);
    expect(isPcCard(null)).toBe(false);
    expect(isPcCard('x')).toBe(false);
  });

  it('坏档：非对象 / 非角色卡 / 字段非法，抛中文错误', () => {
    expect(() => importPcCard(null)).toThrow('角色卡数据必须是 JSON 对象');
    expect(() => importPcCard([1, 2])).toThrow('角色卡数据必须是 JSON 对象');
    expect(() => importPcCard({ format: 'other', pc: {} })).toThrow('不是角色卡文件');
    expect(() => importPcCard({ format: PC_CARD_FORMAT, version: 2, ruleSystem: 'coc7', pc: { name: 'x' } })).toThrow(
      '角色卡格式不正确',
    );
    expect(() =>
      importPcCard({ format: PC_CARD_FORMAT, version: 1, ruleSystem: 'coc7', pc: { name: '' } }),
    ).toThrow('角色卡格式不正确');
    expect(() =>
      importPcCard({
        format: PC_CARD_FORMAT,
        version: 1,
        ruleSystem: 'coc7',
        pc: { name: 'x', resources: [{ label: '无键' }] },
      }),
    ).toThrow('角色卡格式不正确');
  });
});
