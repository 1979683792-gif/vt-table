/**
 * 背景控制（spec.md R7.8.4）：
 * - 锁定/解锁（uiStore.bgLocked）：锁定时不随场景切换。
 * - 手动浏览：内置 10 场景 × 2 时段渐变图库缩略图，点选即换；「恢复跟随场景」清除手动选择。
 */
import { Image as ImageIcon, Lock, LockOpen, RotateCcw } from 'lucide-react';
import { useUiStore } from '@/stores/uiStore';
import { useScenePrefs } from '@/data/scenePrefs';
import { GEN_TYPE_IDS, genIdFor, generateBg } from '@/data/bgGenerator';
import type { BgSceneType } from '@/data/bgIndex';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { ScrollArea } from '@/components/ui/scroll-area';
import { cn } from '@/lib/utils';

const SCENE_TYPES = Object.keys(GEN_TYPE_IDS) as BgSceneType[];

export default function BgControls() {
  const bgLocked = useUiStore((s) => s.bgLocked);
  const setBgLocked = useUiStore((s) => s.setBgLocked);
  const manualBg = useScenePrefs((s) => s.manualBg);
  const setManualBg = useScenePrefs((s) => s.setManualBg);

  return (
    <div className="flex items-center">
      <button
        onClick={() => setBgLocked(!bgLocked)}
        className={cn(
          'rounded-md p-2 transition-colors',
          bgLocked ? 'text-vt-accent' : 'text-vt-dim hover:text-vt',
        )}
        title={bgLocked ? '背景已锁定（不随场景切换），点击解锁' : '锁定当前背景'}
        aria-label={bgLocked ? '解锁背景' : '锁定背景'}
      >
        {bgLocked ? <Lock size={16} /> : <LockOpen size={16} />}
      </button>

      <Popover>
        <PopoverTrigger asChild>
          <button
            className={cn(
              'rounded-md p-2 transition-colors',
              manualBg ? 'text-vt-accent' : 'text-vt-dim hover:text-vt',
            )}
            title="浏览背景图库"
            aria-label="浏览背景图库"
          >
            <ImageIcon size={16} />
          </button>
        </PopoverTrigger>
        <PopoverContent className="glass-panel w-[340px] border-vt-accent p-3" align="end">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs text-vt-dim">背景图库（10 场景 × 昼夜）</span>
            {manualBg && (
              <button
                onClick={() => setManualBg(null)}
                className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-vt-accent hover:bg-vt-accent-soft"
              >
                <RotateCcw size={11} />
                恢复跟随场景
              </button>
            )}
          </div>
          <ScrollArea className="h-[300px] pr-2">
            <div className="grid grid-cols-2 gap-2">
              {SCENE_TYPES.flatMap((t) =>
                (['day', 'night'] as const).map((tod) => {
                  const id = genIdFor(t, tod);
                  const file = `gen:${id}`;
                  const active = manualBg === file;
                  return (
                    <button
                      key={id}
                      onClick={() => setManualBg(active ? null : file)}
                      className={cn(
                        'group overflow-hidden rounded-lg border text-left transition-colors',
                        active ? 'border-vt-accent' : 'border-transparent hover:border-vt-accent',
                      )}
                    >
                      <div
                        className="h-16 w-full bg-cover bg-center"
                        style={{ backgroundImage: `url("${generateBg(id)}")` }}
                      />
                      <div className="bg-black/30 px-1.5 py-0.5 text-[10px] text-vt-dim group-hover:text-vt">
                        {t} · {tod === 'day' ? '昼' : '夜'}
                      </div>
                    </button>
                  );
                }),
              )}
            </div>
          </ScrollArea>
        </PopoverContent>
      </Popover>
    </div>
  );
}
