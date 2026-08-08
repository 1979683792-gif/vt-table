/**
 * 顶栏 48px（spec.md 4.1 / relay.md 第 2 节）：
 * 战役名 · 当前场景名 · 游戏内时间/天气图标 · 快捷骰 · 背景控制 · 存档（导出/导入整档 JSON）
 * · 设置抽屉 · 「使用流程」问号。移动端精简为图标。
 */
import { useRef, useState } from 'react';
import {
  CircleHelp,
  Cloud,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  Download,
  FileText,
  Moon,
  Sun,
  Sunrise,
  Sunset,
  Upload,
} from 'lucide-react';
import { useCampaignStore } from '@/stores/campaignStore';
import { useChatStore } from '@/stores/chatStore';
import { useDiceStore } from '@/stores/diceStore';
import { exportCampaign, importCampaign } from '@/stores/db';
import { buildLogMarkdown, downloadText } from '@/utils/exportLog';
import { useIsDesktop } from '@/hooks/use-media';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import QuickDice from './QuickDice';
import BgControls from './BgControls';
import SettingsDrawer from './SettingsDrawer';

function TimeIcon({ timeOfDay }: { timeOfDay?: string }) {
  const t = (timeOfDay ?? '').toLowerCase();
  const cls = 'text-vt-dim';
  if (t.includes('dawn') || t.includes('清晨') || t.includes('黎明')) return <Sunrise size={15} className={cls} />;
  if (t.includes('dusk') || t.includes('黄昏') || t.includes('傍晚')) return <Sunset size={15} className={cls} />;
  if (t.includes('night') || t.includes('midnight') || t.includes('夜')) return <Moon size={15} className={cls} />;
  return <Sun size={15} className={cls} />;
}

function WeatherIcon({ weather }: { weather?: string }) {
  const w = (weather ?? '').toLowerCase();
  const cls = 'text-vt-dim';
  if (!w || w.includes('clear') || w.includes('晴')) return null;
  if (w.includes('storm') || w.includes('雷') || w.includes('暴雨')) return <CloudLightning size={15} className={cls} />;
  if (w.includes('rain') || w.includes('雨')) return <CloudRain size={15} className={cls} />;
  if (w.includes('snow') || w.includes('雪')) return <CloudSnow size={15} className={cls} />;
  if (w.includes('fog') || w.includes('mist') || w.includes('雾')) return <CloudFog size={15} className={cls} />;
  if (w.includes('cloud') || w.includes('阴') || w.includes('云')) return <Cloud size={15} className={cls} />;
  return null;
}

const HELP_STEPS = [
  { title: '① 复制提示词', desc: '在输入区写完行动后，点「复制并前往 Kimi」，完整提示词（含世界状态）会进入剪贴板。' },
  { title: '② 到 Kimi 发送', desc: '粘贴到 Kimi 网页版对话框发送，等待主持人（AI）回复。' },
  { title: '③ 粘回回复', desc: '把 Kimi 的完整回复粘回本页的「接收回复」面板，前端会自动解析场景、状态与判定。' },
];

export default function TopBar() {
  const campaign = useCampaignStore((s) => s.campaign);
  const isDesktop = useIsDesktop();
  const fileRef = useRef<HTMLInputElement>(null);
  const [ioError, setIoError] = useState<string | null>(null);

  if (!campaign) return <div className="h-full" />;
  const scene = campaign.scene;

  const handleExport = async () => {
    setIoError(null);
    try {
      const bundle = await exportCampaign(campaign.id);
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `帷幕Table-${campaign.name}-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setIoError(e instanceof Error ? e.message : '导出失败');
    }
  };

  const handleLogExport = (includeMemos: boolean) => {
    const msgs = useChatStore.getState().messages;
    const md = buildLogMarkdown(campaign, msgs, { includeMemos });
    downloadText(`帷幕日志-${campaign.name}-${new Date().toISOString().slice(0, 10)}.md`, md);
  };

  const handleImport = async (file: File) => {
    setIoError(null);
    try {
      const bundle = JSON.parse(await file.text()) as unknown;
      const c = await importCampaign(bundle);
      await useCampaignStore.getState().load(c.id);
      await useChatStore.getState().loadMessages(c.id);
      await useDiceStore.getState().loadLogs(c.id);
    } catch (e) {
      setIoError(e instanceof Error ? e.message : '导入失败');
    }
  };

  return (
    <div className="flex h-full items-center gap-1 px-2 sm:px-3">
      {/* 战役名 · 场景名 */}
      <div className="flex min-w-0 items-baseline gap-2">
        <span className="max-w-[120px] truncate font-serif-sc text-sm text-vt sm:max-w-[200px]">
          {campaign.name}
        </span>
        {isDesktop && scene.location && (
          <>
            <span className="text-vt-sys">·</span>
            <span className="max-w-[220px] truncate text-xs text-vt-dim italic">{scene.location}</span>
          </>
        )}
      </div>

      {/* 游戏内时间 / 天气 */}
      {(scene.time || scene.weather || scene.time_of_day) && (
        <div className="ml-2 flex shrink-0 items-center gap-1.5 text-xs text-vt-dim">
          <TimeIcon timeOfDay={scene.time_of_day} />
          <WeatherIcon weather={scene.weather} />
          {isDesktop && scene.time && <span className="font-dice text-[11px]">{scene.time}</span>}
          {isDesktop && scene.weather && <span className="text-[11px]">{scene.weather}</span>}
        </div>
      )}

      <div className="flex-1" />

      {ioError && isDesktop && (
        <span className="mr-1 max-w-[160px] truncate text-[11px]" style={{ color: 'var(--vt-fail)' }}>
          {ioError}
        </span>
      )}

      <QuickDice />
      <BgControls />

      {/* 存档：导出 / 导入 */}
      <button
        onClick={() => void handleExport()}
        className="rounded-md p-2 text-vt-dim transition-colors hover:text-vt"
        title="导出整档 JSON"
        aria-label="导出整档 JSON"
      >
        <Download size={16} />
      </button>
      <button
        onClick={() => fileRef.current?.click()}
        className="rounded-md p-2 text-vt-dim transition-colors hover:text-vt"
        title="导入整档 JSON"
        aria-label="导入整档 JSON"
      >
        <Upload size={16} />
      </button>
      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleImport(f);
          e.target.value = '';
        }}
      />

      {/* 日志导出 Markdown */}
      <Dialog>
        <DialogTrigger asChild>
          <button
            className="rounded-md p-2 text-vt-dim transition-colors hover:text-vt"
            title="导出跑团日志（Markdown）"
            aria-label="导出跑团日志（Markdown）"
          >
            <FileText size={16} />
          </button>
        </DialogTrigger>
        <DialogContent className="glass-panel border-vt-accent">
          <DialogHeader>
            <DialogTitle className="font-serif-sc text-vt">导出跑团日志</DialogTitle>
            <DialogDescription className="text-xs text-vt-sys">
              正文与判定记录文字化，隐去协议块。「含备忘版」附 ST 备忘与 NPC 秘密档案，仅供赛后复盘。
            </DialogDescription>
          </DialogHeader>
          <div className="flex gap-3 pt-2">
            <button
              onClick={() => handleLogExport(false)}
              className="glass-panel flex-1 rounded-lg px-4 py-3 text-sm text-vt transition-colors hover:border-vt-accent"
            >
              普通版
            </button>
            <button
              onClick={() => handleLogExport(true)}
              className="glass-panel flex-1 rounded-lg px-4 py-3 text-sm text-vt-accent transition-colors hover:border-vt-accent"
            >
              含 ST 备忘版
            </button>
          </div>
        </DialogContent>
      </Dialog>

      <SettingsDrawer />

      {/* 使用流程 */}
      <Dialog>
        <DialogTrigger asChild>
          <button
            className="rounded-md p-2 text-vt-dim transition-colors hover:text-vt"
            title="使用流程"
            aria-label="使用流程"
          >
            <CircleHelp size={16} />
          </button>
        </DialogTrigger>
        <DialogContent className="glass-panel border-vt-accent">
          <DialogHeader>
            <DialogTitle className="font-serif-sc text-vt">使用流程</DialogTitle>
            <DialogDescription className="text-xs text-vt-sys">
              本前端不直接调用 AI，通过剪贴板与 Kimi 网页版接力。
            </DialogDescription>
          </DialogHeader>
          <ol className="space-y-3">
            {HELP_STEPS.map((s) => (
              <li key={s.title} className="glass-panel px-4 py-3">
                <div className="text-sm text-vt-accent">{s.title}</div>
                <div className="mt-1 text-xs leading-relaxed text-vt-dim">{s.desc}</div>
              </li>
            ))}
          </ol>
        </DialogContent>
      </Dialog>
    </div>
  );
}
