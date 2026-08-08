/**
 * 向导第②步：人物。两个 Tab——
 * 「创建新角色」（StepCard 全部功能）/「导入角色卡」（curtain-pc JSON → 预览 → 确认采用）。
 * 导入卡与第①步规则不同时：属性/技能/物品/法术保留，resources 按当前规则重算。
 */
import { useRef, useState } from 'react';
import { FileUp, Upload } from 'lucide-react';
import { cn } from '@/lib/utils';
import { findDndClass } from '@/data/dndClasses';
import { importPcCard } from '@/utils/pcCard';
import type { PlayerCharacter } from '@/types';
import StepCard from './StepCard';
import { StepNav } from './common';
import { deriveResources, RULE_LABEL } from './utils';
import type { WizardData } from './utils';

type Tab = 'create' | 'import';

export default function StepPersona({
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
  const [tab, setTab] = useState<Tab>('create');
  return (
    <div>
      {/* Tab 栏 */}
      <div className="mb-5 flex items-center gap-2">
        {(
          [
            ['create', '创建新角色'],
            ['import', '导入角色卡'],
          ] as [Tab, string][]
        ).map(([key, label]) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={cn(
              'rounded-md px-3 py-1.5 text-xs transition-colors',
              tab === key
                ? 'glass-panel-accent text-vt-accent'
                : 'glass-panel text-vt-dim hover:text-vt',
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'create' ? (
        <StepCard data={data} update={update} onBack={onBack} onNext={onNext} />
      ) : (
        <ImportPcPane data={data} update={update} onBack={onBack} onNext={onNext} />
      )}
    </div>
  );
}

/** 导入角色卡：选文件 → 预览卡 → 确认采用 */
function ImportPcPane({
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
  const fileRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');
  const [staged, setStaged] = useState<{ pc: PlayerCharacter; ruleSystem: WizardData['rule'] } | null>(
    null,
  );
  const [adopted, setAdopted] = useState(false);

  const handleFile = async (file: File) => {
    setError('');
    setAdopted(false);
    try {
      let json: unknown;
      try {
        json = JSON.parse(await file.text());
      } catch {
        throw new Error('文件不是合法的 JSON');
      }
      setStaged(importPcCard(json));
    } catch (e) {
      setStaged(null);
      setError(e instanceof Error ? e.message : '导入失败');
    }
  };

  const mismatch = staged !== null && staged.ruleSystem !== data.rule;

  /** 确认采用：字段写入 WizardData；规则不同时 resources 按当前规则重算 */
  const adopt = () => {
    if (!staged) return;
    const { pc } = staged;
    const resources = mismatch
      ? deriveResources(data.rule, pc.attributes, {
          hitDie: findDndClass(pc.className)?.hitDie,
          level: pc.level ?? 1,
        })
      : pc.resources.map((r) => ({ ...r }));
    update({
      pcName: pc.name,
      persona: pc.persona,
      avatar: pc.avatar,
      attributes: { ...pc.attributes },
      skills: { ...pc.skills },
      resources,
      className: pc.className,
      race: pc.race,
      level: pc.level ?? 1,
      spells: pc.spells ? [...pc.spells] : [],
      inventory: pc.inventory.map((it) => ({ ...it })),
      statusEffects: pc.statusEffects.map((e) => ({ ...e })),
    });
    setAdopted(true);
  };

  return (
    <div>
      <button
        onClick={() => fileRef.current?.click()}
        className="glass-panel flex w-full flex-col items-center gap-2 px-4 py-8 text-vt-dim transition-colors hover:border-vt-accent hover:text-vt"
      >
        <Upload size={20} className="text-vt-sys" />
        <span className="text-sm">选择角色卡 JSON 文件（format: curtain-pc）</span>
        <span className="text-[11px] text-vt-sys">角色卡可在跑团中从左侧角色面板导出，成长如实记录</span>
      </button>
      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleFile(f);
          e.target.value = '';
        }}
      />

      {error && (
        <p className="mt-3 text-xs" style={{ color: 'var(--vt-fail)' }}>
          {error}
        </p>
      )}

      {staged && (
        <div className="glass-panel mt-4 p-4">
          <div className="flex items-center gap-3">
            {staged.pc.avatar ? (
              <img
                src={staged.pc.avatar}
                alt={staged.pc.name}
                className="h-12 w-12 rounded-xl border border-vt-accent object-cover"
              />
            ) : (
              <span className="flex h-12 w-12 items-center justify-center rounded-xl border border-white/10 text-vt-sys">
                <FileUp size={16} />
              </span>
            )}
            <div className="min-w-0 flex-1">
              <div className="font-serif-sc text-base text-vt">{staged.pc.name}</div>
              <div className="mt-0.5 text-[11px] text-vt-accent">
                {RULE_LABEL[staged.ruleSystem]}
                {staged.pc.level !== undefined && ` · Lv.${staged.pc.level}`}
                {staged.pc.race && ` · ${staged.pc.race}`}
                {staged.pc.className && ` · ${staged.pc.className}`}
              </div>
            </div>
          </div>

          {staged.pc.persona && (
            <p className="mt-3 line-clamp-3 text-xs leading-relaxed text-vt-dim">{staged.pc.persona}</p>
          )}

          <div className="mt-3 grid grid-cols-3 gap-1.5 sm:grid-cols-6">
            {Object.entries(staged.pc.attributes).map(([k, v]) => (
              <div key={k} className="rounded-md bg-black/25 px-1.5 py-1 text-center">
                <div className="truncate text-[10px] text-vt-sys">{k}</div>
                <div className="font-dice text-xs text-vt">{v}</div>
              </div>
            ))}
          </div>

          <div className="mt-3 flex flex-wrap gap-1.5">
            {staged.pc.resources.map((r) => (
              <span key={r.key} className="rounded-md bg-black/25 px-2 py-1 text-[11px] text-vt-dim">
                {r.label || r.key}{' '}
                <span className="font-dice text-vt">
                  {r.cur}
                  {r.style === 'bar' && <span className="text-vt-sys">/{r.max}</span>}
                </span>
              </span>
            ))}
            <span className="rounded-md bg-black/25 px-2 py-1 text-[11px] text-vt-dim">
              法术 <span className="font-dice text-vt">{staged.pc.spells?.length ?? 0}</span>
            </span>
            <span className="rounded-md bg-black/25 px-2 py-1 text-[11px] text-vt-dim">
              物品 <span className="font-dice text-vt">{staged.pc.inventory.length}</span>
            </span>
          </div>

          {mismatch && (
            <p className="mt-3 text-[11px]" style={{ color: 'var(--vt-warn)' }}>
              角色卡为 {RULE_LABEL[staged.ruleSystem]} 规则，将以当前规则（{RULE_LABEL[data.rule]}
              ）重新映射资源——属性 / 技能 / 物品 / 法术保留，资源按当前规则公式重算。
            </p>
          )}

          <button
            onClick={adopt}
            disabled={adopted}
            className="glass-panel-accent mt-4 px-5 py-2 text-sm text-vt-accent transition-colors hover:bg-vt-accent-soft disabled:opacity-40"
          >
            {adopted ? '已采用 ✓' : '确认采用这张角色卡'}
          </button>
        </div>
      )}

      <StepNav onBack={onBack} onNext={onNext} nextLabel="下一步：剧本" nextDisabled={!adopted} />
    </div>
  );
}
