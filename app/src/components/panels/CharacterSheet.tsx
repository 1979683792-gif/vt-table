/**
 * 左栏角色卡（280px，移动端抽屉同内容）：
 * 头像上传 / 资源条（浮字+低值呼吸）/ 属性技能（点击技能发起判定）/ 物品与状态效果 / 编辑抽屉。
 */
import { useState } from 'react';
import { BookOpen, Camera, ChevronDown, Dices, Droplets, FileDown, Lock, PencilLine, Sparkles, User } from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useCampaignStore } from '@/stores/campaignStore';
import { useDiceStore } from '@/stores/diceStore';
import { useChatStore } from '@/stores/chatStore';
import { useUiStore } from '@/stores/uiStore';
import type { CheckCardPayload } from '@/components/chat/relayStore';
import { useRelayStore } from '@/components/chat/relayStore';
import { LEVEL_LABEL } from '@/engine/dice';
import type { KtpStateOp } from '@/ktp/schema';
import { BLOOD_POWER_LIBRARY, bloodPowerPlan } from '@/data/bloodPowers';
import type { BloodPowerDef } from '@/data/bloodPowers';
import ResourceItem from './ResourceItem';
import PcEditSheet from './PcEditSheet';
import { PanelSection, EmptyHint } from './shared';
import { abilityMod, featuresFor } from '@/data/dndClasses';
import {
  castPlan,
  maxCircleForLevel,
  spellByName,
  spellDcForCircle,
  SPELL_KIND_LABEL,
  SPELL_LIBRARY,
} from '@/data/spells';
import type { SpellDef, SpellKind } from '@/data/spells';
import { makeAsset, readFileAsDataUrl } from './panelUtils';
import { useFilePicker } from './useFilePicker';
import { exportPcCard } from '@/utils/pcCard';

/**
 * 技能掷骰规格（纯函数，可单测）：
 *  - dnd5e/bloodmage：expr = d20±技能值（技能值作修正），无 target —— 前端不裁决成败，
 *    由主持人按自报 DC 判定（避免 target=技能值(如1) 导致永远「成功」的语义错误）；
 *  - coc7/custom：d100 vs 技能值（前端按规则给出 success level）。
 */
export function skillRollSpec(rule: string, value: number): { expr: string; target?: number } {
  if (rule === 'dnd5e' || rule === 'bloodmage') {
    return { expr: value === 0 ? 'd20' : `d20${value > 0 ? '+' : ''}${value}` };
  }
  return { expr: 'd100', target: value };
}

/** 掷骰/施法/异能结果片段追加预填到输入框（由玩家补充描述后再发给主持人） */
function prefillAppend(text: string): void {
  useRelayStore.getState().requestPrefill(text, { append: true });
}

/** 判定片段格式：判定「label」：expr=total[ vs target][ → 大成功] */
export function checkSnippet(
  label: string,
  expr: string,
  total: number,
  target?: number,
  level?: keyof typeof LEVEL_LABEL,
): string {
  return `（判定「${label}」：${expr}=${total}${target !== undefined ? ` vs ${target}` : ''}${level ? ` → ${LEVEL_LABEL[level]}` : ''}）`;
}

/**
 * 技能判定主流程（导出供单测）：掷骰 → 判定卡进对话流 → 结果入 pendingResults
 * （有/无 level 都入，随玩家下次发送回执给主持人），同时把结果片段预填到输入框。
 */
export function performSkillRoll(name: string, value: number, rule: string): void {
  const { expr, target } = skillRollSpec(rule, value);
  const label = `技能判定·${name}`;
  const res = useDiceStore.getState().execute({
    label,
    expr,
    // d20 系不传 rule：避免引擎按默认 DC=10 误裁决，level 留空由主持人判定
    rule: target === undefined ? undefined : rule,
    target,
    mode: 'open',
  });
  const payload: CheckCardPayload = {
    logId: res.entry.id,
    label,
    expr,
    rolls: res.outcome.rolls,
    kept: res.outcome.kept,
    total: res.outcome.total,
    target,
    level: res.check?.level,
    mode: 'open',
  };
  useChatStore.getState().append({
    role: 'system-check',
    content: '::vt-check::' + JSON.stringify(payload),
  });
  useRelayStore.getState().addPendingResult({
    label,
    expr,
    roll: res.outcome.total,
    target,
    ...(res.check?.level ? { level: res.check.level } : {}),
  });
  prefillAppend(checkSnippet(label, expr, res.outcome.total, target, res.check?.level));
}

/** 法术类别徽标配色（与法术书 tag 徽标并列的小色块） */
const SPELL_KIND_BADGE_CLASS: Record<SpellKind, string> = {
  auto: 'bg-emerald-500/15 text-emerald-300',
  attack: 'bg-rose-500/15 text-rose-300',
  check: 'bg-sky-500/15 text-sky-300',
  save: 'bg-amber-500/15 text-amber-300',
};

/** 法术类别行为说明（徽标 tooltip） */
const SPELL_KIND_TOOLTIP: Record<SpellKind, string> = {
  auto: '施展即生效，无需判定',
  attack: 'd20+智力修正 vs 目标 AC，主持人裁决命中',
  check: 'd20+智力修正 vs 主持人给定难度',
  save: '目标需通过 DC 8+环阶×2 豁免，主持人裁决',
};

/**
 * 施法主流程（导出供单测）：
 *  - 0 环戏法：本地消息，不耗 MP、不发回执；
 *  - MP 不足：本地提示，不扣不掷；
 *  - 其余：MP 不立即扣除——扣减 op 入队 pendingStateOps，等玩家把消息真正发给
 *    主持人后由 relay.flushPendingStateOps 统一结算（四类统一，旧「失败扣一半」规则废止）；
 *    auto 必定成功 / save 对方豁免：前端不掷骰，actionText 入 pendingActions 回执；
 *    attack/check：掷 d20+智力修正（不传 rule/target——前端不裁决，主持人按 AC/难度裁决）。
 */
export function performCastSpell(sp: SpellDef, intMod: number, mpCur: number): void {
  const chat = useChatStore.getState();
  if (sp.cost === 0) {
    chat.append({ role: 'system-diff', content: `施展 ${sp.name}（0 环戏法，不消耗法力）` });
    return;
  }
  if (mpCur < sp.cost) {
    chat.append({
      role: 'system-diff',
      content: `法力不足，无法施展 ${sp.name}（需要 ${sp.cost} 点，当前 ${mpCur}）`,
    });
    return;
  }
  const plan = castPlan(sp, intMod);
  // MP 扣减延迟：入队待发，玩家发送给主持人成功后由 relay.flushPendingStateOps 结算
  useRelayStore
    .getState()
    .queueStateOps([{ op: 'add', path: 'pc.mp', value: -sp.cost, reason: `施展 ${sp.name}` }]);

  if (plan.roll === null) {
    const brief =
      plan.kind === 'auto'
        ? `施展 ${sp.name}（必定成功），法力 −${sp.cost}（将在发送后结算）`
        : `施展 ${sp.name}（对方豁免 DC ${spellDcForCircle(sp.circle)}），法力 −${sp.cost}（将在发送后结算）`;
    chat.append({ role: 'system-diff', content: brief });
    useRelayStore.getState().addPendingAction(plan.actionText);
    prefillAppend(
      `（施展「${sp.name}」：${plan.kind === 'auto' ? '必定成功' : `对方豁免 DC ${spellDcForCircle(sp.circle)}`}，MP −${sp.cost}）`,
    );
    return;
  }

  const { expr, label } = plan.roll;
  const res = useDiceStore.getState().execute({ label, expr, mode: 'open' });
  const payload: CheckCardPayload = {
    logId: res.entry.id,
    label,
    expr,
    rolls: res.outcome.rolls,
    kept: res.outcome.kept,
    total: res.outcome.total,
    mode: 'open',
  };
  chat.append({ role: 'system-check', content: '::vt-check::' + JSON.stringify(payload) });
  chat.append({
    role: 'system-diff',
    content: `法力 −${sp.cost}（施展 ${sp.name}，将在发送后结算）`,
  });
  useRelayStore.getState().addPendingResult({ label, expr, roll: res.outcome.total });
  prefillAppend(`（施展「${sp.name}」：${expr}=${res.outcome.total}，MP −${sp.cost}）`);
}

/**
 * 血族异能主流程（导出供单测）：BE 扣减与再生的 HP 恢复不立即应用——入队 pendingStateOps，
 * 等玩家发送给主持人后由 relay.flushPendingStateOps 结算；再生治疗骰仍在点击时掷
 * （按当前 HP 缺口封顶，结果写进 actionText/预填）。
 * 血能不足：本地警告，不入队不掷。
 */
export function performBloodPower(p: BloodPowerDef, level: number): void {
  const chat = useChatStore.getState();
  const campaign = useCampaignStore.getState().campaign;
  if (!campaign) return;
  const pc = campaign.pc;
  const be = pc.resources.find((r) => r.key.toLowerCase() === 'be' || r.label === '血能');
  const beCur = be?.cur ?? 0;
  if (beCur < p.cost) {
    chat.append({
      role: 'system-diff',
      content: `血能不足，无法使用 ${p.name}（需要 ${p.cost} 点，当前 ${beCur}）`,
    });
    return;
  }
  // 用资源实际 key 构造路径（key 可能是中文，如「血能」），applyPcOp 按 key 匹配不会造出幻影资源；
  // 扣减延迟：入队待发，玩家发送给主持人成功后由 relay.flushPendingStateOps 结算
  const ops: KtpStateOp[] = [
    { op: 'add', path: `pc.${be!.key}`, value: -p.cost, reason: `使用血族异能 ${p.name}` },
  ];

  const plan = bloodPowerPlan(p, level);
  let actionText = plan.actionText;
  let healAmount: number | undefined;

  if (plan.healExpr) {
    // 再生：掷治疗骰（不裁决，仅取点数），按 HP 缺口封顶后恢复
    const { outcome } = useDiceStore
      .getState()
      .execute({ label: '再生', expr: plan.healExpr, mode: 'open' });
    const hp = pc.resources.find(
      (r) => r.key.toLowerCase() === 'hp' || r.label === '生命' || r.label === '生命值',
    );
    const gap = hp && hp.max > 0 ? Math.max(0, hp.max - hp.cur) : outcome.total;
    healAmount = Math.min(outcome.total, gap);
    // HP 恢复同样延迟结算（按点击时的当前缺口封顶）
    if (hp && healAmount > 0) {
      ops.push({ op: 'add', path: `pc.${hp.key}`, value: healAmount, reason: '再生' });
    }
    actionText = plan.actionText.replace('{heal}', String(healAmount));
  }

  useRelayStore.getState().queueStateOps(ops);
  useRelayStore.getState().addPendingAction(actionText);
  chat.append({
    role: 'system-diff',
    content: `血能 −${p.cost}（使用 ${p.name}，将在发送后结算）${healAmount !== undefined ? `，恢复 HP +${healAmount}（将在发送后结算）` : ''}`,
  });
  prefillAppend(
    `（使用「${p.name}」：血能 −${p.cost}${plan.dc !== undefined ? `，对方豁免 DC ${plan.dc}` : ''}${healAmount !== undefined ? `，恢复 HP +${healAmount}` : ''}）`,
  );
}

export default function CharacterSheet() {
  const campaign = useCampaignStore((s) => s.campaign);
  const reducedMotion = useUiStore((s) => s.reducedMotion);
  const pcLocked = useUiStore((s) => s.pcLocked);
  const settleMode = useUiStore((s) => s.settleMode);
  /** 结算模式外锁定人物卡编辑入口（技能判定/施展/资源消耗等游玩行为不受影响） */
  const locked = pcLocked && !settleMode;
  const [editOpen, setEditOpen] = useState(false);
  const [openNotes, setOpenNotes] = useState<Record<number, boolean>>({});
  const [featuresOpen, setFeaturesOpen] = useState(false);
  const [spellbookOpen, setSpellbookOpen] = useState(false);
  const [bloodOpen, setBloodOpen] = useState(false);
  const [learnOpen, setLearnOpen] = useState(false);

  const pc = campaign?.pc;

  const avatarPicker = useFilePicker((file) => {
    void (async () => {
      const cur = useCampaignStore.getState().campaign;
      if (!cur) return;
      const dataUrl = await readFileAsDataUrl(file);
      const next = structuredClone(cur);
      next.assets.push(makeAsset('avatar', dataUrl));
      next.pc.avatar = dataUrl;
      void useCampaignStore.getState().save(next);
    })();
  });

  if (!campaign || !pc) {
    return (
      <div className="flex h-full items-center justify-center text-sm italic text-vt-sys">
        尚未载入角色
      </div>
    );
  }

  /** 点击技能名 → 该技能判定（判定卡进对话流 + 结果入回执） */
  const rollSkill = (name: string, value: number) => {
    performSkillRoll(name, value, campaign.ruleSystem);
  };

  const attrEntries = Object.entries(pc.attributes);
  const skillEntries = Object.entries(pc.skills);
  const classFeatures =
    campaign.ruleSystem === 'dnd5e' && pc.className
      ? featuresFor(pc.className, pc.level ?? 1)
      : [];

  /* ── 法术书（血族法师房规 / 任何已习得法术的角色） ── */
  const knownSpells = (pc.spells ?? [])
    .map((n) => spellByName(n))
    .filter((s): s is SpellDef => !!s);
  const spellsByCircle = new Map<number, SpellDef[]>();
  for (const sp of knownSpells) {
    const arr = spellsByCircle.get(sp.circle) ?? [];
    arr.push(sp);
    spellsByCircle.set(sp.circle, arr);
  }
  const circleGroups = [...spellsByCircle.entries()].sort((a, b) => a[0] - b[0]);
  const mpRes = pc.resources.find((r) => r.key.toLowerCase() === 'mp');
  const showSpellbook = knownSpells.length > 0 || campaign.ruleSystem === 'bloodmage';
  const maxCircle = maxCircleForLevel(pc.level ?? 1);
  const learnable = SPELL_LIBRARY.filter(
    (s) => s.circle <= maxCircle && !(pc.spells ?? []).includes(s.name),
  );

  /** 点击法术 → 施展（四分类：必定成功/攻击掷骰/行动判定/对方豁免；施展即扣全额 MP） */
  const castSpell = (sp: SpellDef) => {
    performCastSpell(sp, abilityMod(pc.attributes['智力'] ?? 10), mpRes?.cur ?? 0);
  };

  /** 研习新法术：写入 pc.spells（走 updatePc 权威覆盖） */
  const learnSpell = (sp: SpellDef) => {
    useCampaignStore.getState().updatePc({ spells: [...(pc.spells ?? []), sp.name] });
  };

  /* ── 血族异能（血族法师房规 / 任何拥有血能资源的角色） ── */
  const beRes = pc.resources.find((r) => r.key.toLowerCase() === 'be' || r.label === '血能');
  const showBloodPowers = campaign.ruleSystem === 'bloodmage' || !!beRes;

  /** 点击异能 → 使用（扣血能；再生掷治疗骰并按 HP 缺口封顶） */
  const useBloodPower = (p: BloodPowerDef) => {
    performBloodPower(p, pc.level ?? 1);
  };

  return (
    <div className="flex h-full flex-col">
      {/* 结算模式提示细条 */}
      {settleMode && (
        <div className="border-b border-[#c9a86a]/30 bg-[#c9a86a]/10 px-3 py-1 text-center text-[10px] text-[#c9a86a]">
          主神空间结算中——可调整人物卡，结束后请重新锁定
        </div>
      )}
      {/* 顶部：头像 / 姓名 / persona */}
      <div className="flex items-start gap-3 border-b border-white/5 p-3 pr-7">
        <button
          className="group relative h-20 w-20 shrink-0 overflow-hidden rounded-xl border border-vt-accent bg-white/5 disabled:cursor-not-allowed disabled:opacity-50"
          onClick={avatarPicker.open}
          disabled={locked}
          title={locked ? '结算模式外不可修改' : '上传/替换头像'}
        >
          {pc.avatar ? (
            <img src={pc.avatar} alt={pc.name} className="h-full w-full object-cover" />
          ) : (
            <span className="flex h-full w-full items-center justify-center text-vt-sys">
              <User size={30} />
            </span>
          )}
          <span className="absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 transition-opacity group-hover:opacity-100">
            <Camera size={18} className="text-vt" />
          </span>
        </button>
        {avatarPicker.input}
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <h2 className="truncate font-serif-sc text-lg font-semibold text-vt">{pc.name}</h2>
            <span className="flex shrink-0 flex-wrap items-center justify-end gap-1">
              {settleMode ? (
                <button
                  className="flex items-center gap-1 rounded-md border border-[#c9a86a] bg-[#c9a86a]/15 px-1.5 py-0.5 text-[10px] text-[#c9a86a] hover:bg-[#c9a86a]/25"
                  title="结束结算并重新锁定人物卡"
                  onClick={() => {
                    if (window.confirm('结束主神空间结算并重新锁定人物卡？')) {
                      useUiStore.getState().setSettleMode(false);
                      useUiStore.getState().setPcLocked(true);
                    }
                  }}
                >
                  <Lock size={10} />
                  结算中·结束结算
                </button>
              ) : (
                <button
                  className="flex items-center gap-1 rounded-md border border-white/10 px-1.5 py-0.5 text-[10px] text-vt-sys hover:border-vt-accent hover:text-vt-accent"
                  title="人物卡仅在回归主神空间结算时可修改"
                  onClick={() => {
                    if (
                      window.confirm('人物卡仅在回归主神空间结算时可修改。进入结算模式？')
                    ) {
                      useUiStore.getState().setSettleMode(true);
                    }
                  }}
                >
                  <Lock size={10} />
                  人物卡锁定
                </button>
              )}
              <button
                className="flex items-center rounded-md border border-white/10 p-1 text-vt-dim hover:border-vt-accent hover:text-vt-accent"
                onClick={() => exportPcCard(pc, campaign.ruleSystem)}
                title="导出角色卡（curtain-pc JSON，含当前成长）"
              >
                <FileDown size={11} />
              </button>
              <button
                className="flex items-center gap-1 rounded-md border border-white/10 px-1.5 py-0.5 text-[10px] text-vt-dim hover:border-vt-accent hover:text-vt-accent disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-white/10 disabled:hover:text-vt-dim"
                onClick={() => setEditOpen(true)}
                disabled={locked}
                title={locked ? '结算模式外不可修改' : '编辑角色卡'}
              >
                {locked ? <Lock size={10} /> : <PencilLine size={10} />}
                编辑
              </button>
            </span>
          </div>
          {(pc.level !== undefined || pc.race || pc.className) && (
            <p className="mt-1 text-xs text-vt-accent">
              {[
                pc.level !== undefined ? `Lv.${pc.level}` : '',
                pc.race ?? '',
                pc.className ?? '',
              ]
                .filter(Boolean)
                .join(' ')}
            </p>
          )}
          {classFeatures.length > 0 && (
            <div className="mt-1">
              <button
                className="flex items-center gap-1 text-[10px] text-vt-dim hover:text-vt-accent"
                onClick={() => setFeaturesOpen((v) => !v)}
                aria-expanded={featuresOpen}
              >
                <motion.span
                  className="block"
                  animate={{ rotate: featuresOpen ? 180 : 0 }}
                  transition={{ duration: reducedMotion ? 0 : 0.2 }}
                >
                  <ChevronDown size={10} />
                </motion.span>
                职业特质（{classFeatures.length}）
              </button>
              <AnimatePresence initial={false}>
                {featuresOpen && (
                  <motion.ul
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: reducedMotion ? 0 : 0.2 }}
                    className="mt-1 space-y-1 overflow-hidden"
                  >
                    {classFeatures.map((f) => (
                      <li key={f.level} className="flex items-start gap-1.5">
                        <span className="mt-px shrink-0 rounded bg-vt-accent-soft px-1 font-dice text-[9px] leading-4 text-vt-accent">
                          Lv{f.level}
                        </span>
                        <span className="min-w-0 text-[10px] leading-4">
                          <span className="text-vt">{f.name}</span>
                          <span className="ml-1 text-vt-sys">{f.desc}</span>
                        </span>
                      </li>
                    ))}
                  </motion.ul>
                )}
              </AnimatePresence>
            </div>
          )}
          {pc.persona ? (
            <p className="mt-1 line-clamp-3 text-[11px] leading-relaxed text-vt-dim">{pc.persona}</p>
          ) : (
            <p className="mt-1 text-[11px] italic text-vt-sys">暂无人物描述</p>
          )}
        </div>
      </div>

      <ScrollArea className="min-h-0 flex-1">
        <div className="space-y-5 p-3">
          {/* 资源区 */}
          <section>
            <PanelSection title="资 源" />
            {pc.resources.length === 0 ? (
              <EmptyHint text="尚无资源条目" />
            ) : (
              <div className="space-y-3">
                {pc.resources.map((r) => (
                  <ResourceItem key={r.key} res={r} />
                ))}
              </div>
            )}
          </section>

          {/* 属性（只读网格） */}
          <section>
            <PanelSection title="属 性" />
            {attrEntries.length === 0 ? (
              <EmptyHint text="尚无属性" />
            ) : (
              <div className="grid grid-cols-3 gap-1.5">
                {attrEntries.map(([k, v]) => (
                  <div
                    key={k}
                    className="rounded-md border border-white/5 bg-white/[0.03] px-1.5 py-1 text-center"
                  >
                    <div className="truncate text-[10px] text-vt-sys">{k}</div>
                    <div className="font-dice text-sm text-vt">{v}</div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* 技能（点击名称发起判定） */}
          <section>
            <PanelSection title="技 能" extra={<Dices size={11} className="text-vt-sys" />} />
            {skillEntries.length === 0 ? (
              <EmptyHint text="尚无技能" />
            ) : (
              <div className="grid grid-cols-2 gap-1.5">
                {skillEntries.map(([k, v]) => (
                  <button
                    key={k}
                    className="group rounded-md border border-white/5 bg-white/[0.03] px-2 py-1 text-left transition-colors hover:border-vt-accent hover:bg-vt-accent-soft"
                    onClick={() => rollSkill(k, v)}
                    title={`发起「${k}」判定`}
                  >
                    <span className="truncate text-[11px] text-vt-dim group-hover:text-vt-accent">
                      {k}
                    </span>
                    <span className="float-right font-dice text-[11px] text-vt">{v}</span>
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* 法术书（点击法术=施展；研习新法术走环阶上限） */}
          {showSpellbook && (
            <section>
              <PanelSection title="法 术 书" extra={<BookOpen size={11} className="text-vt-sys" />} />
              <button
                className="mb-1.5 flex items-center gap-1 text-[11px] text-vt-dim hover:text-vt-accent"
                onClick={() => setSpellbookOpen((v) => !v)}
                aria-expanded={spellbookOpen}
              >
                <motion.span
                  className="block"
                  animate={{ rotate: spellbookOpen ? 180 : 0 }}
                  transition={{ duration: reducedMotion ? 0 : 0.2 }}
                >
                  <ChevronDown size={10} />
                </motion.span>
                已知法术（{knownSpells.length}）
                {mpRes && (
                  <span className="ml-auto font-dice text-[10px] text-vt-sys">
                    法力 {mpRes.cur}/{mpRes.max}
                  </span>
                )}
              </button>
              <AnimatePresence initial={false}>
                {spellbookOpen && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: reducedMotion ? 0 : 0.2 }}
                    className="overflow-hidden"
                  >
                    {circleGroups.length === 0 ? (
                      <EmptyHint text="尚未研习法术" />
                    ) : (
                      circleGroups.map(([circle, list]) => (
                        <div key={circle} className="mb-2">
                          <div className="mb-1 font-dice text-[10px] text-vt-sys">
                            {circle === 0 ? '0 环戏法' : `${circle} 环 · DC ${spellDcForCircle(circle)}`}
                          </div>
                          <div className="space-y-1">
                            {list.map((sp) => (
                              <button
                                key={sp.name}
                                className="group w-full rounded-md border border-white/5 bg-white/[0.03] px-2 py-1 text-left transition-colors hover:border-vt-accent hover:bg-vt-accent-soft"
                                onClick={() => castSpell(sp)}
                                title={`施展「${sp.name}」：${SPELL_KIND_TOOLTIP[sp.kind]}`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="truncate text-[11px] text-vt-dim group-hover:text-vt-accent">
                                    {sp.name}
                                  </span>
                                  <span className="flex shrink-0 items-center gap-1">
                                    <span className="rounded bg-vt-accent-soft px-1 font-dice text-[9px] leading-4 text-vt-accent">
                                      {sp.tag}
                                    </span>
                                    <span
                                      className={`rounded px-1 font-dice text-[9px] leading-4 ${SPELL_KIND_BADGE_CLASS[sp.kind]}`}
                                      title={SPELL_KIND_TOOLTIP[sp.kind]}
                                    >
                                      {SPELL_KIND_LABEL[sp.kind]}
                                    </span>
                                    <span className="font-dice text-[10px] text-vt-sys">
                                      {sp.cost > 0 ? `${sp.cost}MP` : '戏法'}
                                    </span>
                                  </span>
                                </div>
                                <div className="mt-0.5 line-clamp-2 text-[10px] leading-snug text-vt-sys">
                                  {sp.desc}
                                </div>
                              </button>
                            ))}
                          </div>
                        </div>
                      ))
                    )}
                    <button
                      className="mt-1 flex w-full items-center justify-center gap-1 rounded-md border border-vt-accent/40 py-1.5 text-[11px] text-vt-accent hover:bg-vt-accent-soft disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
                      onClick={() => setLearnOpen(true)}
                      disabled={locked}
                      title={locked ? '结算模式外不可修改' : undefined}
                    >
                      {locked ? <Lock size={11} /> : <Sparkles size={11} />}
                      研习新法术（可学至 {maxCircle} 环）
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>
            </section>
          )}

          {/* 血族异能（点击=使用，消耗血能 BE） */}
          {showBloodPowers && (
            <section>
              <PanelSection title="血 族 异 能" extra={<Droplets size={11} className="text-vt-sys" />} />
              <button
                className="mb-1.5 flex items-center gap-1 text-[11px] text-vt-dim hover:text-vt-accent"
                onClick={() => setBloodOpen((v) => !v)}
                aria-expanded={bloodOpen}
              >
                <motion.span
                  className="block"
                  animate={{ rotate: bloodOpen ? 180 : 0 }}
                  transition={{ duration: reducedMotion ? 0 : 0.2 }}
                >
                  <ChevronDown size={10} />
                </motion.span>
                异能（{BLOOD_POWER_LIBRARY.length}）
                {beRes && (
                  <span className="ml-auto font-dice text-[10px] text-vt-sys">
                    血能 {beRes.cur}/{beRes.max}
                  </span>
                )}
              </button>
              <AnimatePresence initial={false}>
                {bloodOpen && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: reducedMotion ? 0 : 0.2 }}
                    className="overflow-hidden"
                  >
                    <div className="space-y-1">
                      {BLOOD_POWER_LIBRARY.map((p) => (
                        <button
                          key={p.name}
                          className="group w-full rounded-md border border-white/5 bg-white/[0.03] px-2 py-1 text-left transition-colors hover:border-vt-accent hover:bg-vt-accent-soft"
                          onClick={() => useBloodPower(p)}
                          title={`使用「${p.name}」：消耗 ${p.cost} 点血能`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-[11px] text-vt-dim group-hover:text-vt-accent">
                              {p.name}
                            </span>
                            <span className="flex shrink-0 items-center gap-1">
                              <span
                                className={`rounded px-1 font-dice text-[9px] leading-4 ${SPELL_KIND_BADGE_CLASS[p.kind]}`}
                              >
                                {SPELL_KIND_LABEL[p.kind]}
                              </span>
                              <span className="font-dice text-[10px] text-vt-sys">{p.cost}BE</span>
                            </span>
                          </div>
                          <div className="mt-0.5 line-clamp-2 text-[10px] leading-snug text-vt-sys">
                            {p.desc}
                          </div>
                        </button>
                      ))}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </section>
          )}

          {/* 物品栏 */}
          <section>
            <PanelSection title="物 品 栏" />
            {pc.inventory.length === 0 ? (
              <EmptyHint text="行囊空空" />
            ) : (
              <ul className="space-y-1">
                {pc.inventory.map((item, i) => (
                  <li key={`${item.name}-${i}`} className="rounded-md border border-white/5 bg-white/[0.03] px-2 py-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="min-w-0 truncate text-xs text-vt">{item.name}</span>
                      <span className="flex shrink-0 items-center gap-1.5">
                        {item.qty !== undefined && item.qty > 1 && (
                          <span className="rounded-full bg-vt-accent-soft px-1.5 font-dice text-[10px] text-vt-accent">
                            ×{item.qty}
                          </span>
                        )}
                        {item.note && (
                          <button
                            className="text-vt-sys hover:text-vt-dim"
                            onClick={() => setOpenNotes((s) => ({ ...s, [i]: !s[i] }))}
                            aria-label="展开备注"
                          >
                            <motion.span
                              className="block"
                              animate={{ rotate: openNotes[i] ? 180 : 0 }}
                              transition={{ duration: reducedMotion ? 0 : 0.2 }}
                            >
                              <ChevronDown size={12} />
                            </motion.span>
                          </button>
                        )}
                      </span>
                    </div>
                    <AnimatePresence initial={false}>
                      {item.note && openNotes[i] && (
                        <motion.p
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: 'auto', opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: reducedMotion ? 0 : 0.2 }}
                          className="overflow-hidden text-[11px] leading-relaxed text-vt-dim"
                        >
                          {item.note}
                        </motion.p>
                      )}
                    </AnimatePresence>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* 状态效果 */}
          {pc.statusEffects.length > 0 && (
            <section>
              <PanelSection title="状 态 效 果" />
              <div className="flex flex-wrap gap-1.5">
                {pc.statusEffects.map((eff, i) => (
                  <span
                    key={`${eff.name}-${i}`}
                    className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px]"
                    style={{
                      color: 'var(--vt-warn)',
                      borderColor: 'rgba(201,143,74,0.4)',
                      background: 'rgba(201,143,74,0.08)',
                    }}
                    title={eff.desc}
                  >
                    {eff.name}
                    {eff.remain !== undefined && (
                      <span className="font-dice text-[10px] opacity-80">余{eff.remain}轮</span>
                    )}
                  </span>
                ))}
              </div>
            </section>
          )}
        </div>
      </ScrollArea>

      {/* 研习新法术对话框：环阶 ≤ maxCircleForLevel(pc.level) 且未学会 */}
      <Dialog open={learnOpen} onOpenChange={setLearnOpen}>
        <DialogContent className="glass-panel border-vt-accent">
          <DialogHeader>
            <DialogTitle className="font-serif-sc text-vt">研习新法术</DialogTitle>
            <DialogDescription className="text-xs text-vt-sys">
              当前等级可研习至 {maxCircle} 环；点击法术名立即学会。
            </DialogDescription>
          </DialogHeader>
          <ScrollArea className="max-h-[55vh] pr-2">
            {learnable.length === 0 ? (
              <p className="py-6 text-center text-xs italic text-vt-sys">
                当前环阶的法术已全部学会，升级后可研习更高环阶。
              </p>
            ) : (
              [...new Set(learnable.map((s) => s.circle))]
                .sort((a, b) => a - b)
                .map((circle) => (
                  <div key={circle} className="mb-3">
                    <div className="mb-1 font-dice text-[10px] text-vt-sys">
                      {circle === 0 ? '0 环戏法' : `${circle} 环 · 消耗 ${circle * 2}MP · DC ${spellDcForCircle(circle)}`}
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {learnable
                        .filter((s) => s.circle === circle)
                        .map((sp) => (
                          <button
                            key={sp.name}
                            className="rounded-md border border-white/5 bg-white/[0.03] px-2 py-1.5 text-left transition-colors hover:border-vt-accent hover:bg-vt-accent-soft"
                            onClick={() => learnSpell(sp)}
                            title={sp.desc}
                          >
                            <div className="flex items-center justify-between gap-1.5">
                              <span className="truncate text-xs text-vt">{sp.name}</span>
                              <span className="flex shrink-0 items-center gap-1">
                                <span className="rounded bg-vt-accent-soft px-1 font-dice text-[9px] leading-4 text-vt-accent">
                                  {sp.tag}
                                </span>
                                <span
                                  className={`rounded px-1 font-dice text-[9px] leading-4 ${SPELL_KIND_BADGE_CLASS[sp.kind]}`}
                                  title={SPELL_KIND_TOOLTIP[sp.kind]}
                                >
                                  {SPELL_KIND_LABEL[sp.kind]}
                                </span>
                              </span>
                            </div>
                            <div className="mt-0.5 line-clamp-2 text-[10px] leading-snug text-vt-sys">
                              {sp.desc}
                            </div>
                          </button>
                        ))}
                    </div>
                  </div>
                ))
            )}
          </ScrollArea>
        </DialogContent>
      </Dialog>

      <PcEditSheet open={editOpen} onOpenChange={setEditOpen} />
    </div>
  );
}
