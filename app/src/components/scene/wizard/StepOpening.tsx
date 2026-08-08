/**
 * 向导第④步：开始跑团。
 * 第③步导入的剧本包含 opening 时：展示预览，主按钮「以剧本开场」（opening 落第 1 楼
 * + 初始快照 + 应用场景 → /table），次按钮保留「AI 生成开场」。
 * 无 opening 时走 AI 开场（开场提示词接力）/ 跳过（默认场景直接开局）。
 */
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { BookOpen, Sparkles } from 'lucide-react';
import { parseKtpBlocks } from '@/ktp/parser';
import type { KtpScene } from '@/ktp/schema';
import { useCampaignStore } from '@/stores/campaignStore';
import { useChatStore } from '@/stores/chatStore';
import { buildOpeningPrompt } from '@/data/wizardPrompts';
import { Textarea } from '@/components/ui/textarea';
import { CopyButton } from './common';
import { RULE_LABEL, toneTextOf } from './utils';
import type { WizardData } from './utils';

const DEFAULT_SCENES: Record<string, KtpScene> = {
  cthulhu: { location: '阿卡姆镇·老街', time: '1925-10-31 21:00', time_of_day: 'night', weather: 'fog', mood: 'mystery' },
  fantasy: { location: '白港·冒险者酒馆', time: '纪元 742 年·丰收祭前夜', time_of_day: 'dusk', weather: 'clear', mood: 'daily' },
  wuxia: { location: '金陵城·听雨楼', time: '永安三年·暮春', time_of_day: 'dusk', weather: 'rain', mood: 'daily' },
  scifi: { location: '新曙光城·下城区街道', time: '2187-06-15 23:10', time_of_day: 'night', weather: 'rain', mood: 'mystery' },
  custom: { location: '陌生的旅店', time: '第一日·夜', time_of_day: 'night', weather: 'clear', mood: 'daily' },
};

export default function StepOpening({ data }: { data: WizardData }) {
  const navigate = useNavigate();
  const [reply, setReply] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [ready, setReady] = useState<{ scene: KtpScene | null; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const campaign = useCampaignStore((s) => s.campaign);
  const prompt = useMemo(() => {
    if (!campaign) return '';
    return buildOpeningPrompt({
      campaignName: campaign.name,
      tone: toneTextOf(data),
      ruleLabel: RULE_LABEL[data.rule],
      pc: campaign.pc,
      worldDesc: data.worldDesc,
    });
  }, [campaign, data]);

  const handleParse = () => {
    const result = parseKtpBlocks(reply);
    const sceneBlock = result.blocks.find((b) => b.kind === 'ktp_scene');
    const errs = result.errors.map((e) => `${e.kind} 第${e.index + 1}块：${e.message}`);
    if (!result.displayText.trim()) errs.push('未解析到开场正文。');
    if (!sceneBlock) errs.push('未找到 ktp_scene 块——仍可进入主界面，场景将使用默认值。');
    setErrors(errs);
    setReady({
      scene: sceneBlock && sceneBlock.kind === 'ktp_scene' ? sceneBlock.data : null,
      text: result.displayText.trim(),
    });
  };

  /** 写入场景与开场消息，进入 /table */
  const enterTable = async (scene: KtpScene, openingText: string, raw?: string) => {
    const store = useCampaignStore.getState();
    const c = store.campaign;
    if (!c) return;
    setBusy(true);
    try {
      store.applyScene(scene);
      if (openingText) {
        const chat = useChatStore.getState();
        await chat.loadMessages(c.id); // 绑定 campaignId 以便持久化
        const msg = chat.append({ role: 'assistant', content: openingText, rawContent: raw });
        store.snapshotAt(msg.floor); // 楼层快照（R6.1），供回到第 N 楼
      }
      navigate('/table');
    } finally {
      setBusy(false);
    }
  };

  const handleSkip = () => {
    const scene = DEFAULT_SCENES[data.toneKey] ?? DEFAULT_SCENES.custom;
    void enterTable(scene, '');
  };

  /* ── 剧本开场：第③步导入的剧本包含 opening ── */
  const packOpening = data.packApplied ? data.pack?.opening?.trim() : undefined;
  const packScene: KtpScene | null = data.pack?.scene
    ? {
        location: data.pack.scene.location,
        time: data.pack.scene.time ?? '',
        time_of_day: data.pack.scene.time_of_day,
        weather: data.pack.scene.weather,
        mood: data.pack.scene.mood,
        lighting: data.pack.scene.lighting,
      }
    : null;

  return (
    <div>
      {packOpening && (
        <div className="mb-6">
          <div className="mb-2 flex items-center gap-1.5 text-xs text-vt-dim">
            <BookOpen size={12} className="text-vt-accent" />
            剧本自带开场（{data.pack?.name}）
          </div>
          {packScene && (
            <div className="glass-panel-accent mb-2 px-4 py-2 text-center">
              <span className="font-serif-sc text-sm tracking-[0.3em] text-vt-accent">
                {packScene.location}
              </span>
              <div className="mt-0.5 text-[11px] text-vt-sys">
                {[packScene.time, packScene.weather, packScene.mood].filter(Boolean).join(' · ')}
              </div>
            </div>
          )}
          <div className="glass-panel max-h-56 overflow-auto p-4">
            <p className="whitespace-pre-wrap font-serif-sc text-sm leading-loose text-vt">
              {packOpening}
            </p>
          </div>
          <button
            onClick={() =>
              void enterTable(
                packScene ?? DEFAULT_SCENES[data.toneKey] ?? DEFAULT_SCENES.custom,
                packOpening,
              )
            }
            disabled={busy}
            className="glass-panel-accent mt-4 w-full py-3 font-serif-sc text-base text-vt-accent transition-colors hover:bg-vt-accent-soft disabled:opacity-40"
          >
            以剧本开场，进入 /table →
          </button>

          <div className="mt-6 border-t border-vt-accent pt-4 text-xs text-vt-dim">
            或者：让 AI 重新生成开场
          </div>
        </div>
      )}

      {prompt && (
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-xs text-vt-dim">
              ① 开场提示词（{prompt.length} 字符）——复制后粘贴到 Kimi 发送
            </span>
            <CopyButton text={prompt} label="一键复制" />
          </div>
          <pre className="max-h-44 overflow-auto whitespace-pre-wrap rounded-lg bg-black/30 p-3 text-[11px] leading-relaxed text-vt-sys">
            {prompt}
          </pre>
        </div>
      )}

      <div className="mt-4">
        <label className="mb-1 block text-xs text-vt-dim">② 把 Kimi 的开场回复粘回这里</label>
        <Textarea
          value={reply}
          onChange={(e) => setReply(e.target.value)}
          placeholder="粘贴包含开场正文与 ```ktp_scene 块的完整回复……"
          className="glass-panel min-h-24 border-vt-accent text-sm text-vt placeholder:text-vt-sys"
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
            <p key={i} className="text-xs" style={{ color: 'var(--vt-warn)' }}>
              {e}
            </p>
          ))}
        </div>
      )}

      {ready && (
        <div className="mt-4">
          <div className="mb-2 text-xs text-vt-dim">③ 开场预览</div>
          {ready.scene && (
            <div className="glass-panel-accent mb-2 px-4 py-2 text-center">
              <span className="font-serif-sc text-sm tracking-[0.3em] text-vt-accent">
                {ready.scene.location}
              </span>
              <div className="mt-0.5 text-[11px] text-vt-sys">
                {[ready.scene.time, ready.scene.weather, ready.scene.mood].filter(Boolean).join(' · ')}
              </div>
            </div>
          )}
          {ready.text && (
            <div className="glass-panel max-h-56 overflow-auto p-4">
              <p className="whitespace-pre-wrap font-serif-sc text-sm leading-loose text-vt">{ready.text}</p>
            </div>
          )}
          <button
            onClick={() =>
              void enterTable(
                ready.scene ?? DEFAULT_SCENES[data.toneKey] ?? DEFAULT_SCENES.custom,
                ready.text,
                reply,
              )
            }
            disabled={busy || (!ready.text && !ready.scene)}
            className="glass-panel-accent mt-4 w-full py-3 font-serif-sc text-base text-vt-accent transition-colors hover:bg-vt-accent-soft disabled:opacity-40"
          >
            揭开帷幕，进入 /table →
          </button>
        </div>
      )}

      <div className="mt-6 border-t border-vt-accent pt-4">
        <button
          onClick={handleSkip}
          disabled={busy}
          className="text-xs text-vt-sys underline decoration-dotted underline-offset-4 hover:text-vt-dim"
        >
          跳过此步，以默认场景直接开局 →
        </button>
      </div>
    </div>
  );
}
