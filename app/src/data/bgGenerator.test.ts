import { describe, expect, it } from 'vitest';
import { GEN_BG_IDS, GEN_TYPE_IDS, generateBg, genIdFor, resolveBgFile } from './bgGenerator';
import type { BgSceneType } from './bgIndex';

describe('bgGenerator 程序化渐变图库', () => {
  it('覆盖 10 场景类型 × 2 时段共 20 张', () => {
    expect(Object.keys(GEN_TYPE_IDS)).toHaveLength(10);
    expect(GEN_BG_IDS).toHaveLength(20);
    expect(new Set(GEN_BG_IDS).size).toBe(20);
  });

  it('每个 id 生成合法 SVG dataURL，且含基底暗色', () => {
    for (const id of GEN_BG_IDS) {
      const url = generateBg(id);
      expect(url.startsWith('data:image/svg+xml')).toBe(true);
      const svg = decodeURIComponent(url);
      expect(svg).toContain('<svg');
      expect(svg).toContain('#0d0f14');
    }
  });

  it('同一 id 多次生成一致（缓存 + 确定性随机），昼夜两版不同', () => {
    expect(generateBg('forest-night')).toBe(generateBg('forest-night'));
    expect(generateBg('forest-day')).not.toBe(generateBg('forest-night'));
  });

  it('resolveBgFile：gen: 前缀走生成器，其余原样返回', () => {
    expect(resolveBgFile('gen:study-day')).toBe(generateBg('study-day'));
    expect(resolveBgFile('data:image/png;base64,xxx')).toBe('data:image/png;base64,xxx');
    expect(resolveBgFile('bg/custom.webp')).toBe('bg/custom.webp');
  });

  it('genIdFor 与场景类型映射互逆', () => {
    const t: BgSceneType = '地牢';
    expect(genIdFor(t, 'night')).toBe('dungeon-night');
  });

  it('未知 id 回退为基础渐变而不抛异常', () => {
    expect(generateBg('unknown-thing-day')).toContain('data:image/svg+xml');
  });
});
