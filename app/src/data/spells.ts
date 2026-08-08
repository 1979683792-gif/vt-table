/**
 * 血族法师法术库（私人房规）。
 * 消耗约定：0环0 / 1环2 / 2环4 / 3环6 / 4环8 / 5环10 / 6环12（点法力 MP）。
 * 所有法术施展即扣全额 MP（0 环戏法免费）。
 * 施法分四类（kind）：
 *  - auto   必定成功：增益/位移/仪式/召唤/必中/信息获取类，施展即生效；
 *  - attack 攻击掷骰：d20+智力修正 vs 目标 AC，由主持人裁决命中；
 *  - check  行动判定：d20+智力修正 vs 主持人给定难度；
 *  - save   对方豁免：目标需通过豁免 vs 施法 DC = 8 + 环阶 × 2，由主持人裁决。
 * 前端不裁决 attack/check/save 的成败，只掷骰/记录并回执给主持人。
 */

/** 法术类别：auto 必定成功 / attack 攻击掷骰 / check 行动判定 / save 对方豁免 */
export type SpellKind = 'auto' | 'attack' | 'check' | 'save';

export const SPELL_KIND_LABEL: Record<SpellKind, string> = {
  auto: '必定成功',
  attack: '攻击掷骰',
  check: '行动判定',
  save: '对方豁免',
};

export interface SpellDef {
  name: string;
  circle: 0 | 1 | 2 | 3 | 4 | 5 | 6;
  cost: number; // 法力消耗（施展即扣全额；0 环戏法免费）
  tag: '通用' | '女巫' | '血族';
  kind: SpellKind;
  desc: string;
}

/** 环阶 → 法力消耗（0环0、1环2、2环4、3环6、4环8、5环10、6环12） */
export function costForCircle(c: number): number {
  return c <= 0 ? 0 : c * 2;
}

/** 施法 DC = 8 + 环阶 × 2（save 类法术的对方豁免难度） */
export function spellDcForCircle(c: number): number {
  return 8 + c * 2;
}

const S = (
  name: string,
  circle: SpellDef['circle'],
  tag: SpellDef['tag'],
  kind: SpellKind,
  desc: string,
): SpellDef => ({
  name,
  circle,
  cost: costForCircle(circle),
  tag,
  kind,
  desc,
});

export const SPELL_LIBRARY: SpellDef[] = [
  /* ── 通用（DND 系） ── */
  S('微光术', 0, '通用', 'auto', '让一件物体发出柔和光亮，照亮周围一小片区域。'),
  S('法师之手', 0, '通用', 'auto', '以念力之手隔空取物、开门或触发小机关。'),
  S('戏法万变', 0, '通用', 'auto', '制造无害的小魔法效果：声响、火花、异味或清洁衣物。'),
  S('传音术', 0, '通用', 'auto', '向视线内的目标耳语传话，只有对方能听见。'),
  S('侦测魔法', 0, '通用', 'auto', '感知附近的魔法灵光与学派，持续专注期间有效。'),
  S('魔法飞弹', 1, '通用', 'auto', '三枚必中的力场飞弹，各造成 1d4+1 伤害。'),
  S('护盾术', 1, '通用', 'auto', '反应施法：AC 临时 +5，直到你的下一回合。'),
  S('魅惑人类', 1, '通用', 'save', '使一个类人生物视你为好友，意志豁免可抵抗。'),
  S('油腻术', 1, '通用', 'save', '地面覆满滑腻油脂，踏入者需敏捷豁免否则摔倒。'),
  S('虚假生命', 1, '通用', 'auto', '获得 1d4+4 点临时生命值，持续 1 小时。'),
  S('羽落术', 1, '通用', 'auto', '反应施法：让坠落者如羽毛般缓缓落地，不受坠落伤害。'),
  S('睡眠术', 1, '通用', 'auto', '使总计 5d8 生命值的弱小生物陷入魔法睡眠。'),
  S('迷踪步', 2, '通用', 'auto', '化作银雾瞬移至视线内 10 米处的空位。'),
  S('隐形术', 2, '通用', 'auto', '目标隐形直到攻击、施法或专注中断。'),
  S('蛛行术', 2, '通用', 'auto', '目标可如蜘蛛般在墙壁与天花板上自由行走。'),
  S('黑暗术', 2, '通用', 'auto', '造出一团魔法黑暗，黑暗视觉也无法穿透。'),
  S('人类定身', 2, '通用', 'save', '麻痹一个类人生物，目标每轮可尝试意志豁免挣脱。'),
  S('镜影术', 2, '通用', 'auto', '制造三个幻象分身，攻击者难以分辨真身。'),
  S('灼热射线', 2, '通用', 'attack', '射出三道灼热射线，各造成 2d6 火焰伤害。'),
  S('火球术', 3, '通用', 'save', '指定点爆发出 8d6 火焰伤害的炽烈火球。'),
  S('飞行术', 3, '通用', 'auto', '目标获得飞行速度，持续专注期间有效。'),
  S('加速术', 3, '通用', 'auto', '目标速度翻倍、AC+2，并每轮多一个动作。'),
  S('解除魔法', 3, '通用', 'check', '终止目标身上的法术效果，高环效果需判定。'),
  S('闪电束', 3, '通用', 'save', '一道 30 米直线闪电，造成 8d6 闪电伤害。'),
  S('石肤术', 4, '通用', 'auto', '目标皮肤坚如磐石，获得对非魔法钝击穿刺挥砍的抗性。'),
  S('高等隐形', 4, '通用', 'auto', '隐形且攻击与施法不会打破隐形效果。'),
  S('次元门', 4, '通用', 'auto', '带着一名同伴传送至 150 米内的地点。'),
  S('冰风暴', 4, '通用', 'save', '降下冰雹风暴，造成钝击与寒冷伤害并使地面难行。'),
  S('侦测思想', 4, '通用', 'save', '读取目标表层思绪，深入挖掘会惊动对方。'),
  S('放逐术', 4, '通用', 'save', '将异界生物逐回原属位面，本地生物则暂时消失。'),
  S('死云术', 5, '通用', 'save', '造出一团剧毒黄绿雾气，吸入者受到持续毒素伤害。'),
  S('怪物定身', 5, '通用', 'save', '麻痹任意生物，目标每轮可尝试意志豁免挣脱。'),
  S('传送法阵', 5, '通用', 'auto', '开启短距传送阵，将全队送往已知的法阵节点。'),
  S('力场墙', 5, '通用', 'auto', '竖起一面不可见的力场墙，隔绝物理与大部分魔法。'),
  S('窥视术', 5, '通用', 'save', '以水晶球遥遥观察一个你熟悉的生物或其所在之地。'),
  S('操控死尸', 5, '通用', 'auto', '复活一具尸体为骷髅或僵尸，听你号令行动。'),
  S('解离术', 6, '通用', 'save', '绿光一闪，目标受到 10d6+40 伤害，归零则化为尘埃。'),
  S('群体暗示', 6, '通用', 'save', '向至多十二个生物植入一段暗示，无需专注持续整日。'),
  S('力场牢笼', 6, '通用', 'auto', '以力场构筑牢笼囚禁目标，传送亦无法逃脱。'),
  S('法术无效结界', 6, '通用', 'auto', '展开结界，5 环及以下法术无法影响结界内的你。'),
  S('真实视域', 6, '通用', 'auto', '看穿变形、幻象与以太位面，洞察事物真实形态。'),
  S('唤起亡灵大军', 6, '通用', 'auto', '大范围唤起成群的骷髅与僵尸，组成一支亡灵军团。'),

  /* ── 女巫系 ── */
  S('药剂调制', 0, '女巫', 'auto', '就地取材调制简易药剂：治疗 2d4 或毒素 1d4（持续）。'),
  S('荆棘缠绕', 1, '女巫', 'save', '藤蔓破土而出束缚目标，力量 DC 挣脱。'),
  S('魅惑低语', 1, '女巫', 'save', '耳语式魅惑，低语入耳不易被旁人察觉。'),
  S('魔宠契约', 1, '女巫', 'auto', '仪式缔结渡鸦或黑猫魔宠，可与之共享感官。'),
  S('诅咒人偶', 2, '女巫', 'save', '以毛发血液为媒远程诅咒，目标每日意志豁免否则诸事劣势。'),
  S('水晶球视域', 2, '女巫', 'auto', '透过水晶球窥视熟悉之地，持续 10 分钟。'),
  S('扫帚飞行', 2, '女巫', 'auto', '骑帚飞行，机动性优于飞行术，但双手需持帚。'),
  S('毒咒', 2, '女巫', 'save', '目标每轮受到 1d6 毒素伤害，持续 1 分钟。'),
  S('通灵问亡', 3, '女巫', 'auto', '向亡魂提三个问题——亡魂知无不言，但可以选择说谎。'),
  S('月华仪式', 3, '女巫', 'auto', '月光之下群体恢复 3d8 并净化毒素与疾病。'),
  S('变身术', 4, '女巫', 'auto', '变为见过的生物，获得其外形与基础能力。'),
  S('预言碎片', 4, '女巫', 'auto', '获得关于未来的三句谜语式启示，解读见仁见智。'),

  /* ── 血族专属 ── */
  S('枯血触', 0, '血族', 'attack', '触碰放血：以指尖触出细微血痕，引动猎物体表血气。'),
  S('血痕追踪', 1, '血族', 'auto', '循着血的气息追踪猎物，血腥在鼻中如灯塔般醒目。'),
  S('吸血鬼之触', 3, '血族', 'attack', '造成 3d6 暗蚀伤害并回复一半数值的 HP（不回血能）。'),
  S('血雾遁', 4, '血族', 'auto', '化作血雾瞬移 30 米；穿越流水时不可使用。'),
];

/** 按名称查法术 */
export function spellByName(name: string): SpellDef | undefined {
  return SPELL_LIBRARY.find((s) => s.name === name);
}

/**
 * 施展计划（纯函数）：
 *  - auto/save：roll 为 null，actionText 记入前端行动记录回执（前端不掷骰、不裁决）；
 *  - attack/check：roll 给出 d20+智力修正 表达式与判定卡标签（前端掷骰但不裁决成败，
 *    不传 rule/target，由主持人按 AC / 难度裁决）。
 */
export type CastPlan =
  | { kind: 'auto'; roll: null; actionText: string }
  | { kind: 'save'; roll: null; actionText: string }
  | { kind: 'attack'; roll: { expr: string; label: string } }
  | { kind: 'check'; roll: { expr: string; label: string } };

export function castPlan(sp: SpellDef, intMod: number): CastPlan {
  const expr = intMod === 0 ? 'd20' : `d20${intMod > 0 ? '+' : ''}${intMod}`;
  switch (sp.kind) {
    case 'auto':
      return {
        kind: 'auto',
        roll: null,
        actionText: `施展「${sp.name}」（必定成功，MP −${sp.cost}）`,
      };
    case 'save':
      return {
        kind: 'save',
        roll: null,
        actionText: `施展「${sp.name}」（对方豁免：目标需通过 DC ${spellDcForCircle(sp.circle)} 豁免，MP −${sp.cost}）`,
      };
    case 'attack':
      return {
        kind: 'attack',
        roll: { expr, label: `施展·${sp.name}（攻击掷骰，由主持人按目标 AC 裁决）` },
      };
    case 'check':
      return {
        kind: 'check',
        roll: { expr, label: `施展·${sp.name}（行动判定，由主持人给定难度裁决）` },
      };
  }
}

/**
 * 等级 → 可研习的最高环阶：
 * Lv1→1, Lv3→2, Lv5→3, Lv7→4, Lv9→5, Lv11→6（0 环戏法始终可学）。
 */
export function maxCircleForLevel(level: number): number {
  const lv = Math.max(1, Math.round(level));
  return Math.min(6, Math.floor((lv - 1) / 2) + 1);
}

/** 某环阶的全部法术 */
export function spellsForCircle(c: number): SpellDef[] {
  return SPELL_LIBRARY.filter((s) => s.circle === c);
}

/** 初始研习配额：戏法固定 3 个；环阶法术（≥1 环合计）2 + level 个（Lv1=3，Lv3=5……） */
export function initialStudyQuota(level: number): { cantrips: number; leveled: number } {
  const lv = Math.max(1, Math.round(level));
  return { cantrips: 3, leveled: 2 + lv };
}

/** 等级下调时剔除超环阶的已选法术（0 环戏法始终保留），返回保留与剔除名单 */
export function pruneSpellsForLevel(
  spells: string[],
  level: number,
): { kept: string[]; removed: string[] } {
  const maxCircle = maxCircleForLevel(level);
  const kept: string[] = [];
  const removed: string[] = [];
  for (const name of spells) {
    const sp = spellByName(name);
    if (!sp || sp.circle <= maxCircle) kept.push(name);
    else removed.push(name);
  }
  return { kept, removed };
}
