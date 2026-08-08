/**
 * 程序化渐变背景图生成器（design.md 第 8 节 / spec.md R7.8.1）。
 * 运行时按「场景类型 × 时段」生成 10×2 共 20 张高质量多色渐变 + 氛围形状
 * （山峦/建筑剪影、窗棂、树影等 SVG 分层 path + 径向渐变），暗色调配合 #0d0f14 基底。
 * 输出为 SVG dataURL，无需真实图片文件；public/bg/index.json 以 "gen:<typeId>-<day|night>" 引用。
 */
import type { BgSceneType, BgTimeOfDay } from './bgIndex';

export const GEN_TYPE_IDS: Record<BgSceneType, string> = {
  书房: 'study',
  街道: 'street',
  森林: 'forest',
  酒馆: 'tavern',
  地牢: 'dungeon',
  教堂: 'church',
  海岸: 'coast',
  宅邸: 'mansion',
  遗迹: 'ruins',
  虚空: 'void',
};

export const GEN_ID_TYPES: Record<string, BgSceneType> = Object.fromEntries(
  Object.entries(GEN_TYPE_IDS).map(([k, v]) => [v, k as BgSceneType]),
) as Record<string, BgSceneType>;

export const GEN_BG_IDS: string[] = Object.values(GEN_TYPE_IDS).flatMap((t) => [
  `${t}-day`,
  `${t}-night`,
]);

/* ── 确定性伪随机（同一张图多次生成保持一致） ── */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/* ── SVG 辅助 ── */
type Stop = [number, string, number?]; // offset, color, opacity?

function stops(st: Stop[]): string {
  return st
    .map(
      ([o, c, op]) =>
        `<stop offset="${o}" stop-color="${c}"${op !== undefined ? ` stop-opacity="${op}"` : ''}/>`,
    )
    .join('');
}

/** 垂直线性渐变 */
const lg = (id: string, st: Stop[]) =>
  `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">${stops(st)}</linearGradient>`;

/** 径向辉光（中心色 → 透明） */
const glow = (id: string, color: string, peak: number) =>
  `<radialGradient id="${id}" cx="0.5" cy="0.5" r="0.5">${stops([
    [0, color, peak],
    [1, color, 0],
  ])}</radialGradient>`;

const circle = (cx: number, cy: number, r: number, fill: string, op = 1) =>
  `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r.toFixed(1)}" fill="${fill}"${op < 1 ? ` opacity="${op}"` : ''}/>`;

const rect = (x: number, y: number, w: number, h: number, fill: string, op = 1) =>
  `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" fill="${fill}"${op < 1 ? ` opacity="${op}"` : ''}/>`;

const ellipse = (cx: number, cy: number, rx: number, ry: number, fill: string, op = 1) =>
  `<ellipse cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" rx="${rx.toFixed(1)}" ry="${ry.toFixed(1)}" fill="${fill}"${op < 1 ? ` opacity="${op}"` : ''}/>`;

/** 星星点缀 */
function stars(rand: () => number, n: number, maxOp = 0.85): string {
  let out = '';
  for (let i = 0; i < n; i++) {
    out += circle(rand() * 1600, rand() * 560, 0.8 + rand() * 1.6, '#dfe6f0', 0.15 + rand() * maxOp * 0.7);
  }
  return out;
}

/** 针叶林剪影层：一连串三角树冠 */
function treeLine(rand: () => number, baseY: number, color: string): string {
  let d = `M0,900 L0,${baseY}`;
  let x = 0;
  while (x < 1600) {
    const w = 60 + rand() * 110;
    const peak = baseY - 60 - rand() * 180;
    d += ` L${(x + w / 2).toFixed(0)},${peak.toFixed(0)} L${(x + w).toFixed(0)},${baseY}`;
    x += w * (0.7 + rand() * 0.5);
  }
  d += ' L1600,900 Z';
  return `<path d="${d}" fill="${color}"/>`;
}

/* ── 场景绘制器：返回 { defs, body } ── */
interface SceneParts {
  defs: string;
  body: string;
}

function study(night: boolean, rand: () => number): SceneParts {
  const defs =
    lg('sky', night
      ? [[0, '#1a1e2c'], [0.6, '#0f1119'], [1, '#0a0c10']]
      : [[0, '#332e24'], [0.6, '#1c1812'], [1, '#100e0a']]) +
    glow('pane', night ? '#8fb0d4' : '#ecd9a8', night ? 0.55 : 0.6) +
    glow('candle', '#e0a45c', 0.5);
  // 窗棂
  let lattice = '';
  for (let i = 1; i < 4; i++) lattice += rect(700 + i * 100, 130, 10, 440, '#05070a');
  for (let i = 1; i < 5; i++) lattice += rect(700, 130 + i * 88, 400, 9, '#05070a');
  // 书架书脊
  let books = '';
  for (const sx of [30, 1360]) {
    for (let row = 0; row < 5; row++) {
      const y = 330 + row * 110;
      let x = sx + 14;
      while (x < sx + 210) {
        const w = 12 + rand() * 16;
        const h = 62 + rand() * 26;
        books += rect(x, y + (88 - h), w, h, night ? '#141210' : '#1b1712', 0.9);
        x += w + 3;
      }
      books += rect(sx + 8, y + 88, 226, 8, '#080a0d');
    }
  }
  const body =
    rect(0, 0, 1600, 900, 'url(#sky)') +
    (night ? stars(rand, 24, 0.5) : '') +
    ellipse(900, 340, 420, 320, 'url(#pane)') +
    rect(680, 110, 440, 480, '#05070a') +
    rect(700, 130, 400, 440, 'url(#pane)') +
    (night ? circle(1010, 240, 42, '#cdd8e8', 0.85) + circle(1010, 240, 60, '#cdd8e8', 0.15) : '') +
    lattice +
    books +
    rect(0, 300, 260, 600, 'rgba(6,8,11,0.75)') +
    rect(1340, 300, 260, 600, 'rgba(6,8,11,0.75)') +
    rect(0, 780, 1600, 120, '#07080b') +
    ellipse(800, 700, 150, 60, 'url(#candle)') +
    rect(560, 720, 480, 22, '#0a0b0e') +
    rect(600, 742, 400, 60, '#080a0c');
  return { defs, body };
}

function street(night: boolean, rand: () => number): SceneParts {
  const defs =
    lg('sky', night
      ? [[0, '#12182a'], [0.55, '#0d1017'], [1, '#090b0f']]
      : [[0, '#3d4149'], [0.55, '#22242b'], [1, '#121317']]) +
    glow('moon', night ? '#b9cbe2' : '#e8d9ae', night ? 0.5 : 0.45) +
    glow('lamp', '#e6c584', night ? 0.55 : 0.3);
  let buildings = '';
  let x = -20;
  while (x < 1640) {
    const w = 120 + rand() * 150;
    const h = 300 + rand() * 280;
    buildings += rect(x, 830 - h, w, h, '#0a0c10');
    // 窗
    for (let wy = 830 - h + 30; wy < 780; wy += 56) {
      for (let wx = x + 16; wx < x + w - 20; wx += 40) {
        if (rand() < (night ? 0.34 : 0.12)) buildings += rect(wx, wy, 14, 20, '#d9b26a', night ? 0.55 : 0.25);
      }
    }
    x += w + 12 + rand() * 40;
  }
  const body =
    rect(0, 0, 1600, 900, 'url(#sky)') +
    (night ? stars(rand, 40, 0.6) : '') +
    ellipse(1180, 180, 260, 260, 'url(#moon)') +
    circle(1180, 180, night ? 46 : 40, night ? '#d5dfee' : '#efdfae', 0.9) +
    buildings +
    rect(0, 830, 1600, 70, '#060709') +
    rect(300, 560, 10, 280, '#07090c') +
    ellipse(305, 545, 120, 100, 'url(#lamp)') +
    circle(305, 545, 16, '#eed9a0', 0.9) +
    rect(1300, 600, 10, 240, '#07090c') +
    ellipse(1305, 588, 100, 84, 'url(#lamp)') +
    circle(1305, 588, 13, '#eed9a0', 0.85);
  return { defs, body };
}

function forest(night: boolean, rand: () => number): SceneParts {
  const defs =
    lg('sky', night
      ? [[0, '#101827'], [0.6, '#0c1017'], [1, '#080a0d']]
      : [[0, '#2f3a2c'], [0.6, '#1a2117'], [1, '#0e120c']]) +
    glow('moon', night ? '#aebfd6' : '#e5d8a8', 0.42);
  const body =
    rect(0, 0, 1600, 900, 'url(#sky)') +
    (night ? stars(rand, 46, 0.6) : '') +
    ellipse(400, 170, 220, 220, 'url(#moon)') +
    circle(400, 170, 38, night ? '#d0dbe9' : '#ecdfb0', 0.85) +
    treeLine(rand, 560, night ? '#18241c' : '#22301f') +
    ellipse(800, 660, 900, 80, '#9fb3c8', night ? 0.05 : 0.07) +
    treeLine(rand, 690, night ? '#111a13' : '#18231a') +
    ellipse(700, 780, 900, 70, '#9fb3c8', 0.05) +
    treeLine(rand, 810, night ? '#0a0f0b' : '#10180f');
  return { defs, body };
}

function tavern(night: boolean, rand: () => number): SceneParts {
  const defs =
    lg('sky', night
      ? [[0, '#2a1c12'], [0.6, '#181008'], [1, '#0d0906']]
      : [[0, '#3d2c1c'], [0.6, '#241a10'], [1, '#120d08']]) +
    glow('hearth', '#e08a46', night ? 0.6 : 0.45) +
    glow('win', night ? '#8aa6c4' : '#eeda9e', 0.4);
  let beams = '';
  for (let i = 0; i < 4; i++) beams += rect(0, 60 + i * 70, 1600, 26, '#0c0805');
  let mugs = '';
  for (let i = 0; i < 6; i++) {
    const mx = 250 + i * 190 + rand() * 40;
    mugs += rect(mx, 690, 26, 34, '#0a0705') + rect(mx + 24, 698, 8, 16, '#0a0705');
  }
  const body =
    rect(0, 0, 1600, 900, 'url(#sky)') +
    beams +
    rect(1180, 220, 260, 300, '#060505') +
    rect(1196, 236, 228, 268, 'url(#win)') +
    rect(1304, 236, 10, 268, '#060505') +
    rect(1196, 360, 228, 9, '#060505') +
    ellipse(360, 740, 330, 220, 'url(#hearth)') +
    `<path d="M180,860 L180,700 Q360,600 540,700 L540,860 Z" fill="#0a0604"/>` +
    ellipse(360, 800, 90, 50, '#e8954f', 0.5) +
    ellipse(360, 815, 55, 28, '#f0b26a', 0.55) +
    rect(0, 720, 1600, 180, '#0b0705') +
    rect(0, 714, 1600, 12, '#120c07') +
    mugs;
  return { defs, body };
}

function dungeon(night: boolean, rand: () => number): SceneParts {
  const defs =
    lg('sky', night
      ? [[0, '#14161d'], [0.6, '#0d0f13'], [1, '#07080b']]
      : [[0, '#232630'], [0.6, '#14161b'], [1, '#0a0b0e']]) +
    glow('torch', '#e08a3f', 0.6) +
    lg('deep', [[0, '#05060a'], [1, '#0d1420']]);
  let bars = '';
  for (let i = 0; i < 12; i++) bars += rect(120 + i * 130, 0, 8, 900, '#000', 0.16);
  // 地面碎石
  let debris = '';
  for (let i = 0; i < 10; i++) {
    debris += ellipse(100 + rand() * 1400, 850 + rand() * 40, 12 + rand() * 30, 5 + rand() * 8, '#0a0c10', 0.9);
  }
  const body =
    rect(0, 0, 1600, 900, 'url(#sky)') +
    `<path d="M520,900 L520,380 Q800,170 1080,380 L1080,900 Z" fill="url(#deep)"/>` +
    `<path d="M500,900 L500,370 Q800,140 1100,370 L1100,900 L1080,900 L1080,380 Q800,170 520,380 L520,900 Z" fill="#05070a"/>` +
    ellipse(800, 880, 420, 70, '#5a6f8a', 0.07) +
    ellipse(270, 420, 190, 190, 'url(#torch)') +
    rect(258, 430, 10, 90, '#080604') +
    ellipse(263, 410, 16, 26, '#f0a655', 0.85) +
    ellipse(1330, 460, 160, 160, 'url(#torch)') +
    rect(1320, 470, 10, 80, '#080604') +
    ellipse(1325, 452, 13, 22, '#f0a655', 0.8) +
    bars +
    debris +
    ellipse(800, 860, 800, 60, '#8a9ab0', night ? 0.04 : 0.06);
  return { defs, body };
}

function church(night: boolean, rand: () => number): SceneParts {
  const defs =
    lg('sky', night
      ? [[0, '#161a28'], [0.6, '#0e1018'], [1, '#090a0f']]
      : [[0, '#33303c'], [0.6, '#1c1a22'], [1, '#0f0e13']]) +
    glow('holy', '#ecd9a0', night ? 0.6 : 0.75);
  let spokes = '';
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    spokes += `<line x1="800" y1="205" x2="${(800 + Math.cos(a) * 62).toFixed(1)}" y2="${(205 + Math.sin(a) * 62).toFixed(1)}" stroke="#0a0b0f" stroke-width="7"/>`;
  }
  const body =
    rect(0, 0, 1600, 900, 'url(#sky)') +
    (night ? stars(rand, 20, 0.4) : '') +
    `<path d="M690,640 L690,300 Q800,150 910,300 L910,640 Z" fill="url(#holy)"/>` +
    `<path d="M690,640 L690,300 Q800,150 910,300 L910,640 L886,640 L886,312 Q800,190 714,312 L714,640 Z" fill="#07080c"/>` +
    circle(800, 205, 66, 'url(#holy)') +
    circle(800, 205, 66, 'none') +
    `<circle cx="800" cy="205" r="66" fill="none" stroke="#07080c" stroke-width="10"/>` +
    spokes +
    rect(792, 280, 14, 360, '#07080c') +
    rect(716, 400, 170, 10, '#07080c') +
    `<polygon points="740,640 600,900 760,900 790,640" fill="#ecd9a0" opacity="0.05"/>` +
    `<polygon points="860,640 900,900 1060,900 880,640" fill="#ecd9a0" opacity="0.05"/>` +
    `<polygon points="800,640 760,900 860,900 820,640" fill="#ecd9a0" opacity="0.04"/>` +
    rect(140, 0, 110, 900, '#08090d') +
    rect(1350, 0, 110, 900, '#08090d') +
    ellipse(800, 860, 480, 60, '#ecd9a0', 0.06) +
    rect(0, 860, 1600, 40, '#07080a');
  return { defs, body };
}

function coast(night: boolean, rand: () => number): SceneParts {
  const defs =
    lg('sky', night
      ? [[0, '#101828'], [0.58, '#0d1219'], [1, '#0a0d12']]
      : [[0, '#37485a'], [0.58, '#1d2830'], [1, '#10151b']]) +
    lg('sea', night
      ? [[0, '#14202c'], [1, '#080c12']]
      : [[0, '#22343f'], [1, '#0e151c']]) +
    glow('moon', night ? '#b8cce4' : '#eedea8', 0.55) +
    lg('refl', [[0, night ? '#c8d8ec' : '#f0e2b0', 0.22], [1, night ? '#c8d8ec' : '#f0e2b0', 0]]);
  let waves = '';
  for (let i = 0; i < 7; i++) {
    const y = 580 + i * 42 + rand() * 14;
    waves += `<path d="M0,${y.toFixed(0)} Q400,${(y - 14).toFixed(0)} 800,${y.toFixed(0)} T1600,${y.toFixed(0)}" fill="none" stroke="#41617c" stroke-width="3" opacity="${(0.2 - i * 0.02).toFixed(2)}"/>`;
  }
  const body =
    rect(0, 0, 1600, 560, 'url(#sky)') +
    (night ? stars(rand, 60, 0.7) : '') +
    ellipse(1060, 430, 240, 200, 'url(#moon)') +
    circle(1060, 420, night ? 44 : 42, night ? '#d3dfef' : '#f2e2ae', 0.92) +
    rect(0, 560, 1600, 340, 'url(#sea)') +
    rect(1000, 560, 130, 340, 'url(#refl)') +
    waves +
    `<path d="M1330,900 L1330,560 Q1400,470 1470,520 Q1540,420 1600,470 L1600,900 Z" fill="#07090c"/>` +
    `<path d="M0,900 L0,760 Q120,720 260,780 Q340,810 420,800 L420,900 Z" fill="#080a0d"/>` +
    ellipse(800, 556, 900, 10, '#8fa8c0', 0.12);
  return { defs, body };
}

function mansion(night: boolean, rand: () => number): SceneParts {
  const defs =
    lg('sky', night
      ? [[0, '#121625'], [0.6, '#0d0f16'], [1, '#090a0e']]
      : [[0, '#39363e'], [0.6, '#201e25'], [1, '#111014']]) +
    glow('moon', night ? '#b4c6de' : '#e6d6a6', 0.45);
  let windows = '';
  for (let r = 0; r < 2; r++) {
    for (let cIdx = 0; cIdx < 4; cIdx++) {
      if (rand() < (night ? 0.55 : 0.2)) {
        windows += rect(560 + cIdx * 130, 560 + r * 110, 34, 52, '#dcae62', night ? 0.6 : 0.22);
      }
    }
  }
  const body =
    rect(0, 0, 1600, 900, 'url(#sky)') +
    (night ? stars(rand, 44, 0.6) : '') +
    ellipse(1210, 160, 210, 210, 'url(#moon)') +
    circle(1210, 160, 38, night ? '#d2ddeb' : '#ecdfaE', 0.85) +
    treeLine(rand, 830, night ? '#0c120d' : '#141b12') +
    rect(480, 520, 640, 380, '#090b0f') +
    `<polygon points="440,520 800,380 1160,520" fill="#07090c"/>` +
    rect(370, 460, 110, 440, '#090b0f') +
    `<polygon points="360,460 425,350 490,460" fill="#07090c"/>` +
    rect(1120, 460, 110, 440, '#090b0f') +
    `<polygon points="1110,460 1175,350 1240,460" fill="#07090c"/>` +
    windows +
    rect(766, 700, 68, 200, '#05060a') +
    ellipse(800, 880, 700, 50, '#9aa8bc', night ? 0.05 : 0.06) +
    `<polygon points="790,900 810,900 900,720 700,720" fill="#15130e" opacity="0.6"/>`;
  return { defs, body };
}

function ruins(night: boolean, rand: () => number): SceneParts {
  const defs =
    lg('sky', night
      ? [[0, '#141828'], [0.6, '#0e1016'], [1, '#090a0e']]
      : [[0, '#3a352a'], [0.6, '#211d15'], [1, '#100e0a']]) +
    glow('ray', night ? '#a8bcd6' : '#ecdba0', 0.3);
  // 断裂石柱
  const col = (x: number, w: number, top: number, jag: number) => {
    let d = `M${x},900 L${x},${top + jag}`;
    const n = 4;
    for (let i = 1; i <= n; i++) {
      d += ` L${(x + (w * i) / n).toFixed(0)},${(top + rand() * jag).toFixed(0)}`;
    }
    d += ` L${x + w},900 Z`;
    return `<path d="${d}" fill="#0b0d11"/>`;
  };
  const body =
    rect(0, 0, 1600, 900, 'url(#sky)') +
    (night ? stars(rand, 40, 0.55) : '') +
    `<polygon points="1150,0 1350,0 1000,900 880,900" fill="url(#ray)"/>` +
    col(260, 90, 430, 60) +
    col(560, 110, 330, 70) +
    col(900, 100, 480, 60) +
    col(1200, 120, 380, 80) +
    // 残拱
    `<path d="M560,330 Q730,180 900,480 L900,560 Q730,290 650,400 Z" fill="#0b0d11"/>` +
    ellipse(420, 860, 180, 40, '#0b0d11') +
    ellipse(1080, 870, 220, 36, '#0b0d11') +
    ellipse(760, 890, 300, 30, '#0b0d11') +
    ellipse(800, 800, 900, 70, '#a8b4c4', night ? 0.05 : 0.07) +
    rect(0, 880, 1600, 20, '#08090c');
  return { defs, body };
}

function voidScene(night: boolean, rand: () => number): SceneParts {
  const defs =
    `<radialGradient id="sky" cx="0.5" cy="0.45" r="0.8">${stops(
      night
        ? [[0, '#1d1d33'], [0.55, '#111120'], [1, '#05060a']]
        : [[0, '#2a2a44'], [0.55, '#181828'], [1, '#0a0b12']],
    )}</radialGradient>` +
    glow('neb1', '#5a4a8c', 0.35) +
    glow('neb2', '#3a6a7c', 0.3) +
    glow('neb3', '#7c3a5e', 0.28);
  let shards = '';
  for (let i = 0; i < 6; i++) {
    const cx = 150 + rand() * 1300;
    const cy = 150 + rand() * 600;
    const s = 26 + rand() * 60;
    shards +=
      `<polygon points="${cx.toFixed(0)},${cy.toFixed(0)} ${(cx + s).toFixed(0)},${(cy + s * 0.3).toFixed(0)} ${(cx + s * 0.7).toFixed(0)},${(cy + s).toFixed(0)} ${(cx - s * 0.3).toFixed(0)},${(cy + s * 0.7).toFixed(0)}" fill="#0a0c15" stroke="#3d4260" stroke-width="2" opacity="0.85"/>`;
  }
  const body =
    rect(0, 0, 1600, 900, 'url(#sky)') +
    stars(rand, 90, 0.9) +
    ellipse(420, 300, 420, 260, 'url(#neb1)') +
    ellipse(1180, 620, 460, 300, 'url(#neb2)') +
    ellipse(900, 200, 340, 220, 'url(#neb3)') +
    shards +
    circle(800, 460, 120, 'none') +
    `<circle cx="800" cy="460" r="120" fill="none" stroke="#8a7ab8" stroke-width="2" opacity="0.35"/>` +
    `<circle cx="800" cy="460" r="160" fill="none" stroke="#8a7ab8" stroke-width="1" opacity="0.18"/>`;
  return { defs, body };
}

const BUILDERS: Record<string, (night: boolean, rand: () => number) => SceneParts> = {
  study,
  street,
  forest,
  tavern,
  dungeon,
  church,
  coast,
  mansion,
  ruins,
  void: voidScene,
};

const GRAIN_DEF =
  '<filter id="grain" x="0" y="0" width="100%" height="100%">' +
  '<feTurbulence type="fractalNoise" baseFrequency="0.8" numOctaves="2" stitchTiles="stitch" result="n"/>' +
  '<feColorMatrix in="n" type="matrix" values="0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 0.55 0"/>' +
  '</filter>';

const VIG_DEF =
  '<radialGradient id="vig" cx="0.5" cy="0.46" r="0.78">' +
  '<stop offset="0.55" stop-color="#000000" stop-opacity="0"/>' +
  '<stop offset="1" stop-color="#000000" stop-opacity="0.5"/>' +
  '</radialGradient>';

const cache = new Map<string, string>();

/**
 * 生成一张背景图 SVG dataURL。
 * @param id 形如 "study-night" / "tavern-day"（GEN_BG_IDS 之一）
 */
export function generateBg(id: string): string {
  const hit = cache.get(id);
  if (hit) return hit;
  const dash = id.lastIndexOf('-');
  const typeId = id.slice(0, dash);
  const tod = id.slice(dash + 1);
  const builder = BUILDERS[typeId];
  const night = tod !== 'day';
  const rand = mulberry32(hashStr(id));
  const { defs, body } = builder
    ? builder(night, rand)
    : { defs: lg('sky', [[0, '#141821'], [1, '#0d0f14']]), body: rect(0, 0, 1600, 900, 'url(#sky)') };
  const svgText =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900">` +
    `<defs>${defs}${GRAIN_DEF}${VIG_DEF}</defs>` +
    `<rect width="1600" height="900" fill="#0d0f14"/>` +
    body +
    `<rect width="1600" height="900" filter="url(#grain)" opacity="0.05"/>` +
    `<rect width="1600" height="900" fill="url(#vig)"/>` +
    `</svg>`;
  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgText)}`;
  cache.set(id, url);
  return url;
}

/**
 * 解析 index.json / 检索结果中的 file 字段为可用图片 URL。
 * "gen:<id>" → 运行时生成；data:/相对路径原样返回（用户上传图或静态文件）。
 */
export function resolveBgFile(file: string): string {
  if (file.startsWith('gen:')) return generateBg(file.slice(4));
  return file;
}

/** 场景类型 + 时段 → 生成器 id（供 UI 浏览图库用） */
export function genIdFor(sceneType: BgSceneType, timeOfDay: BgTimeOfDay): string {
  return `${GEN_TYPE_IDS[sceneType]}-${timeOfDay}`;
}
