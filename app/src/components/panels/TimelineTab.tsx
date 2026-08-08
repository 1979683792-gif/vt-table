/**
 * 时间轴 Tab：campaign.timeline 倒序大事记；带 floor 的事件可点击，
 * 派发 vt:scroll-floor 自定义事件（ChatFlow 模块监听并滚动定位）。
 */
import { Hash } from 'lucide-react';
import { useCampaignStore } from '@/stores/campaignStore';
import { EmptyHint } from './shared';

export default function TimelineTab() {
  const timeline = useCampaignStore((s) => s.campaign?.timeline) ?? [];
  const reversed = timeline.slice().reverse();

  const scrollToFloor = (floor: number) => {
    window.dispatchEvent(new CustomEvent('vt:scroll-floor', { detail: { floor } }));
  };

  if (reversed.length === 0) {
    return (
      <div className="pt-8">
        <EmptyHint text="尚无大事记，剧情推进后由协议自动写入" />
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto px-3 pb-3 pt-3">
      <ol className="relative space-y-3 border-l border-white/10 pl-4">
        {reversed.map((ev) => (
          <li key={ev.id} className="relative">
            <span
              className="absolute -left-[1.35rem] top-1 h-2 w-2 rounded-full"
              style={{ background: 'var(--vt-accent)', opacity: 0.7 }}
            />
            <p className="text-[10px] tracking-wider text-vt-sys">{ev.time}</p>
            <div className="mt-0.5 flex items-start gap-1.5">
              <p className="min-w-0 flex-1 text-xs leading-relaxed text-vt-dim">{ev.text}</p>
              {ev.floor !== undefined && (
                <button
                  className="flex shrink-0 items-center gap-0.5 rounded border border-white/10 px-1 py-0.5 font-dice text-[9px] text-vt-sys hover:border-vt-accent hover:text-vt-accent"
                  title={`定位到第 ${ev.floor} 楼`}
                  onClick={() => scrollToFloor(ev.floor!)}
                >
                  <Hash size={8} />
                  {ev.floor}
                </button>
              )}
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
