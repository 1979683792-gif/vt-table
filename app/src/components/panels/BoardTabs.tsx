/**
 * 右栏世界看板（360px Tabs）：世界书 / 人物 / 任务 / 时间轴 / 备忘 / 骰子。
 */
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import WorldbookTab from './WorldbookTab';
import NpcTab from './NpcTab';
import QuestTab from './QuestTab';
import TimelineTab from './TimelineTab';
import MemoTab from './MemoTab';
import DiceTab from './DiceTab';

const TABS = [
  { key: 'worldbook', label: '世界书' },
  { key: 'npc', label: '人物' },
  { key: 'quest', label: '任务' },
  { key: 'timeline', label: '时间轴' },
  { key: 'memo', label: '备忘' },
  { key: 'dice', label: '骰子' },
] as const;

export default function BoardTabs() {
  return (
    <Tabs defaultValue="worldbook" className="flex h-full flex-col">
      <TabsList className="mx-2 mt-2 grid h-9 shrink-0 grid-cols-6 gap-0.5 rounded-lg bg-white/[0.04] p-0.5">
        {TABS.map((t) => (
          <TabsTrigger
            key={t.key}
            value={t.key}
            className="rounded-md px-0 text-[11px] text-vt-dim data-[state=active]:bg-vt-accent-soft data-[state=active]:text-vt-accent data-[state=active]:shadow-none"
          >
            {t.label}
          </TabsTrigger>
        ))}
      </TabsList>
      <div className="min-h-0 flex-1">
        <TabsContent value="worldbook" className="h-full data-[state=inactive]:hidden">
          <WorldbookTab />
        </TabsContent>
        <TabsContent value="npc" className="h-full data-[state=inactive]:hidden">
          <NpcTab />
        </TabsContent>
        <TabsContent value="quest" className="h-full data-[state=inactive]:hidden">
          <QuestTab />
        </TabsContent>
        <TabsContent value="timeline" className="h-full data-[state=inactive]:hidden">
          <TimelineTab />
        </TabsContent>
        <TabsContent value="memo" className="h-full data-[state=inactive]:hidden">
          <MemoTab />
        </TabsContent>
        <TabsContent value="dice" className="h-full data-[state=inactive]:hidden">
          <DiceTab />
        </TabsContent>
      </div>
    </Tabs>
  );
}
