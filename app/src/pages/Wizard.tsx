/**
 * 开局向导 /wizard（新四步流程）：
 * ① 选择规则（基调模板为可选折叠区）→ ② 创建人物 / 导入角色卡
 * → ③ 导入剧本包（可选，忽略包内规则与角色卡）/ AI 生成世界 / 空白开局
 * → ④ 开始跑团（剧本开场优先，否则 AI 开场 / 跳过）→ /table。
 * 战役在第②步完成时创建，后续步骤 update；Home 暂存的剧本包在此预载。
 */
import { useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronLeft } from 'lucide-react';
import { useCampaignStore } from '@/stores/campaignStore';
import { cn } from '@/lib/utils';
import BackgroundLayer from '@/components/scene/BackgroundLayer';
import StepRuleTone from '@/components/scene/wizard/StepRuleTone';
import StepPersona from '@/components/scene/wizard/StepPersona';
import StepScenario from '@/components/scene/wizard/StepScenario';
import StepOpening from '@/components/scene/wizard/StepOpening';
import { consumeStagedPack, initialWizardData, presetCard, toneTextOf } from '@/components/scene/wizard/utils';
import type { WizardData } from '@/components/scene/wizard/utils';

const STEPS = ['选择规则', '人物', '剧本', '开始跑团'] as const;

export default function Wizard() {
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  // Home 暂存的剧本包：预选包内规则（用户可改），第③步自动载入预览
  const [data, setData] = useState<WizardData>(() => {
    const base = initialWizardData();
    const staged = consumeStagedPack();
    if (!staged) return base;
    const next = { ...base, ...staged };
    if (staged.rule) Object.assign(next, presetCard(staged.rule));
    return next;
  });
  const createdIdRef = useRef<string | null>(null);

  const update = (patch: Partial<WizardData>) => {
    setData((cur) => {
      const next = { ...cur, ...patch };
      // 规则切换 → 角色卡字段重置为该预设
      if (patch.rule && patch.rule !== cur.rule) Object.assign(next, presetCard(patch.rule));
      return next;
    });
  };

  /** 第②步完成：创建（或更新）战役并写入角色卡与基调 */
  const handleCardDone = async () => {
    const store = useCampaignStore.getState();
    const pcPatch = {
      name: data.pcName.trim() || '调查员',
      persona: data.persona,
      avatar: data.avatar,
      attributes: data.attributes,
      skills: data.skills,
      resources: data.resources,
      inventory: data.inventory,
      statusEffects: data.statusEffects,
      className: data.rule === 'dnd5e' ? data.className : undefined,
      race: data.rule === 'dnd5e' ? data.race : undefined,
      level: data.rule === 'dnd5e' || data.rule === 'bloodmage' ? data.level : undefined,
      spells: data.rule === 'bloodmage' ? data.spells : undefined,
    };
    const tone = toneTextOf(data);
    if (createdIdRef.current) {
      store.updateCampaignMeta({ name: data.name.trim() || '未命名战役', tone });
      store.updatePc(pcPatch);
    } else {
      const c = await store.create(data.name.trim() || '未命名战役', data.rule);
      createdIdRef.current = c.id;
      store.updateCampaignMeta({ tone });
      store.updatePc(pcPatch);
    }
    setStep(2);
  };

  return (
    <div className="relative min-h-[100dvh] overflow-hidden">
      <BackgroundLayer />
      <div className="relative z-10 mx-auto max-w-3xl px-4 py-8 sm:px-6">
        <header className="mb-6 flex items-center gap-3">
          <button
            onClick={() => navigate('/')}
            className="glass-panel flex items-center gap-1 px-3 py-1.5 text-xs text-vt-dim transition-colors hover:text-vt"
          >
            <ChevronLeft size={14} />
            首页
          </button>
          <h1 className="font-serif-sc text-xl text-vt">开局向导</h1>
        </header>

        {/* 步骤条 */}
        <div className="mb-6 flex items-center">
          {STEPS.map((label, i) => (
            <div key={label} className={cn('flex items-center', i < STEPS.length - 1 && 'flex-1')}>
              <button
                onClick={() => i < step && setStep(i)}
                disabled={i >= step}
                className="flex items-center gap-2"
              >
                <span
                  className={cn(
                    'flex h-7 w-7 items-center justify-center rounded-full border font-dice text-xs transition-colors',
                    i === step
                      ? 'border-vt-accent text-vt-accent'
                      : i < step
                        ? 'border-vt-accent bg-vt-accent-soft text-vt-accent'
                        : 'border-vt-sys/40 text-vt-sys',
                  )}
                  style={{ borderColor: i <= step ? 'var(--vt-accent-border)' : undefined }}
                >
                  {i + 1}
                </span>
                <span
                  className={cn(
                    'hidden text-xs sm:inline',
                    i === step ? 'text-vt' : i < step ? 'text-vt-dim' : 'text-vt-sys',
                  )}
                >
                  {label}
                </span>
              </button>
              {i < STEPS.length - 1 && (
                <div
                  className="mx-2 h-px flex-1 sm:mx-3"
                  style={{ background: i < step ? 'var(--vt-accent-border)' : 'rgba(255,255,255,0.08)' }}
                />
              )}
            </div>
          ))}
        </div>

        {/* 毛玻璃卡片 + 步进动画 */}
        <div className="glass-panel p-5 sm:p-7">
          <AnimatePresence mode="wait">
            <motion.div
              key={step}
              initial={{ opacity: 0, x: 48 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -48 }}
              transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] as [number, number, number, number] }}
            >
              <h2 className="mb-4 font-serif-sc text-lg text-vt">{STEPS[step]}</h2>
              {step === 0 && <StepRuleTone data={data} update={update} onNext={() => setStep(1)} />}
              {step === 1 && (
                <StepPersona data={data} update={update} onBack={() => setStep(0)} onNext={() => void handleCardDone()} />
              )}
              {step === 2 && (
                <StepScenario data={data} update={update} onBack={() => setStep(1)} onNext={() => setStep(3)} />
              )}
              {step === 3 && <StepOpening data={data} />}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}
