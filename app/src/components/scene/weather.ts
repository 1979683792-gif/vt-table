/**
 * 天气归一化：scene.weather 自由值 → 粒子层支持的类型。
 */
export type WeatherKind = 'rain' | 'snow' | 'fog' | 'storm';

export function normalizeWeather(weather?: string): WeatherKind | null {
  const w = (weather ?? '').toLowerCase();
  if (['storm', 'thunder', '雷', '暴雨'].some((k) => w.includes(k))) return 'storm';
  if (['rain', 'drizzle', 'shower', '雨'].some((k) => w.includes(k))) return 'rain';
  if (['snow', '雪'].some((k) => w.includes(k))) return 'snow';
  if (['fog', 'mist', 'haze', '雾', '霾'].some((k) => w.includes(k))) return 'fog';
  return null;
}
