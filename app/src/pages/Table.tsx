import { useEffect } from 'react';
import { useNavigate } from 'react-router';
import { motion, AnimatePresence } from 'framer-motion';
import { PanelLeft, PanelRight, X } from 'lucide-react';
import TopBar from '@/components/scene/TopBar';
import BackgroundLayer from '@/components/scene/BackgroundLayer';
import ChatFlow from '@/components/chat/ChatFlow';
import InputArea from '@/components/chat/InputArea';
import CharacterSheet from '@/components/panels/CharacterSheet';
import BoardTabs from '@/components/panels/BoardTabs';
import { useCampaignStore } from '@/stores/campaignStore';
import { useUiStore, normalizeMood } from '@/stores/uiStore';
import { useIsDesktop } from '@/hooks/use-media';

export default function Table() {
  const navigate = useNavigate();
  const campaign = useCampaignStore((s) => s.campaign);
  const {
    leftCollapsed,
    rightCollapsed,
    toggleLeft,
    toggleRight,
    mobileLeftOpen,
    mobileRightOpen,
    setMobileLeftOpen,
    setMobileRightOpen,
    setMood,
  } = useUiStore();
  const isDesktop = useIsDesktop();

  // 无战役时回首页
  useEffect(() => {
    if (!campaign) navigate('/', { replace: true });
  }, [campaign, navigate]);

  // mood：scene.mood 优先，归一化后写 uiStore 与 <html data-mood>
  const sceneMood = campaign?.scene?.mood;
  useEffect(() => {
    const mood = normalizeMood(sceneMood);
    setMood(mood);
    document.documentElement.dataset.mood = mood;
    return () => {
      document.documentElement.dataset.mood = 'daily';
    };
  }, [sceneMood, setMood]);

  if (!campaign) return null;

  const leftPanel = (
    <div className="glass-panel h-full overflow-hidden">
      <CharacterSheet />
    </div>
  );
  const rightPanel = (
    <div className="glass-panel h-full overflow-hidden">
      <BoardTabs />
    </div>
  );

  return (
    <div className="relative flex h-[100dvh] flex-col overflow-hidden">
      <BackgroundLayer />

      {/* 顶栏 48px */}
      <header className="glass-panel z-20 mx-2 mt-2 flex h-12 shrink-0 items-stretch">
        {!isDesktop && (
          <button
            className="flex items-center px-3 text-vt-dim"
            onClick={() => setMobileLeftOpen(true)}
            aria-label="打开角色卡"
          >
            <PanelLeft size={18} />
          </button>
        )}
        <div className="min-w-0 flex-1">
          <TopBar />
        </div>
        {!isDesktop && (
          <button
            className="flex items-center px-3 text-vt-dim"
            onClick={() => setMobileRightOpen(true)}
            aria-label="打开世界看板"
          >
            <PanelRight size={18} />
          </button>
        )}
      </header>

      {/* 三栏主体 */}
      <div className="flex min-h-0 flex-1 gap-2 p-2">
        {/* 左栏 280px / 折叠细条 40px（桌面） */}
        {isDesktop &&
          (leftCollapsed ? (
            <button
              className="glass-panel flex w-10 shrink-0 items-start justify-center pt-3 text-vt-sys hover:text-vt"
              onClick={toggleLeft}
              title="展开角色卡"
            >
              <PanelLeft size={16} />
            </button>
          ) : (
            <aside className="relative w-[280px] shrink-0">
              {leftPanel}
              <button
                className="absolute right-2 top-2 z-10 text-vt-sys hover:text-vt"
                onClick={toggleLeft}
                title="折叠角色卡"
              >
                <X size={14} />
              </button>
            </aside>
          ))}

        {/* 中栏：对话流 + 输入区 */}
        <main className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="glass-panel min-h-0 flex-1 overflow-hidden">
            <ChatFlow />
          </div>
          <div className="glass-panel h-28 shrink-0">
            <InputArea />
          </div>
        </main>

        {/* 右栏 360px / 折叠细条 40px（桌面） */}
        {isDesktop &&
          (rightCollapsed ? (
            <button
              className="glass-panel flex w-10 shrink-0 items-start justify-center pt-3 text-vt-sys hover:text-vt"
              onClick={toggleRight}
              title="展开世界看板"
            >
              <PanelRight size={16} />
            </button>
          ) : (
            <aside className="relative w-[360px] shrink-0">
              {rightPanel}
              <button
                className="absolute right-2 top-2 z-10 text-vt-sys hover:text-vt"
                onClick={toggleRight}
                title="折叠世界看板"
              >
                <X size={14} />
              </button>
            </aside>
          ))}
      </div>

      {/* 移动端抽屉（<1024px） */}
      <AnimatePresence>
        {!isDesktop && mobileLeftOpen && (
          <>
            <motion.div
              key="left-mask"
              className="fixed inset-0 z-30 bg-black/50"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobileLeftOpen(false)}
            />
            <motion.aside
              key="left-drawer"
              className="fixed inset-y-0 left-0 z-40 w-[280px] p-2"
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'tween', duration: 0.25 }}
            >
              <div className="relative h-full">
                {leftPanel}
                <button
                  className="absolute right-3 top-3 z-10 text-vt-sys"
                  onClick={() => setMobileLeftOpen(false)}
                >
                  <X size={16} />
                </button>
              </div>
            </motion.aside>
          </>
        )}
        {!isDesktop && mobileRightOpen && (
          <>
            <motion.div
              key="right-mask"
              className="fixed inset-0 z-30 bg-black/50"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobileRightOpen(false)}
            />
            <motion.aside
              key="right-drawer"
              className="fixed inset-y-0 right-0 z-40 w-[360px] max-w-[85vw] p-2"
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'tween', duration: 0.25 }}
            >
              <div className="relative h-full">
                {rightPanel}
                <button
                  className="absolute right-3 top-3 z-10 text-vt-sys"
                  onClick={() => setMobileRightOpen(false)}
                >
                  <X size={16} />
                </button>
              </div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}
