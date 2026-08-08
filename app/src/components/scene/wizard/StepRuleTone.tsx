/**
 * 向导第①步：选规则预设（四规则卡）。基调模板降级为可折叠小区（可选，
 * 导入剧本包时以剧本 tone 为准）。
 */
import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { TONE_TEMPLATES } from '@/data/toneTemplates';
import type { RuleSystem } from '@/types';
import { cn } from '@/lib/utils';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { StepNav } from './common';
import { toneTextOf } from './utils';
import type { WizardData } from './utils';

const RULE_CARDS: { key: RuleSystem; title: string; desc: string; fields: string }[] = [
  {
    key: 'coc7',
    title: 'COC 7版（克苏鲁的呼唤）',
    desc: 'd100 技能判定（点数 ≤ 技能值即成功），SAN 理智值系统。适合悬疑、恐怖、调查。',
    fields: '属性：力量/体质/体型/敏捷/外貌/智力/意志/教育/幸运 · 资源：HP / SAN / MP',
  },
  {
    key: 'dnd5e',
    title: 'DND 5e（龙与地下城）',
    desc: 'd20 + 修正 ≥ DC 判定，六维属性。适合剑与魔法的高冒险。',
    fields: '属性：力量/敏捷/体质/智力/感知/魅力 · 资源：HP / AC / 金币',
  },
  {
    key: 'bloodmage',
    title: '血族法师（私人房规）',
    desc: '吸血鬼法师私人房规：超凡之力明码标价。血能/法力双资源 + 法术书研习。',
    fields: '属性：力量/敏捷/体质/智力/感知/魅力 · 资源：HP / 血能 / 法力 / AC',
  },
  {
    key: 'custom',
    title: '自定义规则',
    desc: '自建属性 / 技能 / 资源，判定为骰点 ≤ 目标值。适合你自己的家规。',
    fields: '属性与技能可在车卡时自由修改数值',
  },
];

export default function StepRuleTone({
  data,
  update,
  onNext,
}: {
  data: WizardData;
  update: (patch: Partial<WizardData>) => void;
  onNext: () => void;
}) {
  const tonePreview = toneTextOf(data);
  const [toneOpen, setToneOpen] = useState(false);
  return (
    <div>
      <label className="mb-1 block text-xs text-vt-dim">战役名</label>
      <Input
        value={data.name}
        onChange={(e) => update({ name: e.target.value })}
        placeholder="给你的战役起个名字，如《印斯茅斯之影》"
        className="glass-panel mb-5 border-vt-accent text-vt placeholder:text-vt-sys"
      />

      <div className="mb-1 text-xs text-vt-dim">规则预设</div>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4">
        {RULE_CARDS.map((r) => (
          <button
            key={r.key}
            onClick={() => update({ rule: r.key })}
            className={cn(
              'glass-panel p-4 text-left transition-all hover:border-vt-accent',
              data.rule === r.key && 'glass-panel-accent',
            )}
          >
            <div className={cn('font-serif-sc text-sm', data.rule === r.key ? 'text-vt-accent' : 'text-vt')}>
              {r.title}
            </div>
            <div className="mt-2 text-xs leading-relaxed text-vt-dim">{r.desc}</div>
            <div className="mt-2 text-[11px] text-vt-sys">{r.fields}</div>
          </button>
        ))}
      </div>

      {/* 基调模板：可折叠小区（可选；导入剧本包时以剧本 tone 为准） */}
      <div className="mt-6">
        <button
          onClick={() => setToneOpen((v) => !v)}
          aria-expanded={toneOpen}
          className="flex items-center gap-1.5 text-xs text-vt-dim transition-colors hover:text-vt"
        >
          <ChevronDown
            size={13}
            className={cn('transition-transform', toneOpen && 'rotate-180')}
          />
          世界基调模板（可选）
          <span className="text-vt-sys">—— 导入剧本包时以剧本基调为准，可不选</span>
        </button>
        {toneOpen && (
          <>
            <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-5">
              {TONE_TEMPLATES.map((t) => (
                <button
                  key={t.key}
                  onClick={() => update({ toneKey: t.key })}
                  className={cn(
                    'glass-panel px-3 py-3 text-center transition-all hover:border-vt-accent',
                    data.toneKey === t.key && 'glass-panel-accent',
                  )}
                >
                  <span
                    className={cn(
                      'font-serif-sc text-sm',
                      data.toneKey === t.key ? 'text-vt-accent' : 'text-vt',
                    )}
                  >
                    {t.label}
                  </span>
                </button>
              ))}
              <button
                onClick={() => update({ toneKey: 'custom' })}
                className={cn(
                  'glass-panel px-3 py-3 text-center transition-all hover:border-vt-accent',
                  data.toneKey === 'custom' && 'glass-panel-accent',
                )}
              >
                <span
                  className={cn(
                    'font-serif-sc text-sm',
                    data.toneKey === 'custom' ? 'text-vt-accent' : 'text-vt',
                  )}
                >
                  自定义
                </span>
              </button>
            </div>

            {data.toneKey === 'custom' ? (
              <Textarea
                value={data.customTone}
                onChange={(e) => update({ customTone: e.target.value })}
                placeholder="用一两句话描述你的世界观与叙事偏好……"
                className="glass-panel mt-3 min-h-20 border-vt-accent text-sm text-vt placeholder:text-vt-sys"
              />
            ) : (
              tonePreview && (
                <p className="mt-3 rounded-lg bg-black/20 px-4 py-3 text-xs leading-relaxed text-vt-sys italic">
                  {tonePreview}
                </p>
              )
            )}
          </>
        )}
      </div>

      <StepNav onNext={onNext} nextLabel="下一步：创建人物" />
    </div>
  );
}
