/**
 * ktp_state ops 应用器（纯函数）。
 * 点分路径：根命名空间 pc / npc / quest / world / clue。
 * 失败的 op 跳过并记录，绝不抛异常。
 */
import type { Campaign, NPC, Quest, Clue, Resource, StateDiff } from '@/types';
import type { KtpStateOp } from './schema';

export interface ApplyResult {
  campaign: Campaign;
  diffs: StateDiff[];
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** 好感度 → 态度阶段（<=-50 敌对 / -49~-10 警惕 / -9~9 中立 / 10~49 友善 / >=50 信赖） */
export function affectionToStage(affection: number): string {
  if (affection <= -50) return '敌对';
  if (affection <= -10) return '警惕';
  if (affection <= 9) return '中立';
  if (affection <= 49) return '友善';
  return '信赖';
}

const EMOTION_TAGS = ['calm', 'happy', 'angry', 'fear', 'sad', 'surprised', 'hurt', 'scheming'] as const;

function findOrCreateResource(c: Campaign, key: string, initValue?: number): Resource {
  const norm = key.toLowerCase();
  let res = c.pc.resources.find((r) => r.key.toLowerCase() === norm);
  if (!res) {
    const v = typeof initValue === 'number' ? initValue : 0;
    res = { key, label: key.toUpperCase(), cur: v, max: v, style: 'bar' };
    c.pc.resources.push(res);
  }
  return res;
}

function findOrCreateNpc(c: Campaign, name: string): NPC {
  let npc = c.npcs.find((n) => n.name === name);
  if (!npc) {
    npc = {
      id: `npc-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`,
      name,
      publicInfo: { appearance: '', personality: '' },
      secret: { motive: '', secrets: [], fears: [], agenda: [] },
      affection: 0,
      attitudeStage: '中立',
      relations: [],
      emotion: 'calm',
      alive: true,
    };
    c.npcs.push(npc);
  }
  return npc;
}

function findOrCreateQuest(c: Campaign, name: string): Quest {
  let q = c.quests.find((x) => x.name === name);
  if (!q) {
    q = {
      id: `quest-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`,
      name,
      type: 'side',
      status: 'active',
      desc: '',
      milestones: [],
    };
    c.quests.push(q);
  }
  return q;
}

function findOrCreateClue(c: Campaign, name: string): Clue {
  let clue = c.clues.find((x) => x.name === name);
  if (!clue) {
    clue = {
      id: `clue-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`,
      name,
      found: false,
      desc: '',
    };
    c.clues.push(clue);
  }
  return clue;
}

/**
 * 首段根别名（小写化后比对）→ 点分根路径。
 * 容错对象：AI 把物品/资源写成裸根（inventory、物品栏、hp……）而非 pc.* 命名空间。
 */
const ROOT_ALIASES: Record<string, string> = {
  inventory: 'pc.inventory',
  items: 'pc.inventory',
  bag: 'pc.inventory',
  backpack: 'pc.inventory',
  背包: 'pc.inventory',
  物品: 'pc.inventory',
  行囊: 'pc.inventory',
  物品栏: 'pc.inventory',
  hp: 'pc.hp',
  生命: 'pc.hp',
  生命值: 'pc.hp',
  mp: 'pc.mp',
  法力: 'pc.mp',
  法力值: 'pc.mp',
  be: 'pc.be',
  血能: 'pc.be',
  血能值: 'pc.be',
  san: 'pc.san',
  理智: 'pc.san',
  理智值: 'pc.san',
  player: 'pc',
  character: 'pc',
};

/**
 * 状态路径归一（纯函数，只处理 path 本身）：
 *  - 以 / 开头的 JSON-Pointer：去首斜杠、按 / 分段、以 . 连接（/inventory/items/- → inventory.items.-）；
 *  - 首段根别名（小写化后比对）→ pc.* 命名空间（inventory/物品栏 → pc.inventory，hp/生命 → pc.hp……）。
 * 归一后仍以 pc.inventory. 开头的多余段截断由调用方按 op 决定（见 applyOne）。
 */
export function normalizeOpPath(path: string): string {
  let p = path.trim();
  if (p.startsWith('/')) {
    p = p
      .split('/')
      .filter((seg) => seg !== '')
      .join('.');
  }
  if (!p) return p;
  const parts = p.split('.');
  const alias = ROOT_ALIASES[parts[0].toLowerCase()];
  if (alias) parts.splice(0, 1, ...alias.split('.'));
  return parts.join('.');
}

const QUEST_STATUS_LABEL: Record<string, string> = {
  locked: '未触发',
  active: '进行中',
  completed: '已完成',
  failed: '失败',
};

function applyPcOp(c: Campaign, parts: string[], op: KtpStateOp): string {
  const key = parts[0];
  if (!key) throw new Error('pc 路径缺少字段名');

  if (key === 'inventory') {
    if (op.op === 'add') {
      const v = op.value as { name?: string; note?: string; qty?: number } | string;
      if (typeof v !== 'string' && (v === null || typeof v !== 'object'))
        throw new Error('inventory add 需要物品名或物品对象');
      if (typeof v !== 'string' && !v.name) throw new Error('物品对象缺 name 字段');
      const name = typeof v === 'string' ? v : v.name!;
      if (!name) throw new Error('inventory add 需要 name');
      const existing = c.pc.inventory.find((i) => i.name === name);
      if (existing) {
        existing.qty = (existing.qty ?? 1) + (typeof v !== 'string' && v?.qty ? v.qty : 1);
      } else {
        c.pc.inventory.push(
          typeof v === 'string' ? { name: v } : { name, note: v?.note, qty: v?.qty ?? 1 },
        );
      }
      return `获得物品「${name}」`;
    }
    if (op.op === 'remove') {
      const name = typeof op.value === 'string' ? op.value : (op.value as { name?: string })?.name;
      if (!name) throw new Error('inventory remove 需要 name');
      const idx = c.pc.inventory.findIndex((i) => i.name === name);
      if (idx === -1) throw new Error(`物品「${name}」不存在`);
      c.pc.inventory.splice(idx, 1);
      return `失去物品「${name}」`;
    }
    if (op.op === 'set') {
      if (!Array.isArray(op.value)) throw new Error('inventory set 需要数组');
      c.pc.inventory = op.value as Campaign['pc']['inventory'];
      return '物品栏已重置';
    }
    throw new Error(`inventory 不支持 op=${op.op}`);
  }

  if (key === 'status' || key === 'statusEffects') {
    if (op.op === 'add') {
      const v = op.value as { name?: string; desc?: string; remain?: number } | string;
      const name = typeof v === 'string' ? v : v?.name;
      if (!name) throw new Error('status add 需要 name');
      const existing = c.pc.statusEffects.find((s) => s.name === name);
      if (existing && typeof v !== 'string' && v?.remain !== undefined) existing.remain = v.remain;
      else if (!existing)
        c.pc.statusEffects.push(typeof v === 'string' ? { name: v } : { name, desc: v?.desc, remain: v?.remain });
      return `获得状态「${name}」`;
    }
    if (op.op === 'remove') {
      const name = typeof op.value === 'string' ? op.value : (op.value as { name?: string })?.name;
      const idx = c.pc.statusEffects.findIndex((s) => s.name === name);
      if (idx === -1) throw new Error(`状态「${name ?? ''}」不存在`);
      c.pc.statusEffects.splice(idx, 1);
      return `状态「${name}」解除`;
    }
    throw new Error(`status 不支持 op=${op.op}`);
  }

  // 其余 pc.<key> 一律映射到 resources
  const res = findOrCreateResource(c, key, op.op === 'set' ? Number(op.value) : undefined);
  const label = res.label;
  if (op.op === 'set') {
    const v = Number(op.value);
    if (Number.isNaN(v)) throw new Error(`set ${label} 需要数字`);
    const old = res.cur;
    res.cur = res.max > 0 ? clamp(v, 0, res.max) : v;
    return `${label} ${old} → ${res.cur}`;
  }
  if (op.op === 'add') {
    const delta = Number(op.value);
    if (Number.isNaN(delta)) throw new Error(`add ${label} 需要数字`);
    res.cur = res.max > 0 ? clamp(res.cur + delta, 0, res.max) : res.cur + delta;
    const sign = delta > 0 ? '+' : '−';
    return `${label} ${sign}${Math.abs(delta)}（当前 ${res.cur}）`;
  }
  throw new Error(`pc.${key} 不支持 op=${op.op}`);
}

function applyNpcOp(c: Campaign, parts: string[], op: KtpStateOp): string {
  const [name, field] = parts;
  if (!name || !field) throw new Error('npc 路径需要 npc.<名字>.<字段>');
  const npc = findOrCreateNpc(c, name);
  switch (field) {
    case 'affection': {
      if (op.op === 'set') {
        const v = Number(op.value);
        if (Number.isNaN(v)) throw new Error('affection 需要数字');
        const old = npc.affection;
        npc.affection = clamp(v, -100, 100);
        npc.attitudeStage = affectionToStage(npc.affection);
        return `「${name}」好感度 ${old} → ${npc.affection}（${npc.attitudeStage}）`;
      }
      if (op.op === 'add') {
        const d = Number(op.value);
        if (Number.isNaN(d)) throw new Error('affection 增减需要数字');
        npc.affection = clamp(npc.affection + d, -100, 100);
        npc.attitudeStage = affectionToStage(npc.affection);
        const sign = d > 0 ? '+' : '−';
        return `「${name}」好感度 ${sign}${Math.abs(d)}（当前 ${npc.affection}，${npc.attitudeStage}）`;
      }
      throw new Error(`affection 不支持 op=${op.op}`);
    }
    case 'emotion': {
      const v = String(op.value);
      if (!EMOTION_TAGS.includes(v as (typeof EMOTION_TAGS)[number]))
        throw new Error(`未知情绪 ${v}`);
      npc.emotion = v as NPC['emotion'];
      return `「${name}」情绪 → ${v}`;
    }
    case 'alive': {
      npc.alive = Boolean(op.value);
      return npc.alive ? `「${name}」存活` : `「${name}」已死亡`;
    }
    default:
      throw new Error(`npc 不支持字段 ${field}`);
  }
}

function applyQuestOp(c: Campaign, parts: string[], op: KtpStateOp): string {
  const [name, field] = parts;
  if (!name) throw new Error('quest 路径需要 quest.<名字>.status');
  const quest = findOrCreateQuest(c, name);
  if (field === 'status' || field === undefined) {
    const v = String(op.value);
    if (!['locked', 'active', 'completed', 'failed'].includes(v))
      throw new Error(`未知任务状态 ${v}`);
    quest.status = v as Quest['status'];
    return `任务「${name}」→ ${QUEST_STATUS_LABEL[v] ?? v}`;
  }
  if (field === 'milestone') {
    // quest.<名字>.milestone，value 为里程碑名（标记完成）
    const msName = String(op.value);
    const ms = quest.milestones.find((m) => m.name === msName);
    if (ms) ms.done = true;
    else quest.milestones.push({ name: msName, done: true });
    return `任务「${name}」里程碑「${msName}」完成`;
  }
  throw new Error(`quest 不支持字段 ${field}`);
}

function applyClueOp(c: Campaign, parts: string[], op: KtpStateOp): string {
  const [name, field] = parts;
  if (!name) throw new Error('clue 路径需要 clue.<名字>.found');
  const clue = findOrCreateClue(c, name);
  if (field === 'found' || field === undefined) {
    clue.found = op.op === 'remove' ? false : Boolean(op.value ?? true);
    if (clue.found && !clue.foundAt) clue.foundAt = c.scene.time || undefined;
    return clue.found ? `获得线索「${name}」` : `线索「${name}」被移除`;
  }
  if (field === 'desc') {
    clue.desc = String(op.value ?? '');
    return `线索「${name}」描述已更新`;
  }
  throw new Error(`clue 不支持字段 ${field}`);
}

function applyWorldOp(c: Campaign, parts: string[], op: KtpStateOp): string {
  const key = parts.join('.');
  if (!key) throw new Error('world 路径缺少字段名');

  if (key === 'present_npcs') {
    const cur = Array.isArray(c.variables.present_npcs)
      ? (c.variables.present_npcs as string[])
      : [];
    if (op.op === 'set') {
      c.variables.present_npcs = Array.isArray(op.value) ? op.value.map(String) : [];
      return `在场 NPC 更新：${(c.variables.present_npcs as string[]).join('、') || '（无）'}`;
    }
    if (op.op === 'add') {
      const names = Array.isArray(op.value) ? op.value.map(String) : [String(op.value)];
      const next = [...cur];
      for (const n of names) if (!next.includes(n)) next.push(n);
      c.variables.present_npcs = next;
      return `「${names.join('、')}」进入场景`;
    }
    if (op.op === 'remove') {
      const names = Array.isArray(op.value) ? op.value.map(String) : [String(op.value)];
      c.variables.present_npcs = cur.filter((n) => !names.includes(n));
      return `「${names.join('、')}」离开场景`;
    }
    throw new Error(`present_npcs 不支持 op=${op.op}`);
  }

  // 通用 world.* → variables
  if (op.op === 'set' || op.op === 'add') {
    c.variables[key] = op.value;
    return `世界变量 ${key} = ${typeof op.value === 'object' ? JSON.stringify(op.value) : String(op.value)}`;
  }
  if (op.op === 'remove') {
    delete c.variables[key];
    return `世界变量 ${key} 已移除`;
  }
  throw new Error(`world 不支持 op=${op.op}`);
}

function applyOne(c: Campaign, op: KtpStateOp): string {
  // 先归一路径（斜杠 JSON-Pointer / 根别名），再分发
  let path = normalizeOpPath(op.path);
  // 归一后多余的物品子路径段（pc.inventory.items.- / pc.inventory.3.loaded 等）：
  // 物品载荷在 value 里，add/remove 一律落到 pc.inventory
  if ((op.op === 'add' || op.op === 'remove') && path.startsWith('pc.inventory.')) {
    path = 'pc.inventory';
  }
  const corrected = path !== op.path;
  const normOp = corrected ? { ...op, path } : op;
  const parts = normOp.path.split('.');
  const ns = parts[0];
  const rest = parts.slice(1);
  let text: string;
  switch (ns) {
    case 'pc':
      text = applyPcOp(c, rest, normOp);
      break;
    case 'npc':
      text = applyNpcOp(c, rest, normOp);
      break;
    case 'quest':
      text = applyQuestOp(c, rest, normOp);
      break;
    case 'clue':
      text = applyClueOp(c, rest, normOp);
      break;
    case 'world':
      text = applyWorldOp(c, rest, normOp);
      break;
    default:
      throw new Error(`未知命名空间 ${ns}`);
  }
  return `${corrected ? '（已自动纠正路径）' : ''}${text}（${op.reason}）`;
}

/** 应用一组 ktp_state ops，返回新 campaign（深拷贝）与中文 diff 列表 */
export function applyStateOps(campaign: Campaign, ops: KtpStateOp[]): ApplyResult {
  const next = structuredClone(campaign);
  const diffs: StateDiff[] = [];
  for (const op of ops) {
    try {
      diffs.push({ text: applyOne(next, op), ok: true });
    } catch (e) {
      diffs.push({
        text: `跳过无效变更 ${op.path}：${e instanceof Error ? e.message : String(e)}`,
        ok: false,
      });
    }
  }
  return { campaign: next, diffs };
}
