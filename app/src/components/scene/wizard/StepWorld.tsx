/**
 * 向导第③步「AI 生成世界」Tab：世界描述 → 初始化提示词 → Kimi 接力 → ktp_init 解析
 * → 预览（可改可删）→ applyKtpInit 写入战役。
 * 作为 StepScenario 的 Tab 嵌入：hideNav 隐藏自带步骤条，onAppliedChange 上报写入状态。
 */
import { useMemo, useState } from 'react';
import { Sparkles, Trash2, Wand2 } from 'lucide-react';
import { parseKtpBlocks } from '@/ktp/parser';
import type { KtpInit } from '@/ktp/schema';
import { applyKtpInit, useCampaignStore } from '@/stores/campaignStore';
import { buildInitPrompt } from '@/data/wizardPrompts';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { CopyButton, StepNav } from './common';
import { RULE_LABEL, toneTextOf } from './utils';
import type { WizardData } from './utils';

type EditWb = KtpInit['worldbook'][number];
type EditNpc = KtpInit['npcs'][number];

export default function StepWorld({
  data,
  update,
  onBack,
  onNext,
  hideNav = false,
  onAppliedChange,
}: {
  data: WizardData;
  update: (patch: Partial<WizardData>) => void;
  onBack?: () => void;
  onNext?: () => void;
  hideNav?: boolean;
  onAppliedChange?: (applied: boolean) => void;
}) {
  const [reply, setReply] = useState('');
  const [parsed, setParsed] = useState<KtpInit | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [applied, setApplied] = useState(false);
  const [busy, setBusy] = useState(false);

  const prompt = useMemo(
    () =>
      data.worldDesc.trim()
        ? buildInitPrompt({
            worldDesc: data.worldDesc,
            tone: toneTextOf(data),
            ruleLabel: RULE_LABEL[data.rule],
            pcName: data.pcName || '调查员',
          })
        : '',
    [data],
  );

  const handleParse = () => {
    const result = parseKtpBlocks(reply);
    const initBlock = result.blocks.find((b) => b.kind === 'ktp_init');
    const errs = result.errors.map((e) => `${e.kind} 第${e.index + 1}块：${e.message}`);
    if (!initBlock || initBlock.kind !== 'ktp_init') {
      setErrors([...errs, '未找到合法的 ktp_init 块——请确认粘贴了 Kimi 的完整回复。']);
      setParsed(null);
      return;
    }
    setErrors(errs);
    setParsed(initBlock.data);
    setApplied(false);
    onAppliedChange?.(false);
  };

  const patchWb = (i: number, patch: Partial<EditWb>) => {
    if (!parsed) return;
    const worldbook = parsed.worldbook.map((w, idx) => (idx === i ? { ...w, ...patch } : w));
    setParsed({ ...parsed, worldbook });
  };
  const patchNpc = (i: number, patch: Partial<EditNpc>) => {
    if (!parsed) return;
    const npcs = parsed.npcs.map((n, idx) => (idx === i ? { ...n, ...patch } : n));
    setParsed({ ...parsed, npcs });
  };

  const handleApply = async () => {
    if (!parsed) return;
    setBusy(true);
    try {
      const store = useCampaignStore.getState();
      if (!store.campaign) return;
      await store.save(applyKtpInit(store.campaign, parsed));
      setApplied(true);
      onAppliedChange?.(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <label className="mb-1 block text-xs text-vt-dim">
        ① 用一段话描述你的世界（时代、地点、核心冲突……）
      </label>
      <Textarea
        value={data.worldDesc}
        onChange={(e) => update({ worldDesc: e.target.value })}
        placeholder="例：1920 年代的美国东海岸，一座以捕鱼业闻名的小镇接连发生失踪案，镇民讳莫如深，海港深处似乎藏着什么……"
        className="glass-panel min-h-24 border-vt-accent text-sm text-vt placeholder:text-vt-sys"
      />

      {prompt && (
        <div className="mt-4">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs text-vt-dim">
              <Wand2 size={13} className="text-vt-accent" />
              ② 初始化提示词（{prompt.length} 字符）——复制后粘贴到 Kimi 发送
            </span>
            <CopyButton text={prompt} label="一键复制" />
          </div>
          <pre className="max-h-44 overflow-auto whitespace-pre-wrap rounded-lg bg-black/30 p-3 text-[11px] leading-relaxed text-vt-sys">
            {prompt}
          </pre>
        </div>
      )}

      <div className="mt-4">
        <label className="mb-1 block text-xs text-vt-dim">③ 把 Kimi 的完整回复粘回这里</label>
        <Textarea
          value={reply}
          onChange={(e) => setReply(e.target.value)}
          placeholder="粘贴包含 ```ktp_init 块的完整回复……"
          className="glass-panel min-h-24 border-vt-accent font-dice text-xs text-vt placeholder:text-vt-sys"
        />
        <button
          onClick={handleParse}
          disabled={!reply.trim()}
          className="glass-panel-accent mt-2 flex items-center gap-1.5 px-4 py-1.5 text-xs text-vt-accent hover:bg-vt-accent-soft disabled:opacity-40"
        >
          <Sparkles size={13} />
          解析回复
        </button>
      </div>

      {errors.length > 0 && (
        <div className="mt-3 space-y-1">
          {errors.map((e, i) => (
            <p key={i} className="text-xs" style={{ color: 'var(--vt-fail)' }}>
              {e}
            </p>
          ))}
        </div>
      )}

      {parsed && (
        <div className="mt-4">
          <div className="mb-2 text-xs text-vt-dim">
            ④ 预览（可改可删）：{parsed.worldbook.length} 条世界书 · {parsed.npcs.length} 个 NPC
          </div>
          <div className="space-y-2">
            {parsed.worldbook.map((w, i) => (
              <div key={i} className="glass-panel p-3">
                <div className="flex items-center gap-2">
                  <Input
                    value={w.name}
                    onChange={(e) => patchWb(i, { name: e.target.value })}
                    className="h-7 flex-1 border-transparent bg-transparent px-0 font-serif-sc text-sm text-vt-accent"
                  />
                  <span className="rounded bg-black/30 px-1.5 py-0.5 text-[10px] text-vt-sys">
                    {w.group ?? '未分组'} · {w.trigger === 'constant' ? '常驻' : '关键词'}
                  </span>
                  <button
                    onClick={() => setParsed({ ...parsed, worldbook: parsed.worldbook.filter((_, x) => x !== i) })}
                    className="text-vt-sys hover:text-vt"
                    title="删除条目"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
                <Textarea
                  value={w.content}
                  onChange={(e) => patchWb(i, { content: e.target.value })}
                  className="mt-1.5 min-h-14 border-transparent bg-black/20 text-xs text-vt-dim"
                />
              </div>
            ))}
            {parsed.npcs.map((n, i) => (
              <div key={i} className="glass-panel-accent p-3">
                <div className="flex items-center gap-2">
                  <Input
                    value={n.name}
                    onChange={(e) => patchNpc(i, { name: e.target.value })}
                    className="h-7 flex-1 border-transparent bg-transparent px-0 font-serif-sc text-sm text-vt-accent"
                  />
                  <span className="rounded bg-black/30 px-1.5 py-0.5 text-[10px] text-vt-sys">
                    好感度 {n.affection}
                  </span>
                  <button
                    onClick={() => setParsed({ ...parsed, npcs: parsed.npcs.filter((_, x) => x !== i) })}
                    className="text-vt-sys hover:text-vt"
                    title="删除 NPC"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
                <p className="mt-1 text-xs text-vt-dim">
                  {n.appearance} {n.personality && `· ${n.personality}`}
                </p>
                <label className="mt-2 block text-[10px] text-vt-sys">真实动机（私密，玩家不可见）</label>
                <Input
                  value={n.motive}
                  onChange={(e) => patchNpc(i, { motive: e.target.value })}
                  className="h-7 border-transparent bg-black/20 text-xs text-vt-dim"
                />
                <label className="mt-1.5 block text-[10px] text-vt-sys">秘密 / 谎言（每行一条）</label>
                <Textarea
                  value={n.secrets.join('\n')}
                  onChange={(e) => patchNpc(i, { secrets: e.target.value.split('\n').filter(Boolean) })}
                  className="min-h-10 border-transparent bg-black/20 text-xs text-vt-dim"
                />
              </div>
            ))}
          </div>
          <button
            onClick={() => void handleApply()}
            disabled={busy || applied || (parsed.worldbook.length === 0 && parsed.npcs.length === 0)}
            className="glass-panel-accent mt-3 px-5 py-2 text-sm text-vt-accent hover:bg-vt-accent-soft disabled:opacity-40"
          >
            {applied ? '已写入战役 ✓' : '确认写入战役'}
          </button>
        </div>
      )}

      {!hideNav && onNext && (
        <StepNav onBack={onBack} onNext={onNext} nextLabel="下一步：开场" nextDisabled={!applied} />
      )}
    </div>
  );
}
