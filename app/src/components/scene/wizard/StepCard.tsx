/**
 * 向导第②步：车卡。
 * 按规则预设生成属性/技能/资源表单；「掷骰分配」（engine/dice roll 自动填充）
 * 与「购点」（手调，点数池约束提示）两种分配方式；姓名 / persona / 头像上传。
 */
import { useRef, useState } from 'react';
import { BookOpen, Dices, Minus, Plus, Shield, Upload } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { StepNav } from './common';
import { attrExpr, buyRule, deriveResources, rollAttributes } from './utils';
import type { WizardData } from './utils';
import { DND_CLASSES, DND_RACES, findDndClass, findDndRace } from '@/data/dndClasses';
import type { DndClass } from '@/data/dndClasses';
import { initialStudyQuota, maxCircleForLevel, pruneSpellsForLevel, spellByName, spellsForCircle } from '@/data/spells';

export default function StepCard({
  data,
  update,
  onBack,
  onNext,
}: {
  data: WizardData;
  update: (patch: Partial<WizardData>) => void;
  onBack: () => void;
  onNext: () => void;
}) {
  const avatarRef = useRef<HTMLInputElement>(null);
  const { pool, min, max } = buyRule(data.rule);
  const attrSum = Object.values(data.attributes).reduce((a, b) => a + b, 0);
  const poolLeft = pool - attrSum;

  const isDnd = data.rule === 'dnd5e';
  const isBloodmage = data.rule === 'bloodmage';
  const [spellHint, setSpellHint] = useState('');
  const dndClass = findDndClass(data.className);
  const dndRace = findDndRace(data.race);
  const recalc = (attrs: Record<string, number>, level: number = data.level) =>
    deriveResources(data.rule, attrs, { hitDie: dndClass?.hitDie, level });

  const setAttr = (key: string, value: number) => {
    const v = Math.round(value);
    if (Number.isNaN(v)) return;
    if (data.allocMode === 'buy') {
      const clamped = Math.max(min, Math.min(max, v));
      const others = attrSum - (data.attributes[key] ?? 0);
      if (others + clamped > pool) return; // 点数池约束
      const attributes = { ...data.attributes, [key]: clamped };
      update({ attributes, resources: recalc(attributes) });
    } else {
      const attributes = { ...data.attributes, [key]: Math.max(0, v) };
      update({ attributes, resources: recalc(attributes) });
    }
  };

  const bump = (key: string, delta: number) => setAttr(key, (data.attributes[key] ?? 0) + delta);

  const handleRollAll = () => {
    const attributes = rollAttributes(data.rule, Object.keys(data.attributes));
    // 掷骰覆盖属性后重新计入种族加值
    if (isDnd && dndRace) {
      for (const [k, v] of Object.entries(dndRace.bonus)) {
        attributes[k] = (attributes[k] ?? 10) + v;
      }
    }
    update({ attributes, resources: recalc(attributes) });
  };

  /* ── DND5e：职业 / 种族 / 等级 ── */

  const selectClass = (c: DndClass) => {
    if (data.className === c.name) {
      // 再点一次取消选择，回退默认生命骰
      update({
        className: undefined,
        resources: deriveResources(data.rule, data.attributes, { level: data.level }),
      });
      return;
    }
    const skills = { ...data.skills };
    for (const s of c.skillPicks) {
      if (s in skills) skills[s] = Math.max(skills[s], 2); // 熟练加值
    }
    update({
      className: c.name,
      skills,
      resources: deriveResources(data.rule, data.attributes, {
        hitDie: c.hitDie,
        level: data.level,
      }),
    });
  };

  const selectRace = (name: string) => {
    const next = findDndRace(name);
    const attributes = { ...data.attributes };
    if (dndRace) {
      // 换种族：先撤掉旧加值
      for (const [k, v] of Object.entries(dndRace.bonus)) {
        attributes[k] = Math.max(1, (attributes[k] ?? 10) - v);
      }
    }
    if (next && next.name !== data.race) {
      for (const [k, v] of Object.entries(next.bonus)) {
        attributes[k] = (attributes[k] ?? 10) + v;
      }
      update({ race: next.name, attributes, resources: recalc(attributes) });
    } else {
      update({ race: undefined, attributes, resources: recalc(attributes) });
    }
  };

  const setLevel = (v: number) => {
    const n = Math.round(v);
    if (Number.isNaN(n)) return;
    const level = Math.max(1, Math.min(20, n));
    if (isBloodmage) {
      // 等级下调：自动剔除超环阶的已选法术并提示
      const { kept, removed } = pruneSpellsForLevel(data.spells, level);
      setSpellHint(removed.length > 0 ? `等级下调，已剔除超环阶法术：${removed.join('、')}` : '');
      update({ level, resources: recalc(data.attributes, level), spells: kept });
      return;
    }
    update({ level, resources: recalc(data.attributes, level) });
  };

  /* ── 血族法师：初始法术研习（戏法 3 个 + 环阶法术 2+等级 个，环阶 ≤ 等级上限） ── */
  const maxCircle = maxCircleForLevel(data.level);
  const quota = initialStudyQuota(data.level);
  const circleOf = (name: string) => spellByName(name)?.circle;
  const learnedCantrips = data.spells.filter((n) => circleOf(n) === 0);
  const learnedLeveled = data.spells.filter((n) => {
    const c = circleOf(n);
    return c !== undefined && c >= 1;
  });
  const toggleSpell = (name: string, circle: number) => {
    if (data.spells.includes(name)) {
      setSpellHint('');
      update({ spells: data.spells.filter((n) => n !== name) });
      return;
    }
    if (circle === 0) {
      if (learnedCantrips.length >= quota.cantrips) {
        setSpellHint(`0 环戏法最多研习 ${quota.cantrips} 个`);
        return;
      }
    } else if (learnedLeveled.length >= quota.leveled) {
      setSpellHint(`环阶法术最多研习 ${quota.leveled} 个（2 + 等级 ${data.level}）`);
      return;
    }
    setSpellHint('');
    update({ spells: [...data.spells, name] });
  };

  const handleAvatar = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => update({ avatar: String(reader.result) });
    reader.readAsDataURL(file);
  };

  return (
    <div>
      {/* 姓名 / 头像 */}
      <div className="mb-5 flex items-start gap-4">
        <button
          onClick={() => avatarRef.current?.click()}
          className="glass-panel flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-full transition-colors hover:border-vt-accent"
          title="上传头像"
        >
          {data.avatar ? (
            <img src={data.avatar} alt="角色头像" className="h-full w-full object-cover" />
          ) : (
            <Upload size={18} className="text-vt-sys" />
          )}
        </button>
        <input
          ref={avatarRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) handleAvatar(f);
            e.target.value = '';
          }}
        />
        <div className="flex-1">
          <label className="mb-1 block text-xs text-vt-dim">角色姓名</label>
          <Input
            value={data.pcName}
            onChange={(e) => update({ pcName: e.target.value })}
            placeholder="调查员的名字"
            className="glass-panel border-vt-accent text-vt placeholder:text-vt-sys"
          />
        </div>
      </div>
      <label className="mb-1 block text-xs text-vt-dim">背景 / 外貌（persona）</label>
      <Textarea
        value={data.persona}
        onChange={(e) => update({ persona: e.target.value })}
        placeholder="一两段话：他是谁、长什么样、为何卷入这个故事……"
        className="glass-panel mb-5 min-h-20 border-vt-accent text-sm text-vt placeholder:text-vt-sys"
      />

      {/* DND5e：职业 / 种族 / 等级（在属性分配之前） */}
      {isDnd && (
        <div className="mb-5 space-y-4">
          {/* 职业 */}
          <div>
            <div className="mb-2 flex items-center gap-1.5 text-xs text-vt-dim">
              <Shield size={12} className="text-vt-accent" />
              职业（决定生命骰与擅长技能）
              {dndClass && (
                <span className="text-vt-accent">
                  —— {dndClass.name} · d{dndClass.hitDie} · 主属性{dndClass.primaryAbility}
                </span>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
              {DND_CLASSES.map((c) => {
                const active = data.className === c.name;
                return (
                  <button
                    key={c.name}
                    onClick={() => selectClass(c)}
                    title={c.desc}
                    className={cn(
                      'glass-panel px-2.5 py-2 text-left transition-all',
                      active
                        ? 'border-vt-accent bg-vt-accent-soft'
                        : 'hover:border-vt-accent',
                    )}
                    style={active ? { borderColor: 'var(--vt-accent)' } : undefined}
                  >
                    <div className={cn('text-xs', active ? 'text-vt-accent' : 'text-vt')}>
                      {c.name}
                      <span className="ml-1.5 font-dice text-[10px] text-vt-sys">d{c.hitDie}</span>
                    </div>
                    <div className="mt-0.5 line-clamp-2 text-[10px] leading-snug text-vt-sys">
                      {c.desc}
                    </div>
                  </button>
                );
              })}
            </div>
            {dndClass && (
              <p className="mt-1.5 text-[11px] text-vt-sys">
                擅长技能（熟练加值 +2）：{dndClass.skillPicks.join('、')}；HP = d{dndClass.hitDie} 满值 + 体质调整值 +（等级-1）×（骰均值 + 体质调整值），AC = 10 + 敏捷调整值。
              </p>
            )}
          </div>

          {/* 种族 + 等级 */}
          <div className="flex flex-col gap-3 sm:flex-row">
            <div className="flex-1">
              <div className="mb-2 text-xs text-vt-dim">种族（加值计入已分配属性）</div>
              <div className="grid grid-cols-3 gap-1.5">
                {DND_RACES.map((r) => {
                  const active = data.race === r.name;
                  const bonusText = Object.entries(r.bonus)
                    .map(([k, v]) => `${k}+${v}`)
                    .join(' ');
                  return (
                    <button
                      key={r.name}
                      onClick={() => selectRace(r.name)}
                      title={`${r.desc}（${bonusText}）`}
                      className={cn(
                        'glass-panel px-2 py-1.5 text-left transition-all',
                        active ? 'bg-vt-accent-soft' : 'hover:border-vt-accent',
                      )}
                      style={active ? { borderColor: 'var(--vt-accent)' } : undefined}
                    >
                      <div className={cn('text-xs', active ? 'text-vt-accent' : 'text-vt')}>
                        {r.name}
                      </div>
                      <div className="font-dice text-[10px] text-vt-sys">{bonusText}</div>
                    </button>
                  );
                })}
              </div>
              {dndRace && (
                <p className="mt-1.5 text-[11px] text-vt-accent">种族加值已计入上方属性。</p>
              )}
            </div>
            <div className="shrink-0 sm:w-28">
              <div className="mb-2 text-xs text-vt-dim">等级（1~20）</div>
              <input
                type="number"
                min={1}
                max={20}
                value={data.level}
                onChange={(e) => setLevel(Number(e.target.value))}
                className="glass-panel w-full px-3 py-2 text-center font-dice text-sm text-vt outline-none focus:border-vt-accent"
              />
            </div>
          </div>
        </div>
      )}

      {/* 血族法师：等级 + 初始法术研习（无职业/种族） */}
      {isBloodmage && (
        <div className="mb-5 space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="shrink-0 sm:w-28">
              <div className="mb-2 text-xs text-vt-dim">等级（1~20）</div>
              <input
                type="number"
                min={1}
                max={20}
                value={data.level}
                onChange={(e) => setLevel(Number(e.target.value))}
                className="glass-panel w-full px-3 py-2 text-center font-dice text-sm text-vt outline-none focus:border-vt-accent"
              />
            </div>
            <p className="text-[11px] leading-relaxed text-vt-sys">
              血族法师无职业与种族：超凡体魄与生俱来。HP = 8 + 体质修正 +（等级-1）×（5 + 体质修正），血能 =
              10 + 体质修正 + 等级，法力 = 10 + 智力修正×2 + 等级×2，AC = 10 + 敏捷修正。
            </p>
          </div>

          <div>
            <div className="mb-2 flex flex-wrap items-center gap-1.5 text-xs text-vt-dim">
              <BookOpen size={12} className="text-vt-accent" />
              初始法术研习（戏法 {quota.cantrips} 个 + 环阶法术 2+等级 个，可学至 {maxCircle} 环）
              <span className="text-vt-accent">
                —— 戏法 已选 {learnedCantrips.length}/{quota.cantrips} · 环阶法术 已选{' '}
                {learnedLeveled.length}/{quota.leveled}
              </span>
            </div>
            {Array.from({ length: maxCircle + 1 }, (_, i) => i).map((circle) => (
              <div key={circle} className="mb-2">
                <div className="mb-1 font-dice text-[10px] text-vt-sys">
                  {circle === 0 ? '0 环戏法' : `${circle} 环法术`}
                </div>
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 md:grid-cols-4">
                  {spellsForCircle(circle).map((sp) => {
                    const active = data.spells.includes(sp.name);
                    return (
                      <button
                        key={sp.name}
                        onClick={() => toggleSpell(sp.name, circle)}
                        title={`${sp.desc}（${sp.tag}系）`}
                        className={cn(
                          'glass-panel px-2 py-1.5 text-left transition-all',
                          active ? 'bg-vt-accent-soft' : 'hover:border-vt-accent',
                        )}
                        style={active ? { borderColor: 'var(--vt-accent)' } : undefined}
                      >
                        <div className={cn('text-xs', active ? 'text-vt-accent' : 'text-vt')}>
                          {sp.name}
                          <span className="ml-1.5 font-dice text-[10px] text-vt-sys">
                            {sp.cost > 0 ? `${sp.cost}MP` : '戏法'}
                          </span>
                        </div>
                        <div className="mt-0.5 line-clamp-2 text-[10px] leading-snug text-vt-sys">
                          {sp.desc}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
            {spellHint && <p className="mt-1 text-[11px]" style={{ color: 'var(--vt-fail)' }}>{spellHint}</p>}
          </div>
        </div>
      )}

      {/* 分配方式 */}
      <div className="mb-3 flex items-center gap-2">
        <span className="text-xs text-vt-dim">属性分配：</span>
        {(['roll', 'buy'] as const).map((m) => (
          <button
            key={m}
            onClick={() => update({ allocMode: m })}
            className={cn(
              'rounded-md px-3 py-1 text-xs transition-colors',
              data.allocMode === m
                ? 'glass-panel-accent text-vt-accent'
                : 'glass-panel text-vt-dim hover:text-vt',
            )}
          >
            {m === 'roll' ? '掷骰分配' : '购点'}
          </button>
        ))}
        {data.allocMode === 'roll' ? (
          <button
            onClick={handleRollAll}
            className="glass-panel-accent ml-auto flex items-center gap-1.5 px-3 py-1.5 text-xs text-vt-accent hover:bg-vt-accent-soft"
          >
            <Dices size={13} />
            掷骰分配全部属性
          </button>
        ) : (
          <span
            className={cn('ml-auto font-dice text-xs', poolLeft < 0 ? 'text-vt' : 'text-vt-accent')}
            style={poolLeft < 0 ? { color: 'var(--vt-fail)' } : undefined}
          >
            剩余点数 {poolLeft} / {pool}
          </span>
        )}
      </div>

      {/* 属性表 */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {Object.entries(data.attributes).map(([k, v]) => (
          <div key={k} className="glass-panel flex items-center justify-between px-3 py-2">
            <div>
              <div className="text-xs text-vt-dim">{k}</div>
              {data.allocMode === 'roll' && (
                <div className="font-dice text-[10px] text-vt-sys">{attrExpr(data.rule, k)}</div>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              {data.allocMode === 'buy' && (
                <button
                  onClick={() => bump(k, -5)}
                  disabled={v - 5 < min}
                  className="rounded p-0.5 text-vt-sys hover:text-vt disabled:opacity-30"
                  aria-label={`${k} 减`}
                >
                  <Minus size={12} />
                </button>
              )}
              <input
                type="number"
                value={v}
                onChange={(e) => setAttr(k, Number(e.target.value))}
                className="w-14 rounded bg-black/30 py-1 text-center font-dice text-sm text-vt outline-none"
              />
              {data.allocMode === 'buy' && (
                <button
                  onClick={() => bump(k, 5)}
                  disabled={v + 5 > max || poolLeft - 5 < 0}
                  className="rounded p-0.5 text-vt-sys hover:text-vt disabled:opacity-30"
                  aria-label={`${k} 加`}
                >
                  <Plus size={12} />
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
      {data.allocMode === 'buy' && (
        <p className="mt-1.5 text-[11px] text-vt-sys">
          购点：单项 {min}~{max}，总点数不超过 {pool}（每次 ±5）。
        </p>
      )}

      {/* 技能表 */}
      <div className="mb-2 mt-5 text-xs text-vt-dim">技能（初始值可手调）</div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-5">
        {Object.entries(data.skills).map(([k, v]) => (
          <label key={k} className="glass-panel flex items-center justify-between px-2.5 py-1.5">
            <span className="text-[11px] text-vt-dim">{k}</span>
            <input
              type="number"
              value={v}
              onChange={(e) => {
                const n = Math.max(0, Math.min(999, Math.round(Number(e.target.value) || 0)));
                update({ skills: { ...data.skills, [k]: n } });
              }}
              className="w-12 rounded bg-black/30 py-0.5 text-center font-dice text-xs text-vt outline-none"
            />
          </label>
        ))}
      </div>

      {/* 资源预览 */}
      <div className="mb-2 mt-5 text-xs text-vt-dim">资源（随属性联动）</div>
      <div className="flex flex-wrap gap-2">
        {data.resources.map((r) => (
          <div key={r.key} className="glass-panel px-3 py-2">
            <span className="text-[11px] text-vt-dim">{r.label}</span>
            <span className="ml-2 font-dice text-sm" style={{ color: r.color ?? 'var(--vt-text)' }}>
              {r.cur}
              {r.style === 'bar' && <span className="text-vt-sys">/{r.max}</span>}
            </span>
          </div>
        ))}
      </div>

      <StepNav onBack={onBack} onNext={onNext} nextLabel="下一步：剧本（可选）" />
    </div>
  );
}
