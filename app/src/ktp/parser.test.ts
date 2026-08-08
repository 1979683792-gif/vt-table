import { describe, it, expect } from 'vitest';
import { parseKtpBlocks, stripPartialBlocks, buildResultBlock } from '@/ktp/parser';
import { applyStateOps } from '@/ktp/apply';
import { newCampaign } from '@/stores/campaignStore';

const SAMPLE = `你推开墓室的石门，烛火摇曳。

\`\`\`ktp_scene
location: 废弃教堂-地下墓室
mood: dread
time_of_day: night
\`\`\`

\`\`\`ktp_state
ops:
  - op: add
    path: pc.san
    value: -3
    reason: 目睹不可名状之物
\`\`\`

\`\`\`ktp_roll
checks:
  - label: 侦查墓室暗门
    rule: coc7
    expr: d100
    target: 55
    mode: open
\`\`\`
`;

describe('ktp/parser', () => {
  it('提取并校验所有 ktp 块，剥离正文', () => {
    const r = parseKtpBlocks(SAMPLE);
    expect(r.errors).toHaveLength(0);
    expect(r.blocks.map((b) => b.kind)).toEqual(['ktp_scene', 'ktp_state', 'ktp_roll']);
    expect(r.displayText).toBe('你推开墓室的石门，烛火摇曳。');
    const scene = r.blocks[0];
    if (scene.kind === 'ktp_scene') expect(scene.data.location).toBe('废弃教堂-地下墓室');
    const roll = r.blocks[2];
    if (roll.kind === 'ktp_roll') expect(roll.data.checks[0].target).toBe(55);
  });

  it('坏块不抛异常，只记 error，正文照常', () => {
    const r = parseKtpBlocks('正文开头\n```ktp_state\nops: [破坏的 yaml\n```\n正文结尾');
    expect(r.errors.length).toBeGreaterThan(0);
    expect(r.blocks).toHaveLength(0);
    expect(r.displayText).toContain('正文开头');
    expect(r.displayText).toContain('正文结尾');
  });

  it('zod 校验失败记录 error，消息含具体 issue 路径', () => {
    const r = parseKtpBlocks('```ktp_state\nops:\n  - op: add\n    value: 1\n    reason: x\n```');
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0].message).toContain('结构校验失败');
    expect(r.errors[0].message).toContain('ops[0].path');
    expect(r.errors[0].raw.length).toBeGreaterThan(0);
  });

  it('宽容预处理：ops 单对象包装成数组', () => {
    const r = parseKtpBlocks(
      '```ktp_state\nops:\n  op: add\n  path: pc.hp\n  value: -2\n  reason: 受伤\n```',
    );
    expect(r.errors).toHaveLength(0);
    const st = r.blocks[0];
    if (st.kind === 'ktp_state') {
      expect(st.data.ops).toHaveLength(1);
      expect(st.data.ops[0].path).toBe('pc.hp');
    }
  });

  it('宽容预处理：operations 别名迁移为 ops', () => {
    const r = parseKtpBlocks(
      '```ktp_state\noperations:\n  - op: set\n    path: pc.hp\n    value: 9\n    reason: 治疗\n```',
    );
    expect(r.errors).toHaveLength(0);
    const st = r.blocks[0];
    if (st.kind === 'ktp_state') expect(st.data.ops[0].value).toBe(9);
  });

  it('宽容预处理：缺 reason 兜底、op 大小写 trim、add 数字字符串转 Number', () => {
    const r = parseKtpBlocks(
      '```ktp_state\nops:\n  - op: " ADD "\n    path: pc.san\n    value: "-3"\n```',
    );
    expect(r.errors).toHaveLength(0);
    const st = r.blocks[0];
    if (st.kind === 'ktp_state') {
      expect(st.data.ops[0].op).toBe('add');
      expect(st.data.ops[0].value).toBe(-3);
      expect(st.data.ops[0].reason).toBe('（主持人未注明）');
    }
  });

  it('宽容预处理：roll 缺 rule 容忍、target 数字字符串转 Number、mode 大小写 trim', () => {
    const r = parseKtpBlocks(
      '```ktp_roll\nchecks:\n  - label: 侦查\n    expr: d100\n    target: "55"\n    mode: " OPEN "\n```',
    );
    expect(r.errors).toHaveLength(0);
    const roll = r.blocks[0];
    if (roll.kind === 'ktp_roll') {
      expect(roll.data.checks[0].target).toBe(55);
      expect(roll.data.checks[0].rule).toBeUndefined();
      expect(roll.data.checks[0].mode).toBe('open');
    }
  });

  it('宽容预处理：roll 空串 rule 视为缺失；checks 单对象包装', () => {
    const r = parseKtpBlocks(
      '```ktp_roll\nchecks:\n  label: 聆听\n  rule: ""\n  expr: d100\n```',
    );
    expect(r.errors).toHaveLength(0);
    const roll = r.blocks[0];
    if (roll.kind === 'ktp_roll') {
      expect(roll.data.checks).toHaveLength(1);
      expect(roll.data.checks[0].rule).toBeUndefined();
    }
  });

  it('宽容预处理：memo notes 单对象包装成数组', () => {
    const r = parseKtpBlocks('```ktp_memo\nnotes:\n  content: 他在说谎\n```');
    expect(r.errors).toHaveLength(0);
    const memo = r.blocks[0];
    if (memo.kind === 'ktp_memo') expect(memo.data.notes[0].content).toBe('他在说谎');
  });

  it('buildResultBlock：无 level 时不输出 level 行', () => {
    const withLevel = buildResultBlock([{ label: '侦查', expr: 'd100', roll: 23, target: 55, level: 'hard' }]);
    expect(withLevel).toContain('level: hard');
    const noLevel = buildResultBlock([{ label: '侦查', expr: 'd20+1', roll: 15 }]);
    expect(noLevel).not.toContain('level:');
    expect(noLevel).not.toContain('target:');
    expect(noLevel).toContain('roll: 15');
  });

  it('恢复通道：裸写 ops 片段（线上事故形态）被识别、剥离并计入 recovered', () => {
    const raw = `你在哨亭士兵的遗体旁蹲下，搜出一把满装的手枪。
ops:
  - op: add
    path: pc.inventory
    value: { name: M9制式手枪, note: 满装15发 }
    reason: 哨亭士兵遗体旁拾取`;
    const r = parseKtpBlocks(raw);
    expect(r.recovered).toEqual(['ktp_state']);
    expect(r.blocks).toHaveLength(1);
    const st = r.blocks[0];
    if (st.kind === 'ktp_state') {
      expect(st.data.ops[0].path).toBe('pc.inventory');
      expect(st.data.ops[0].reason).toBe('哨亭士兵遗体旁拾取');
    }
    expect(r.displayText).toBe('你在哨亭士兵的遗体旁蹲下，搜出一把满装的手枪。');
    expect(r.displayText).not.toContain('ops:');
  });

  it('恢复通道：围栏块与裸写块混合，各自正确解析', () => {
    const raw = `正文一段。
\`\`\`ktp_scene
location: 哨亭
\`\`\`
ops:
  - op: add
    path: pc.san
    value: -2
    reason: 目睹遗体`;
    const r = parseKtpBlocks(raw);
    expect(r.blocks.map((b) => b.kind)).toEqual(['ktp_scene', 'ktp_state']);
    expect(r.recovered).toEqual(['ktp_state']);
    expect(r.displayText).toBe('正文一段。');
  });

  it('恢复通道：无围栏的 ktp_memo 标记行，后续内容按 memo 解析', () => {
    const raw = `你注意到哨兵神色慌张。
ktp_memo
notes:
  - target: 哨兵
    content: 他其实昨晚见过凶手
    reveal_when: 玩家进入哨亭`;
    const r = parseKtpBlocks(raw);
    expect(r.recovered).toEqual(['ktp_memo']);
    const memo = r.blocks[0];
    if (memo.kind === 'ktp_memo') expect(memo.data.notes[0].reveal_when).toBe('玩家进入哨亭');
    expect(r.displayText).toBe('你注意到哨兵神色慌张。');
  });

  it('恢复通道：正文含 "ops:" 字样但校验不过时不误剥离', () => {
    const raw = `行动计划如下
ops:
  先观察，再决定是否进入哨亭。`;
    const r = parseKtpBlocks(raw);
    expect(r.recovered).toEqual([]);
    expect(r.blocks).toHaveLength(0);
    expect(r.displayText).toContain('ops:');
    expect(r.displayText).toContain('先观察');
  });

  it('恢复通道：裸 YAML 后接正文段落时按空行截断，只剥离通过校验的部分', () => {
    const raw = `你获得了一把手枪。
ops:
  - op: add
    path: pc.inventory
    value: { name: M9制式手枪 }
    reason: 拾取

接下来你打算怎么做？`;
    const r = parseKtpBlocks(raw);
    expect(r.recovered).toEqual(['ktp_state']);
    expect(r.displayText).toContain('接下来你打算怎么做？');
    expect(r.displayText).not.toContain('path:');
  });

  it('stripPartialBlocks 截断末尾未闭合的 ktp 围栏', () => {
    expect(stripPartialBlocks('故事正文\n```ktp_state\nops:\n  - op: a')).toBe('故事正文\n');
    expect(stripPartialBlocks('故事正文\n```ktp_')).toBe('故事正文\n');
    expect(stripPartialBlocks('普通文本，没有围栏')).toBe('普通文本，没有围栏');
    expect(stripPartialBlocks('```ktp_scene\nlocation: 完整\n```\n已完成')).toBe(
      '```ktp_scene\nlocation: 完整\n```\n已完成',
    );
  });
});

describe('ktp/parser op 同义词容错', () => {
  it('op: replace → set，pc.be=19 / pc.san=14 经 applyStateOps 生效', () => {
    const raw = `你稳住了身形。

\`\`\`ktp_state
ops:
  - op: replace
    path: pc.be
    value: 19
    reason: 体质检定后更新
  - op: replace
    path: pc.san
    value: 14
    reason: 理智重估
\`\`\`
`;
    const r = parseKtpBlocks(raw);
    expect(r.errors).toHaveLength(0);
    expect(r.blocks).toHaveLength(1);
    const block = r.blocks[0];
    if (block.kind !== 'ktp_state') throw new Error('expected ktp_state');
    expect(block.data.ops.map((o) => o.op)).toEqual(['set', 'set']);

    const c = newCampaign('测试战役', 'coc7');
    c.pc.resources = [{ key: 'san', label: 'SAN', cur: 50, max: 99, style: 'bar' }];
    const { campaign, diffs } = applyStateOps(c, block.data.ops);
    expect(campaign.pc.resources.find((x) => x.key === 'be')?.cur).toBe(19);
    expect(campaign.pc.resources.find((x) => x.key === 'san')?.cur).toBe(14);
    expect(diffs.every((d) => d.ok)).toBe(true);
  });

  it('op: DELETE（大写）→ remove 生效', () => {
    const raw = `\`\`\`ktp_state
ops:
  - op: DELETE
    path: pc.inventory
    value: 火把
    reason: 用掉了
\`\`\`
`;
    const r = parseKtpBlocks(raw);
    expect(r.errors).toHaveLength(0);
    const block = r.blocks[0];
    if (block.kind !== 'ktp_state') throw new Error('expected ktp_state');
    expect(block.data.ops[0].op).toBe('remove');

    const c = newCampaign('测试战役', 'coc7');
    const withItem = applyStateOps(c, [
      { op: 'add', path: 'pc.inventory', value: { name: '火把' }, reason: '拾取' },
    ]).campaign;
    expect(withItem.pc.inventory.find((i) => i.name === '火把')).toBeDefined();
    const after = applyStateOps(withItem, block.data.ops);
    expect(after.campaign.pc.inventory.find((i) => i.name === '火把')).toBeUndefined();
    expect(after.diffs[0].ok).toBe(true);
  });

  it('op: subtract value: 3 → add(-3)', () => {
    const raw = `\`\`\`ktp_state
ops:
  - op: subtract
    path: pc.san
    value: 3
    reason: 目睹惨状
\`\`\`
`;
    const r = parseKtpBlocks(raw);
    expect(r.errors).toHaveLength(0);
    const block = r.blocks[0];
    if (block.kind !== 'ktp_state') throw new Error('expected ktp_state');
    expect(block.data.ops[0]).toMatchObject({ op: 'add', value: -3 });

    const c = newCampaign('测试战役', 'coc7');
    c.pc.resources = [{ key: 'san', label: 'SAN', cur: 50, max: 99, style: 'bar' }];
    const { campaign } = applyStateOps(c, block.data.ops);
    expect(campaign.pc.resources.find((x) => x.key === 'san')?.cur).toBe(47);
  });

  it('未知 op（move）仍报校验错误', () => {
    const raw = `\`\`\`ktp_state
ops:
  - op: move
    path: pc.san
    value: 3
    reason: 乱写
\`\`\`
`;
    const r = parseKtpBlocks(raw);
    expect(r.blocks).toHaveLength(0);
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0].message).toContain('ops[0].op');
    expect(r.errors[0].message).toContain('move');
  });
});
