/**
 * 角色卡编辑抽屉：属性/技能/资源/物品/状态效果 增删改，保存走 campaignStore.updatePc（权威覆盖）。
 */
import { useRef, useState } from 'react';
import { ArrowUp, FileUp, Lock, Plus, Trash2 } from 'lucide-react';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from '@/components/ui/sheet';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useCampaignStore } from '@/stores/campaignStore';
import { useUiStore } from '@/stores/uiStore';
import type { Item, PlayerCharacter, Resource, StatusEffect } from '@/types';
import { abilityMod, featuresFor, findDndClass, hpForLevel } from '@/data/dndClasses';
import { maxCircleForLevel } from '@/data/spells';
import { deriveResources } from '@/components/scene/wizard/utils';
import { importPcCard } from '@/utils/pcCard';
import { PanelSection } from './shared';

type KV = { k: string; v: string };

function recordToKVs(rec: Record<string, number>): KV[] {
  return Object.entries(rec).map(([k, v]) => ({ k, v: String(v) }));
}
function kvsToRecord(kvs: KV[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const { k, v } of kvs) {
    const key = k.trim();
    if (!key) continue;
    const n = Number(v);
    out[key] = Number.isNaN(n) ? 0 : n;
  }
  return out;
}

const inputCls =
  'w-full rounded-md border border-white/10 bg-white/[0.04] px-2 py-1 text-xs text-vt placeholder:text-vt-sys focus:border-vt-accent focus:outline-none';

function KVEditor({
  rows,
  onChange,
  keyPlaceholder,
}: {
  rows: KV[];
  onChange: (rows: KV[]) => void;
  keyPlaceholder: string;
}) {
  return (
    <div className="space-y-1.5">
      {rows.map((row, i) => (
        <div key={i} className="flex items-center gap-1.5">
          <input
            className={inputCls}
            placeholder={keyPlaceholder}
            value={row.k}
            onChange={(e) => onChange(rows.map((r, j) => (j === i ? { ...r, k: e.target.value } : r)))}
          />
          <input
            className={inputCls + ' font-dice w-16 shrink-0'}
            placeholder="值"
            inputMode="numeric"
            value={row.v}
            onChange={(e) => onChange(rows.map((r, j) => (j === i ? { ...r, v: e.target.value } : r)))}
          />
          <button
            className="shrink-0 text-vt-sys hover:text-[var(--vt-fail)]"
            onClick={() => onChange(rows.filter((_, j) => j !== i))}
            aria-label="删除"
          >
            <Trash2 size={12} />
          </button>
        </div>
      ))}
      <button
        className="flex items-center gap-1 text-[11px] text-vt-dim hover:text-vt-accent"
        onClick={() => onChange([...rows, { k: '', v: '50' }])}
      >
        <Plus size={11} /> 添加
      </button>
    </div>
  );
}

/** 表单主体：仅在抽屉打开时挂载，state 直接以 pc 初始化（关闭即重置草稿） */
function PcEditForm({ pc, onClose }: { pc: PlayerCharacter; onClose: () => void }) {
  const updatePc = useCampaignStore((s) => s.updatePc);
  const ruleSystem = useCampaignStore((s) => s.campaign?.ruleSystem);
  /** 人物卡锁定（结算模式外）：导入覆盖/升一级置灰 */
  const locked = useUiStore((s) => s.pcLocked && !s.settleMode);

  const [name, setName] = useState(pc.name);
  const [persona, setPersona] = useState(pc.persona);
  const [className, setClassName] = useState(pc.className ?? '');
  const [race, setRace] = useState(pc.race ?? '');
  const [level, setLevel] = useState(pc.level !== undefined ? String(pc.level) : '');
  const [attrs, setAttrs] = useState<KV[]>(() => recordToKVs(pc.attributes));
  const [skills, setSkills] = useState<KV[]>(() => recordToKVs(pc.skills));
  const [resources, setResources] = useState<Resource[]>(() => structuredClone(pc.resources));
  const [inventory, setInventory] = useState<Item[]>(() => structuredClone(pc.inventory));
  const [effects, setEffects] = useState<StatusEffect[]>(() => structuredClone(pc.statusEffects));
  const [hint, setHint] = useState('');
  const [importError, setImportError] = useState('');
  const importRef = useRef<HTMLInputElement>(null);

  /** 导入角色卡覆盖：curtain-pc 文件 → 二次确认 → updatePc 全量覆盖（权威操作） */
  const handleImportFile = async (file: File) => {
    setImportError('');
    try {
      let json: unknown;
      try {
        json = JSON.parse(await file.text());
      } catch {
        throw new Error('文件不是合法的 JSON');
      }
      const { pc: imported, ruleSystem: cardRule } = importPcCard(json);
      const ok = window.confirm(
        `将以角色卡「${imported.name}」全量覆盖当前角色卡「${pc.name}」（姓名/属性/技能/资源/物品/状态/法术）。` +
          (cardRule !== ruleSystem ? `\n注意：角色卡规则与当前战役规则不同，请确认后自行核对。` : '') +
          '\n\n此操作不可撤销，确定覆盖？',
      );
      if (!ok) return;
      updatePc({ ...imported });
      onClose();
    } catch (e) {
      setImportError(e instanceof Error ? e.message : '导入失败');
    }
  };

  const isDnd = ruleSystem === 'dnd5e';
  const isBloodmage = ruleSystem === 'bloodmage';
  const dndClass = isDnd ? findDndClass(className.trim()) : undefined;

  /** 血族法师：按房规公式重算 HP/血能/法力/AC（bar 资源 cur 同步差值），返回是否重算 */
  const recalcBloodmage = (nextLevel: number): boolean => {
    if (!resources.some((r) => ['hp', 'be', 'mp', 'ac'].includes(r.key))) return false;
    const targets = deriveResources('bloodmage', kvsToRecord(attrs), { level: nextLevel });
    setResources((rs) =>
      rs.map((r) => {
        const t = targets.find((x) => x.key === r.key);
        if (!t || (r.key !== 'hp' && r.key !== 'be' && r.key !== 'mp' && r.key !== 'ac')) return r;
        if (r.style !== 'bar') return { ...r, cur: t.cur, max: t.max };
        const diff = t.max - r.max;
        return { ...r, max: t.max, cur: Math.max(0, Math.min(t.max, r.cur + diff)) };
      }),
    );
    return true;
  };

  /** 按 5e 成长公式重算 HP.max，cur 同步调整差值；返回是否重算 */
  const recalcHp = (nextLevel: number): boolean => {
    if (!dndClass) return false;
    const conStr = attrs.find((r) => r.k.trim() === '体质')?.v;
    const con = Number(conStr);
    const conMod = abilityMod(Number.isNaN(con) || conStr === undefined ? 10 : con);
    const newMax = hpForLevel(dndClass.hitDie, conMod, nextLevel);
    if (!resources.some((r) => r.key === 'hp')) return false;
    setResources((rs) =>
      rs.map((r) => {
        if (r.key !== 'hp') return r;
        const diff = newMax - r.max;
        return { ...r, max: newMax, cur: Math.max(0, Math.min(newMax, r.cur + diff)) };
      }),
    );
    return true;
  };

  const changeLevel = (raw: string) => {
    setLevel(raw);
    const n = Math.round(Number(raw));
    if (Number.isNaN(n) || n < 1 || n > 20) return;
    if (dndClass) {
      if (recalcHp(n)) setHint('已按等级重算 HP');
    } else if (isBloodmage) {
      if (recalcBloodmage(n)) setHint('已按等级重算 HP/血能/法力');
    }
  };

  const levelUp = () => {
    const cur = Math.round(Number(level)) || 1;
    const next = Math.min(20, cur + 1);
    if (next === cur) return;
    if (isBloodmage) {
      setLevel(String(next));
      recalcBloodmage(next);
      const unlocked = maxCircleForLevel(next) > maxCircleForLevel(cur);
      setHint(
        unlocked
          ? '已按等级重算 HP/血能/法力；可研习新环阶法术，请打开法术书'
          : '已按等级重算 HP/血能/法力',
      );
      return;
    }
    const before = featuresFor(dndClass?.name, cur).length;
    setLevel(String(next));
    recalcHp(next);
    const gained = featuresFor(dndClass?.name, next).slice(before);
    setHint(
      gained.length > 0
        ? `已按等级重算 HP；获得特质：${gained.map((f) => f.name).join('、')}`
        : '已按等级重算 HP',
    );
  };

  const save = () => {
    const levelNum = Math.round(Number(level));
    const patch: Partial<PlayerCharacter> = {
      name: name.trim() || pc.name,
      persona,
      className: className.trim() || undefined,
      race: race.trim() || undefined,
      level: !Number.isNaN(levelNum) && levelNum >= 1 ? Math.min(20, levelNum) : undefined,
      attributes: kvsToRecord(attrs),
      skills: kvsToRecord(skills),
      resources: resources.filter((r) => r.key.trim()).map((r) => ({ ...r, cur: Number(r.cur) || 0, max: Number(r.max) || 0 })),
      inventory: inventory.filter((it) => it.name.trim()),
      statusEffects: effects.filter((e) => e.name.trim()),
    };
    updatePc(patch);
    onClose();
  };

  const setRes = (i: number, patch: Partial<Resource>) =>
    setResources((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const setItem = (i: number, patch: Partial<Item>) =>
    setInventory((arr) => arr.map((it, j) => (j === i ? { ...it, ...patch } : it)));
  const setEff = (i: number, patch: Partial<StatusEffect>) =>
    setEffects((arr) => arr.map((e, j) => (j === i ? { ...e, ...patch } : e)));

  return (
    <>
      <SheetHeader className="border-b border-white/5 p-4 pb-3">
        <SheetTitle className="font-serif-sc text-vt">编辑角色卡</SheetTitle>
        <SheetDescription className="text-xs text-vt-sys">
          手动修改为权威操作，保存后直接覆盖
        </SheetDescription>
      </SheetHeader>

      <ScrollArea className="h-[calc(100%-11rem)]">
          <div className="space-y-5 p-4">
            <section>
              <PanelSection title="基 本" />
              <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="姓名" />
              <textarea
                className={inputCls + ' mt-1.5 min-h-[64px] resize-y'}
                value={persona}
                onChange={(e) => setPersona(e.target.value)}
                placeholder="背景 / 外貌描述"
              />
              <div className="mt-1.5 flex gap-1.5">
                <input
                  className={inputCls}
                  value={race}
                  onChange={(e) => setRace(e.target.value)}
                  placeholder="种族（如 精灵）"
                />
                <input
                  className={inputCls}
                  value={className}
                  onChange={(e) => setClassName(e.target.value)}
                  placeholder="职业（如 法师）"
                />
                <input
                  className={inputCls + ' font-dice w-16 shrink-0'}
                  inputMode="numeric"
                  value={level}
                  onChange={(e) => changeLevel(e.target.value)}
                  placeholder="等级"
                  title="等级（1~20）"
                />
                {(dndClass || isBloodmage) && (
                  <button
                    className="flex shrink-0 items-center gap-0.5 rounded-md border border-vt-accent/40 px-1.5 text-[10px] text-vt-accent hover:bg-vt-accent-soft disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
                    onClick={levelUp}
                    disabled={locked}
                    title={
                      locked
                        ? '结算模式外不可修改'
                        : isBloodmage
                          ? '升一级：按血族法师公式重算 HP/血能/法力'
                          : '升一级：按 5e 成长重算 HP 并获得新特质'
                    }
                  >
                    {locked ? <Lock size={10} /> : <ArrowUp size={10} />}
                    升一级
                  </button>
                )}
              </div>
              {hint && <p className="mt-1 text-[11px] text-vt-accent">{hint}</p>}
            </section>

            <section>
              <PanelSection title="属 性" />
              <KVEditor rows={attrs} onChange={setAttrs} keyPlaceholder="属性名" />
            </section>

            <section>
              <PanelSection title="技 能" />
              <KVEditor rows={skills} onChange={setSkills} keyPlaceholder="技能名" />
            </section>

            <section>
              <PanelSection title="资 源" />
              <div className="space-y-2">
                {resources.map((r, i) => (
                  <div key={i} className="space-y-1 rounded-md border border-white/5 p-2">
                    <div className="flex items-center gap-1.5">
                      <input className={inputCls} value={r.label} placeholder="名称" onChange={(e) => setRes(i, { label: e.target.value })} />
                      <input className={inputCls + ' w-16 shrink-0'} value={r.key} placeholder="键" onChange={(e) => setRes(i, { key: e.target.value })} />
                      <button className="shrink-0 text-vt-sys hover:text-[var(--vt-fail)]" onClick={() => setResources((rs) => rs.filter((_, j) => j !== i))} aria-label="删除资源">
                        <Trash2 size={12} />
                      </button>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <input className={inputCls + ' font-dice w-14'} inputMode="numeric" value={r.cur} onChange={(e) => setRes(i, { cur: Number(e.target.value) })} placeholder="现" />
                      <span className="text-vt-sys">/</span>
                      <input className={inputCls + ' font-dice w-14'} inputMode="numeric" value={r.max} onChange={(e) => setRes(i, { max: Number(e.target.value) })} placeholder="上限" />
                      <select
                        className={inputCls + ' w-[4.5rem]'}
                        value={r.style}
                        onChange={(e) => setRes(i, { style: e.target.value as Resource['style'] })}
                      >
                        <option value="bar">进度条</option>
                        <option value="number">数字</option>
                        <option value="badge">徽章</option>
                      </select>
                      <input
                        type="color"
                        className="h-6 w-7 shrink-0 cursor-pointer rounded border border-white/10 bg-transparent"
                        value={/^#[0-9a-fA-F]{6}$/.test(r.color ?? '') ? r.color : '#c9a86a'}
                        onChange={(e) => setRes(i, { color: e.target.value })}
                        title="颜色"
                      />
                    </div>
                  </div>
                ))}
                <button
                  className="flex items-center gap-1 text-[11px] text-vt-dim hover:text-vt-accent"
                  onClick={() =>
                    setResources((rs) => [...rs, { key: '', label: '', cur: 10, max: 10, style: 'bar' }])
                  }
                >
                  <Plus size={11} /> 添加资源
                </button>
              </div>
            </section>

            <section>
              <PanelSection title="物 品 栏" />
              <div className="space-y-1.5">
                {inventory.map((it, i) => (
                  <div key={i} className="space-y-1 rounded-md border border-white/5 p-2">
                    <div className="flex items-center gap-1.5">
                      <input className={inputCls} value={it.name} placeholder="物品名" onChange={(e) => setItem(i, { name: e.target.value })} />
                      <input
                        className={inputCls + ' font-dice w-14 shrink-0'}
                        inputMode="numeric"
                        value={it.qty ?? ''}
                        placeholder="数量"
                        onChange={(e) => setItem(i, { qty: e.target.value === '' ? undefined : Number(e.target.value) })}
                      />
                      <button className="shrink-0 text-vt-sys hover:text-[var(--vt-fail)]" onClick={() => setInventory((arr) => arr.filter((_, j) => j !== i))} aria-label="删除物品">
                        <Trash2 size={12} />
                      </button>
                    </div>
                    <input className={inputCls} value={it.note ?? ''} placeholder="备注（可选）" onChange={(e) => setItem(i, { note: e.target.value || undefined })} />
                  </div>
                ))}
                <button
                  className="flex items-center gap-1 text-[11px] text-vt-dim hover:text-vt-accent"
                  onClick={() => setInventory((arr) => [...arr, { name: '', qty: 1 }])}
                >
                  <Plus size={11} /> 添加物品
                </button>
              </div>
            </section>

            <section>
              <PanelSection title="状 态 效 果" />
              <div className="space-y-1.5">
                {effects.map((eff, i) => (
                  <div key={i} className="flex items-center gap-1.5">
                    <input className={inputCls} value={eff.name} placeholder="效果名" onChange={(e) => setEff(i, { name: e.target.value })} />
                    <input
                      className={inputCls + ' font-dice w-16 shrink-0'}
                      inputMode="numeric"
                      value={eff.remain ?? ''}
                      placeholder="轮数"
                      onChange={(e) => setEff(i, { remain: e.target.value === '' ? undefined : Number(e.target.value) })}
                    />
                    <button className="shrink-0 text-vt-sys hover:text-[var(--vt-fail)]" onClick={() => setEffects((arr) => arr.filter((_, j) => j !== i))} aria-label="删除效果">
                      <Trash2 size={12} />
                    </button>
                  </div>
                ))}
                <button
                  className="flex items-center gap-1 text-[11px] text-vt-dim hover:text-vt-accent"
                  onClick={() => setEffects((arr) => [...arr, { name: '' }])}
                >
                  <Plus size={11} /> 添加效果
                </button>
              </div>
            </section>
          </div>
        </ScrollArea>

        <div className="border-t border-white/5 p-3">
          <button
            className="mb-2 flex w-full items-center justify-center gap-1.5 rounded-md border border-white/10 py-1.5 text-[11px] text-vt-dim hover:border-vt-accent hover:text-vt-accent disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-white/10 disabled:hover:text-vt-dim"
            onClick={() => importRef.current?.click()}
            disabled={locked}
            title={
              locked
                ? '结算模式外不可修改'
                : '选择 curtain-pc JSON，二次确认后全量覆盖当前角色卡'
            }
          >
            {locked ? <Lock size={11} /> : <FileUp size={11} />}
            导入角色卡覆盖
          </button>
          <input
            ref={importRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleImportFile(f);
              e.target.value = '';
            }}
          />
          {importError && (
            <p className="mb-2 text-[11px]" style={{ color: 'var(--vt-fail)' }}>
              {importError}
            </p>
          )}
          <div className="flex gap-2">
            <button
              className="flex-1 rounded-md border border-white/10 py-1.5 text-xs text-vt-dim hover:text-vt"
              onClick={onClose}
            >
              取消
            </button>
            <button
              className="flex-1 rounded-md py-1.5 text-xs font-medium"
              style={{ background: 'var(--vt-accent)', color: '#0d0f14' }}
              onClick={save}
            >
              保存（权威覆盖）
            </button>
          </div>
        </div>
    </>
  );
}

export default function PcEditSheet({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const pc = useCampaignStore((s) => s.campaign?.pc);
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="left"
        className="w-[320px] border-white/10 bg-[#141820] p-0 text-vt sm:w-[360px]"
      >
        {open && pc && <PcEditForm pc={pc} onClose={() => onOpenChange(false)} />}
      </SheetContent>
    </Sheet>
  );
}
