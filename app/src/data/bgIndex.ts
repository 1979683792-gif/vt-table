/**
 * 内置背景图检索表（public/bg/index.json）的 TS 侧类型与匹配函数。
 * 图库结构：场景类型 × 时段（day/night）；实际渐变图文件由后续生成。
 * 匹配管线（spec.md 7.8.2）：location 关键词归一化 → 查表 → 未命中回退 mood 默认图。
 */

export type BgSceneType =
  | '书房' | '街道' | '森林' | '酒馆' | '地牢'
  | '教堂' | '海岸' | '宅邸' | '遗迹' | '虚空';

export type BgTimeOfDay = 'day' | 'night';

export interface BgIndexEntry {
  id: string; // 检索键，如 "dungeon-night"
  sceneType: BgSceneType;
  timeOfDay: BgTimeOfDay;
  file: string; // 相对 public/ 的路径，如 "bg/dungeon-night.svg"
  keywords: string[]; // 该条目命中的归一化关键词
}

export interface BgIndex {
  version: number;
  entries: BgIndexEntry[];
  moodFallback: Record<string, string>; // mood → file，未命中时的回退图
}

/** 关键词归一化表：自由文本场景词 → 场景类型 */
const NORMALIZE_MAP: [RegExp, BgSceneType][] = [
  [/墓室|地窖|地下|牢狱|洞窟|下水道|墓穴|监狱/, '地牢'],
  [/教堂|圣堂|神殿|祭坛|礼拜/, '教堂'],
  [/书房|图书|档案|藏书|研究室|办公室/, '书房'],
  [/街道|小巷|城|镇|市|巷|码头|广场|街区/, '街道'],
  [/森林|树林|林|荒野|丛林|沼泽/, '森林'],
  [/酒馆|旅店|客栈|酒吧|茶楼|酒楼/, '酒馆'],
  [/海岸|海|港|沙滩|船|崖/, '海岸'],
  [/宅邸|庄园|别墅|府|公馆|城堡/, '宅邸'],
  [/遗迹|废墟|古|神庙|陵|坟/, '遗迹'],
  [/虚空|异空间|梦境|深渊|星空|异界/, '虚空'],
];

export function normalizeSceneType(location: string): BgSceneType | null {
  for (const [re, type] of NORMALIZE_MAP) {
    if (re.test(location)) return type;
  }
  return null;
}

export function normalizeTimeOfDay(timeOfDay?: string): BgTimeOfDay {
  const t = (timeOfDay ?? '').toLowerCase();
  return ['night', 'dusk', 'midnight', '夜'].some((k) => t.includes(k)) ? 'night' : 'day';
}

export interface BgMatchResult {
  entry: BgIndexEntry | null;
  fallbackFile: string | null; // 未命中时的 mood 回退图
  missed: boolean; // 是否记入"缺图清单"
  queryKey: string; // 检索键（供绑定自定义图）
}

/** 查表匹配（纯函数；index 由调用方加载） */
export function matchBackground(
  index: BgIndex,
  scene: { location: string; time_of_day?: string; mood?: string },
): BgMatchResult {
  const sceneType = normalizeSceneType(scene.location);
  const tod = normalizeTimeOfDay(scene.time_of_day);
  const queryKey = `${scene.location}|${tod}`;
  const fallbackFile = index.moodFallback[scene.mood ?? ''] ?? index.moodFallback['daily'] ?? null;

  if (sceneType) {
    const hit =
      index.entries.find((e) => e.sceneType === sceneType && e.timeOfDay === tod) ??
      index.entries.find((e) => e.sceneType === sceneType);
    if (hit) return { entry: hit, fallbackFile, missed: false, queryKey };
  }
  // 次轮：按条目标注的关键词直接匹配 location
  const kwHit = index.entries.find((e) => e.keywords.some((k) => k && scene.location.includes(k)));
  if (kwHit) return { entry: kwHit, fallbackFile, missed: false, queryKey };

  return { entry: null, fallbackFile, missed: true, queryKey };
}

let cachedIndex: BgIndex | null = null;

/** 加载检索表；缺失或损坏时返回空表（不抛异常） */
export async function loadBgIndex(): Promise<BgIndex> {
  if (cachedIndex) return cachedIndex;
  try {
    const res = await fetch('bg/index.json');
    if (!res.ok) throw new Error(String(res.status));
    const data = (await res.json()) as BgIndex;
    cachedIndex = {
      version: data.version ?? 1,
      entries: Array.isArray(data.entries) ? data.entries : [],
      moodFallback: data.moodFallback ?? {},
    };
  } catch {
    cachedIndex = { version: 1, entries: [], moodFallback: {} };
  }
  return cachedIndex;
}
