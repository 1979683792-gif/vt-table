/**
 * 向导第③步：剧本（可跳过）。三个 Tab——
 * 「导入剧本包」（curtain-scenario-pack → 只导入剧情内容，忽略包内规则与角色卡）
 * /「AI 生成世界」（世界描述 → ktp_init 接力，StepWorld 原样）
 * /「空白开局」（空世界 + 基调模板预设世界书）。
 */
import { useRef, useState } from 'react';
import { nanoid } from 'nanoid';
import { FileJson, Globe2, Wand2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useCampaignStore } from '@/stores/campaignStore';
import { TONE_TEMPLATES } from '@/data/toneTemplates';
import { applyPackContent, parseScenarioPack } from '@/utils/scenarioPack';
import StepWorld from './StepWorld';
import { StepNav } from './common';
import { RULE_LABEL } from './utils';
import type { WizardData } from './utils';

type Tab = 'import' | 'ai' | 'blank';

export default function StepScenario({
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
  const [tab, setTab] = useState<Tab>(data.pack ? 'import' : 'ai');
  const [aiApplied, setAiApplied] = useState(false);
  const [busy, setBusy] = useState(false);

  /** 空白开局：空世界，套用基调模板预设世界书（若尚无世界书） */
  const handleBlankNext = async () => {
    setBusy(true);
    try {
      const store = useCampaignStore.getState();
      const c = store.campaign;
      if (c) {
        const tpl = TONE_TEMPLATES.find((t) => t.key === data.toneKey);
        if (tpl && c.worldbook.length === 0) {
          await store.save({
            ...c,
            worldbook: tpl.worldbook.map((w) => ({ ...w, id: nanoid(8), enabled: true })),
          });
        }
      }
      onNext();
    } finally {
      setBusy(false);
    }
  };

  const nextDisabled = tab === 'import' ? !data.packApplied : tab === 'ai' ? !aiApplied : false;

  return (
    <div>
      {/* Tab 栏 */}
      <div className="mb-5 flex flex-wrap items-center gap-2">
        {(
          [
            ['import', '导入剧本包', FileJson],
            ['ai', 'AI 生成世界', Wand2],
            ['blank', '空白开局', Globe2],
          ] as [Tab, string, typeof FileJson][]
        ).map(([key, label, Icon]) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={cn(
              'flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs transition-colors',
              tab === key
                ? 'glass-panel-accent text-vt-accent'
                : 'glass-panel text-vt-dim hover:text-vt',
            )}
          >
            <Icon size={12} />
            {label}
          </button>
        ))}
      </div>

      {tab === 'import' && <ImportPackPane data={data} update={update} />}
      {tab === 'ai' && (
        <StepWorld data={data} update={update} hideNav onAppliedChange={setAiApplied} />
      )}
      {tab === 'blank' && (
        <div className="glass-panel px-4 py-6 text-center">
          <p className="text-sm text-vt-dim">不导入剧本、也不生成世界，以空世界直接开局。</p>
          <p className="mt-2 text-[11px] text-vt-sys">
            将套用第①步所选基调模板的预设世界书；世界与 NPC 可在跑团中随时让 AI 补充。
          </p>
        </div>
      )}

      <StepNav
        onBack={onBack}
        onNext={() => void (tab === 'blank' ? handleBlankNext() : onNext())}
        nextLabel="下一步：开始跑团"
        nextDisabled={busy || nextDisabled}
      />
    </div>
  );
}

/** 导入剧本包：选文件 → 预览剧情内容 → 确认写入（忽略包内规则与角色卡） */
function ImportPackPane({
  data,
  update,
}: {
  data: WizardData;
  update: (patch: Partial<WizardData>) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pack = data.pack;

  const handleFile = async (file: File) => {
    setError('');
    try {
      let json: unknown;
      try {
        json = JSON.parse(await file.text());
      } catch {
        throw new Error('文件不是合法的 JSON');
      }
      update({ pack: parseScenarioPack(json), packApplied: false });
    } catch (e) {
      update({ pack: undefined, packApplied: false });
      setError(e instanceof Error ? e.message : '导入失败');
    }
  };

  /** 确认导入：剧情内容覆盖写入当前战役 */
  const apply = async () => {
    if (!pack) return;
    setBusy(true);
    try {
      const store = useCampaignStore.getState();
      const c = store.campaign;
      if (!c) return;
      await store.save(applyPackContent(c, pack));
      update({ packApplied: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <button
        onClick={() => fileRef.current?.click()}
        className="glass-panel flex w-full flex-col items-center gap-2 px-4 py-6 text-vt-dim transition-colors hover:border-vt-accent hover:text-vt"
      >
        <FileJson size={20} className="text-vt-sys" />
        <span className="text-sm">
          {pack ? '重新选择剧本包 JSON' : '选择剧本包 JSON 文件（format: curtain-scenario-pack）'}
        </span>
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

      {pack && (
        <div className="glass-panel mt-4 p-4">
          <div className="font-serif-sc text-base text-vt">{pack.name}</div>
          {pack.synopsis && (
            <p className="mt-2 line-clamp-3 text-xs leading-relaxed text-vt-dim">{pack.synopsis}</p>
          )}
          {pack.tone && (
            <p className="mt-2 rounded-lg bg-black/20 px-3 py-2 text-[11px] leading-relaxed text-vt-sys italic">
              基调:{pack.tone}
            </p>
          )}
          <div className="mt-3 flex flex-wrap gap-1.5 text-[11px] text-vt-dim">
            <span className="rounded-md bg-black/25 px-2 py-1">
              世界书 <span className="font-dice text-vt">{pack.worldbook.length}</span>
            </span>
            <span className="rounded-md bg-black/25 px-2 py-1">
              NPC <span className="font-dice text-vt">{pack.npcs.length}</span>
            </span>
            <span className="rounded-md bg-black/25 px-2 py-1">
              任务 <span className="font-dice text-vt">{pack.quests.length}</span>
            </span>
            <span className="rounded-md bg-black/25 px-2 py-1">
              线索 <span className="font-dice text-vt">{pack.clues.length}</span>
            </span>
            <span className="rounded-md bg-black/25 px-2 py-1">
              ST 备忘 <span className="font-dice text-vt">{pack.memos.length}</span>
            </span>
            {pack.scene && (
              <span className="rounded-md bg-black/25 px-2 py-1">场景:{pack.scene.location}</span>
            )}
            {pack.opening && (
              <span className="rounded-md bg-black/25 px-2 py-1 text-vt-accent">含开场白</span>
            )}
          </div>

          <p className="mt-3 text-[11px]" style={{ color: 'var(--vt-warn)' }}>
            剧本附带的规则（{RULE_LABEL[pack.ruleSystem]}）与角色卡已被忽略——规则与人物以第①②步为准。
          </p>

          <button
            onClick={() => void apply()}
            disabled={busy || data.packApplied}
            className="glass-panel-accent mt-4 px-5 py-2 text-sm text-vt-accent transition-colors hover:bg-vt-accent-soft disabled:opacity-40"
          >
            {data.packApplied ? '已导入剧情内容 ✓' : '确认导入剧情内容'}
          </button>
        </div>
      )}
    </div>
  );
}
