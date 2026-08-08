/**
 * 动态背景引擎（spec.md 7.8 / design.md 第 8 节）。
 * 匹配管线：ktp_scene 写入的 campaign.scene → 用户上传图（assets 带 bgKey/tags）优先
 * → data/bgIndex.ts matchBackground（程序化渐变图库）→ 未命中回退 mood 默认图并记 missing_bgs。
 * 表现：1.2s 交叉淡入 + 常驻 Ken Burns 推镜 + mood 滤镜/叠加 + 天气粒子 + 低资源抖动暗角
 * + 深色渐变遮罩保证文字可读；reducedMotion 全部降级为静态。
 */
import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import type { AssetRef, SceneState } from '@/types';
import { useCampaignStore } from '@/stores/campaignStore';
import { useUiStore, normalizeMood } from '@/stores/uiStore';
import { useScenePrefs } from '@/data/scenePrefs';
import { loadBgIndex, matchBackground, normalizeTimeOfDay } from '@/data/bgIndex';
import { resolveBgFile } from '@/data/bgGenerator';
import { cn } from '@/lib/utils';
import WeatherCanvas from './WeatherCanvas';
import { normalizeWeather } from './weather';

type BgAsset = AssetRef & { bgKey?: string };

interface ResolvedBg {
  key: string;
  url: string;
  missedKey?: string;
}

/** 用户上传背景图优先命中（R7.8.3：bgKey 或 tags.location 绑定检索键） */
function matchUserAsset(scene: SceneState, assets: AssetRef[]): ResolvedBg | null {
  const bgs = assets.filter((a): a is BgAsset => a.kind === 'bg');
  if (bgs.length === 0) return null;
  const tod = normalizeTimeOfDay(scene.time_of_day);
  const queryKey = `${scene.location}|${tod}`;
  const byKey = bgs.find((a) => a.bgKey && (a.bgKey === queryKey || scene.location.includes(a.bgKey)));
  if (byKey) return { key: `asset:${byKey.id}`, url: byKey.dataUrl };
  const tagged = bgs.filter((a) => a.tags?.location && scene.location.includes(a.tags.location));
  if (tagged.length > 0) {
    const best =
      tagged.find((a) => a.tags?.time_of_day && normalizeTimeOfDay(a.tags.time_of_day) === tod) ??
      tagged[0];
    return { key: `asset:${best.id}`, url: best.dataUrl };
  }
  return null;
}

async function resolveSceneBg(scene: SceneState, assets: AssetRef[]): Promise<ResolvedBg> {
  // 0. scene.bgImage 显式指定（asset id / gen: id / 路径）
  if (scene.bgImage) {
    const asset = assets.find((a) => a.id === scene.bgImage);
    if (asset) return { key: `asset:${asset.id}`, url: asset.dataUrl };
    return { key: `explicit:${scene.bgImage}`, url: resolveBgFile(scene.bgImage) };
  }
  // 1. 用户上传图
  const userHit = matchUserAsset(scene, assets);
  if (userHit) return userHit;
  // 2. 内置图库检索表
  const index = await loadBgIndex();
  const m = matchBackground(index, scene);
  if (m.entry) return { key: m.entry.id, url: resolveBgFile(m.entry.file) };
  // 3. 回退 mood 默认图 + 记缺图清单
  const fallback = m.fallbackFile ?? index.moodFallback['daily'] ?? 'gen:street-day';
  return { key: `fallback:${fallback}`, url: resolveBgFile(fallback), missedKey: m.queryKey };
}

/** 表现层专用 keyframes（不动 index.css，组件内注入一次） */
const FX_CSS = `
.vt-kenburns{animation:vt-kb 72s ease-in-out infinite alternate;will-change:transform;transform-origin:50% 45%}
@keyframes vt-kb{from{transform:scale(1) translate(0,0)}to{transform:scale(1.09) translate(-0.8%,-1.2%)}}
.vt-shake{animation:vt-shake 0.45s linear infinite}
@keyframes vt-shake{0%{transform:translate(0,0)}25%{transform:translate(1.2px,-0.8px)}50%{transform:translate(-1px,0.7px)}75%{transform:translate(0.8px,1px)}100%{transform:translate(0,0)}}
`;

/** mystery 颗粒感：SVG 噪点平铺 */
const NOISE_TILE = `url("data:image/svg+xml;charset=utf-8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180"><filter id="n"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" stitchTiles="stitch"/><feColorMatrix type="matrix" values="0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 0.7 0"/></filter><rect width="180" height="180" filter="url(#n)"/></svg>',
)}")`;

export default function BackgroundLayer() {
  const campaign = useCampaignStore((s) => s.campaign);
  const scene = campaign?.scene;
  const assets = campaign?.assets;
  const resources = campaign?.pc.resources;
  const bgLocked = useUiStore((s) => s.bgLocked);
  const reducedMotion = useUiStore((s) => s.reducedMotion);
  const manualBg = useScenePrefs((s) => s.manualBg);
  const weatherFx = useScenePrefs((s) => s.weatherFx);

  const [current, setCurrent] = useState<ResolvedBg | null>(null);
  const tokenRef = useRef(0);
  const recordedMissRef = useRef<Set<string>>(new Set());

  const location = scene?.location ?? '';
  const timeOfDay = scene?.time_of_day ?? '';
  const moodRaw = scene?.mood ?? '';
  const bgImage = scene?.bgImage ?? '';

  useEffect(() => {
    // 背景锁定：剧情移动不换（手动浏览仍可切换）
    if (bgLocked && !manualBg) return;
    const token = ++tokenRef.current;

    if (manualBg) {
      setCurrent({ key: `manual:${manualBg}`, url: resolveBgFile(manualBg) });
      return;
    }
    if (!location) return;
    const sc: SceneState = {
      location,
      time: scene?.time ?? '',
      time_of_day: timeOfDay,
      mood: moodRaw,
      bgImage: bgImage || undefined,
    };
    void resolveSceneBg(sc, assets ?? []).then((r) => {
      if (token !== tokenRef.current) return; // 过期结果丢弃
      setCurrent((prev) => (prev?.key === r.key ? prev : r));
      // 缺图清单（去重，写 world.missing_bgs）
      if (r.missedKey && !recordedMissRef.current.has(r.missedKey)) {
        recordedMissRef.current.add(r.missedKey);
        const store = useCampaignStore.getState();
        const cur = store.campaign?.variables.missing_bgs;
        const arr = Array.isArray(cur) ? (cur as string[]) : [];
        if (store.campaign && !arr.includes(r.missedKey)) {
          store.applyState([
            {
              op: 'set',
              path: 'world.missing_bgs',
              value: [...arr, r.missedKey],
              reason: '背景图库未命中，记入缺图清单',
            },
          ]);
        }
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location, timeOfDay, moodRaw, bgImage, assets, manualBg, bgLocked]);

  const mood = normalizeMood(moodRaw);
  // 低 SAN / 濒死：任一条形资源 <30%
  const critical =
    Array.isArray(resources) &&
    resources.some((r) => r.style === 'bar' && r.max > 0 && r.cur / r.max < 0.3);
  const weather = weatherFx && !reducedMotion ? normalizeWeather(scene?.weather) : null;

  return (
    <div
      className={cn('absolute inset-0 -z-10 overflow-hidden', critical && !reducedMotion && 'vt-shake')}
      style={{ background: '#0d0f14' }}
      aria-hidden
    >
      <style>{FX_CSS}</style>

      {/* 背景图层：1.2s 交叉淡入 + Ken Burns 推镜 + mood 滤镜 */}
      <AnimatePresence>
        {current && (
          <motion.div
            key={current.key}
            className="absolute inset-0"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reducedMotion ? 0 : 1.2, ease: 'easeInOut' }}
            style={{ filter: 'var(--vt-bg-filter)' }}
          >
            <div
              className={cn('absolute inset-0 bg-cover bg-center', !reducedMotion && 'vt-kenburns')}
              style={{ backgroundImage: `url("${current.url}")` }}
            />
          </motion.div>
        )}
      </AnimatePresence>

      {/* mood 氛围叠加（design.md 背景滤镜表） */}
      {mood === 'battle' && (
        <div
          className="absolute inset-0"
          style={{ background: 'radial-gradient(ellipse at 50% 45%, transparent 42%, rgba(20,4,4,0.55) 100%)' }}
        />
      )}
      {mood === 'mystery' && (
        <div
          className="absolute inset-0"
          style={{ backgroundImage: NOISE_TILE, opacity: 0.14, mixBlendMode: 'overlay' }}
        />
      )}
      {mood === 'holy' && (
        <div
          className="absolute inset-0"
          style={{ background: 'radial-gradient(ellipse at 50% 32%, rgba(236,217,160,0.14), transparent 55%)' }}
        />
      )}
      {mood === 'despair' && (
        <div
          className="absolute inset-0"
          style={{ background: 'radial-gradient(ellipse at 50% 45%, transparent 30%, rgba(0,0,0,0.72) 100%)' }}
        />
      )}
      {/* 低 SAN / 濒死：暗角加深 */}
      {critical && (
        <div
          className="absolute inset-0"
          style={{ background: 'radial-gradient(ellipse at 50% 50%, transparent 45%, rgba(10,0,0,0.5) 100%)' }}
        />
      )}

      {/* 天气粒子层 */}
      {weather && <WeatherCanvas weather={weather} />}

      {/* 深色渐变遮罩：上下加深、中间通透，保证文字可读 */}
      <div
        className="absolute inset-0"
        style={{
          background:
            'linear-gradient(180deg, rgba(13,15,20,0.88) 0%, rgba(13,15,20,0.3) 22%, rgba(13,15,20,0.22) 58%, rgba(13,15,20,0.92) 100%)',
        }}
      />
    </div>
  );
}
