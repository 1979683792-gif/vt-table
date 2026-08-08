/**
 * DND 5e 职业与种族数据（车卡向导用）。
 * skillPicks 从 DND5E_PRESET.skills 的键中选取（运动/杂技/隐匿/察觉/调查/游说/欺瞒/威吓/求生/奥秘）。
 * 种族 bonus 的键对应 DND5E_PRESET.attributes（力量/敏捷/体质/智力/感知/魅力）。
 */

export interface DndClass {
  name: string;
  hitDie: 6 | 8 | 10 | 12;
  primaryAbility: string;
  desc: string;
  skillPicks: string[];
}

export interface DndRace {
  name: string;
  bonus: Record<string, number>;
  desc: string;
}

export const DND_CLASSES: DndClass[] = [
  { name: '战士', hitDie: 10, primaryAbility: '力量', desc: '久经战阵的兵器大师，正面战场的中坚。', skillPicks: ['运动', '察觉', '威吓', '求生'] },
  { name: '圣武士', hitDie: 10, primaryAbility: '魅力', desc: '以誓言为盾的圣洁武士，斩邪除恶。', skillPicks: ['运动', '威吓', '察觉', '游说'] },
  { name: '野蛮人', hitDie: 12, primaryAbility: '力量', desc: '狂怒之躯，皮糙肉厚的荒野毁灭者。', skillPicks: ['运动', '威吓', '察觉', '求生'] },
  { name: '游荡者', hitDie: 8, primaryAbility: '敏捷', desc: '暗影中的精准杀手，开锁潜行样样精通。', skillPicks: ['隐匿', '杂技', '察觉', '调查'] },
  { name: '游侠', hitDie: 10, primaryAbility: '敏捷', desc: '荒野猎手，追迹与弓术无人能及。', skillPicks: ['求生', '察觉', '隐匿', '运动'] },
  { name: '武僧', hitDie: 8, primaryAbility: '敏捷', desc: '以气御体的苦行武者，拳脚即兵器。', skillPicks: ['杂技', '运动', '隐匿', '察觉'] },
  { name: '法师', hitDie: 6, primaryAbility: '智力', desc: '皓首穷经的奥术学者，法术书中的万事通。', skillPicks: ['奥秘', '调查', '察觉'] },
  { name: '术士', hitDie: 6, primaryAbility: '魅力', desc: '血脉中流淌着魔力，天赋而非苦学。', skillPicks: ['奥秘', '游说', '欺瞒'] },
  { name: '邪术师', hitDie: 8, primaryAbility: '魅力', desc: '与异界存在缔结契约，以灵魂换取力量。', skillPicks: ['奥秘', '欺瞒', '威吓'] },
  { name: '牧师', hitDie: 8, primaryAbility: '感知', desc: '神意的代行者，执掌治愈与庇护。', skillPicks: ['察觉', '游说', '奥秘'] },
  { name: '德鲁伊', hitDie: 8, primaryAbility: '感知', desc: '自然的化身，可与野兽同形、与风雨共鸣。', skillPicks: ['求生', '察觉', '奥秘'] },
  { name: '吟游诗人', hitDie: 8, primaryAbility: '魅力', desc: '用歌声与故事编织魔法的万事通。', skillPicks: ['游说', '欺瞒', '察觉', '杂技'] },
];

export const DND_RACES: DndRace[] = [
  { name: '人类', bonus: { 力量: 1, 敏捷: 1, 体质: 1, 智力: 1, 感知: 1, 魅力: 1 }, desc: '适应力最强，各项属性全面小幅提升。' },
  { name: '精灵', bonus: { 敏捷: 2 }, desc: '优雅而敏锐，拥有黑暗视觉与精类血统。' },
  { name: '高等精灵', bonus: { 敏捷: 2, 智力: 1 }, desc: '精灵中的奥术贵胄，天生习得一个戏法。' },
  { name: '矮人', bonus: { 体质: 2 }, desc: '坚毅的山地族裔，对毒素有天生的抵抗力。' },
  { name: '半身人', bonus: { 敏捷: 2 }, desc: '小巧灵活的乐天派，幸运眷顾之人。' },
  { name: '龙裔', bonus: { 力量: 2, 魅力: 1 }, desc: '巨龙血脉的后裔，能喷吐元素吐息。' },
  { name: '提夫林', bonus: { 魅力: 2, 智力: 1 }, desc: '炼狱血统的遗民，天生通晓戏法与火焰抗性。' },
  { name: '半精灵', bonus: { 魅力: 2 }, desc: '行走于两个世界之间，兼具人类适应力与精灵敏锐。' },
  { name: '侏儒', bonus: { 智力: 2 }, desc: '好奇心旺盛的巧匠与幻术师。' },
];

export function findDndClass(name?: string): DndClass | undefined {
  return DND_CLASSES.find((c) => c.name === name);
}

/** 职业特质（1~5 级，基于 DND5e 原版简化） */
export interface DndClassFeature {
  level: number;
  name: string;
  desc: string;
}

export const DND_CLASS_FEATURES: Record<string, DndClassFeature[]> = {
  战士: [
    { level: 1, name: '战斗风格与回气', desc: '选择一种战斗风格，并可短休时恢复少量体力。' },
    { level: 2, name: '动作如潮', desc: '每短休一次，可在自己回合额外执行一个动作。' },
    { level: 3, name: '武术范型', desc: '选定武术范型，开始走上专精之路。' },
    { level: 4, name: '属性值提升', desc: '一项属性 +2 或两项各 +1。' },
    { level: 5, name: '额外攻击', desc: '攻击动作时可攻击两次。' },
  ],
  圣武士: [
    { level: 1, name: '神圣感知与圣疗', desc: '感知邪秽，并以圣疗之手治愈或祛病。' },
    { level: 2, name: '战斗风格与至圣斩', desc: '习得法术与战斗风格，命中可附加光耀伤害。' },
    { level: 3, name: '神圣誓言', desc: '立下誓言，获得引导神力与誓言法术。' },
    { level: 4, name: '属性值提升', desc: '一项属性 +2 或两项各 +1。' },
    { level: 5, name: '额外攻击', desc: '攻击动作时可攻击两次。' },
  ],
  野蛮人: [
    { level: 1, name: '狂暴与无甲防御', desc: '进入狂暴获得加值与抗性，无甲时靠体质护体。' },
    { level: 2, name: '鲁莽攻击与危机感知', desc: '可放弃精准换取优势，对陷阱与突袭更警觉。' },
    { level: 3, name: '原初道途', desc: '选择狂怒之道，狂暴时展现道途之力。' },
    { level: 4, name: '属性值提升', desc: '一项属性 +2 或两项各 +1。' },
    { level: 5, name: '额外攻击与快速移动', desc: '攻击两次，未着甲时移动力提升。' },
  ],
  游荡者: [
    { level: 1, name: '偷袭与盗贼黑话', desc: '有优势或盟友夹击时附加偷袭伤害。' },
    { level: 2, name: '灵巧动作', desc: '可用附赠动作疾走、脱战或躲藏。' },
    { level: 3, name: '游荡者范型', desc: '选择刺客、窃贼等专精方向。' },
    { level: 4, name: '属性值提升', desc: '一项属性 +2 或两项各 +1。' },
    { level: 5, name: '直觉闪避', desc: '可见攻击命中时可用反应使伤害减半。' },
  ],
  游侠: [
    { level: 1, name: '宿敌与自然探索者', desc: '选定宿敌与偏好地形，追迹与求生更出色。' },
    { level: 2, name: '战斗风格与法术', desc: '习得战斗风格，并开始施展自然法术。' },
    { level: 3, name: '游侠范型', desc: '选择猎手或驯兽等范型。' },
    { level: 4, name: '属性值提升', desc: '一项属性 +2 或两项各 +1。' },
    { level: 5, name: '额外攻击', desc: '攻击动作时可攻击两次。' },
  ],
  武僧: [
    { level: 1, name: '无甲防御与武艺', desc: '以感知护体，徒手与武僧武器更灵活。' },
    { level: 2, name: '气与无甲移动', desc: '以气驱动拳脚连击与闪避，身法加快。' },
    { level: 3, name: '宗派传承', desc: '选择武僧宗派，习得宗派秘技。' },
    { level: 4, name: '属性值提升与缓慢坠落', desc: '属性提升，坠落时可用反应减免伤害。' },
    { level: 5, name: '额外攻击与震慑拳', desc: '攻击两次，命中可耗气震慑敌人。' },
  ],
  法师: [
    { level: 1, name: '奥术回想', desc: '短休时可通过研读法术书恢复部分法术位。' },
    { level: 2, name: '奥术传承', desc: '选择一个魔法学派深入钻研。' },
    { level: 3, name: '二环法术', desc: '习得二环法术，奥术手段更多样。' },
    { level: 4, name: '属性值提升', desc: '一项属性 +2 或两项各 +1。' },
    { level: 5, name: '三环法术', desc: '习得火球术等三环法术，威力质变。' },
  ],
  术士: [
    { level: 1, name: '法术起源', desc: '觉醒血脉起源，获得起源特性。' },
    { level: 2, name: '魔力泉涌', desc: '获得术法点，可转化为法术位。' },
    { level: 3, name: '超魔法', desc: '以术法点施展超魔法，扭曲法术效果。' },
    { level: 4, name: '属性值提升', desc: '一项属性 +2 或两项各 +1。' },
    { level: 5, name: '三环法术', desc: '习得三环法术，血脉之力更盛。' },
  ],
  邪术师: [
    { level: 1, name: '异界宗主与契约魔法', desc: '与宗主缔结契约，获得邪术法术。' },
    { level: 2, name: '魔能祈唤', desc: '习得两个魔能祈唤，强化契约之力。' },
    { level: 3, name: '契约恩泽', desc: '获得链、刃或书之契约恩泽。' },
    { level: 4, name: '属性值提升', desc: '一项属性 +2 或两项各 +1。' },
    { level: 5, name: '三环法术与魔能深化', desc: '法术升环，并习得第三个祈唤。' },
  ],
  牧师: [
    { level: 1, name: '神术施法与神圣领域', desc: '准备神术，并选定神圣领域。' },
    { level: 2, name: '引导神力', desc: '引导神力驱散亡灵或施展领域威能。' },
    { level: 3, name: '二环法术', desc: '习得二环神术，辅助与治疗更强。' },
    { level: 4, name: '属性值提升', desc: '一项属性 +2 或两项各 +1。' },
    { level: 5, name: '三环法术与摧毁亡灵', desc: '习得三环神术，引导神力可直接摧毁弱小亡灵。' },
  ],
  德鲁伊: [
    { level: 1, name: '德鲁伊语与自然法术', desc: '通晓德鲁伊密语，施展自然系法术。' },
    { level: 2, name: '荒野变形与结社', desc: '可变身为野兽，并选择德鲁伊结社。' },
    { level: 3, name: '二环法术', desc: '习得二环自然法术。' },
    { level: 4, name: '属性值提升与形态强化', desc: '属性提升，可变形为更强的野兽。' },
    { level: 5, name: '三环法术', desc: '习得三环自然法术，召唤风雨雷电。' },
  ],
  吟游诗人: [
    { level: 1, name: '诗人激励', desc: '以歌谣激励同伴，赋予激励骰。' },
    { level: 2, name: '多才多艺与休憩曲', desc: '未熟练检定加半熟练，短休助队友恢复。' },
    { level: 3, name: '诗人学院与专精', desc: '选择学院，两项技能熟练翻倍。' },
    { level: 4, name: '属性值提升', desc: '一项属性 +2 或两项各 +1。' },
    { level: 5, name: '激励复苏与三环法术', desc: '短休即可恢复激励次数，并习得三环法术。' },
  ],
};

/** 已获得特质：≤当前等级的全部特质 */
export function featuresFor(className: string | undefined, level: number): DndClassFeature[] {
  if (!className) return [];
  const list = DND_CLASS_FEATURES[className];
  if (!list) return [];
  return list.filter((f) => f.level <= level);
}

/** DND5e 标准成长 HP：生命骰满值 + 体质修正 + (level-1) × (⌊die/2⌋+1 + 体质修正)，至少 1 */
export function hpForLevel(hitDie: number, conMod: number, level: number): number {
  const lv = Math.max(1, Math.round(level));
  return Math.max(1, hitDie + conMod + (lv - 1) * (Math.floor(hitDie / 2) + 1 + conMod));
}

export function findDndRace(name?: string): DndRace | undefined {
  return DND_RACES.find((r) => r.name === name);
}

/** DND5e 属性调整值：floor((值 - 10) / 2) */
export function abilityMod(v: number): number {
  return Math.floor((v - 10) / 2);
}
