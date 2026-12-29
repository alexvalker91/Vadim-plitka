// Растения и клумбы для вида сверху: один раз рисуются в картинку и дальше только накладываются.
import { canvas, random, shade, soilSurface } from './textures';

export type Plant = { image: HTMLCanvasElement; shadow: HTMLCanvasElement };
const cache = new Map<string, Plant>();

function withShadow(image: HTMLCanvasElement): Plant {
  // мягкая тень: силуэт в маленьком размере, при растяжении края размываются сами
  const [shadow, ctx] = canvas(72, 72);
  ctx.drawImage(image, 0, 0, 72, 72);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = 'rgba(8,16,4,.5)';
  ctx.fillRect(0, 0, 72, 72);
  return { image, shadow };
}

/** Крона из отдельных листьев: свет сверху-слева */
function foliage(ctx: CanvasRenderingContext2D, rand: () => number, size: number, clumps: number, leaves: number, leaf: number, greens: string[]) {
  const c = size / 2, R = size * 0.47;
  const centers = [[c, c, R * 0.6]];
  for (let i = 0; i < clumps; i++) {
    const a = (i / clumps) * Math.PI * 2 + rand() * 0.5;
    centers.push([c + Math.cos(a) * R * 0.58, c + Math.sin(a) * R * 0.58, R * (0.36 + rand() * 0.08)]);
  }
  for (const [x, y, r] of centers) {
    const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, 0, x, y, r);
    g.addColorStop(0, greens[1]); g.addColorStop(1, greens[0]);
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r * 0.9, 0, 7); ctx.fill();
  }
  for (let i = 0; i < leaves; i++) {
    const [x, y, r] = centers[i % centers.length];
    const a = rand() * Math.PI * 2, d = Math.sqrt(rand()) * r;
    const px = x + Math.cos(a) * d, py = y + Math.sin(a) * d;
    const sun = ((c - px) + (c - py)) / (R * 2) + (((x - px) + (y - py)) / (r * 2)) * 0.6; // >0 — освещённая сторона
    const color = greens[Math.max(0, Math.min(greens.length - 1, Math.round(1.4 + sun * 2.4 + (rand() - 0.5) * 1.4)))];
    ctx.fillStyle = shade(color, Math.round((rand() - 0.5) * 18));
    ctx.beginPath(); ctx.ellipse(px, py, leaf * (0.8 + rand() * 0.7), leaf * 0.52, rand() * Math.PI, 0, 7); ctx.fill();
  }
}

export function plantSprite(kind: 'tree' | 'bush' | 'thuja', variant: number): Plant {
  const v = variant % 3, key = `${kind}:${v}`;
  let s = cache.get(key);
  if (s) return s;
  const size = kind === 'tree' ? 512 : 256;
  const [image, ctx] = canvas(size, size), rand = random(101 + v * 37 + kind.length), c = size / 2;
  if (kind === 'tree') {
    foliage(ctx, rand, size, 7, 2600, 9, ['#2c5220', '#3d6d2a', '#528a34', '#6ba63f', '#8cc155']);
  } else if (kind === 'bush') {
    foliage(ctx, rand, size, 5, 900, 7, ['#355a22', '#497a2c', '#609838', '#7db446', '#a0cd60']);
    if (v !== 2) for (let i = 0; i < 70; i++) { // цветущий куст
      const a = rand() * Math.PI * 2, d = Math.sqrt(rand()) * size * 0.38;
      ctx.fillStyle = v === 0 ? (i % 3 ? '#fdfbf4' : '#f2e9d0') : (i % 3 ? '#e78bb0' : '#f6b9d0');
      ctx.beginPath(); ctx.arc(c + Math.cos(a) * d, c + Math.sin(a) * d, 2.5 + rand() * 3.5, 0, 7); ctx.fill();
    }
  } else {
    // туя: ярусы хвои от тёмного края к светлой макушке
    for (const [radius, color] of [[0.48, '#1d4020'], [0.39, '#285429'], [0.29, '#356a31'], [0.19, '#458239'], [0.1, '#5a9a45']] as [number, string][]) {
      for (let i = 0; i < 46; i++) {
        const a = (i / 46) * Math.PI * 2 + rand() * 0.12, r = size * radius * (0.86 + rand() * 0.22);
        ctx.fillStyle = shade(color, Math.round((rand() - 0.5) * 22 - Math.cos(a - Math.PI * 1.25) * -16));
        ctx.beginPath(); ctx.moveTo(c, c);
        ctx.lineTo(c + Math.cos(a - 0.13) * r * 0.72, c + Math.sin(a - 0.13) * r * 0.72);
        ctx.lineTo(c + Math.cos(a) * r, c + Math.sin(a) * r);
        ctx.lineTo(c + Math.cos(a + 0.13) * r * 0.72, c + Math.sin(a + 0.13) * r * 0.72);
        ctx.fill();
      }
    }
  }
  s = withShadow(image);
  cache.set(key, s);
  return s;
}

export const BLOOMS = ['#e2364a', '#ffc93c', '#8e5bd0', '#fdfbf4', '#f27ab0', '#ff8a3d'];

const beds = new Map<string, HTMLCanvasElement>();
/** Клумба wm × hm метров: земля, каменная кромка, цветы группами */
export function flowerBed(wm: number, hm: number, id: number) {
  const key = `${wm}:${hm}:${id}`;
  let el = beds.get(key);
  if (el) return el;
  const ppm = Math.min(110, 900 / Math.max(wm, hm));
  const [image, ctx] = canvas(wm * ppm, hm * ppm), rand = random(id * 131 + 7), W = image.width, H = image.height;
  const edge = 0.08 * ppm;
  ctx.fillStyle = '#b9b2a4'; ctx.beginPath(); ctx.roundRect(0, 0, W, H, edge * 2); ctx.fill();
  ctx.fillStyle = ctx.createPattern(soilSurface().image, 'repeat')!;
  ctx.beginPath(); ctx.roundRect(edge, edge, W - 2 * edge, H - 2 * edge, edge); ctx.fill();
  const count = Math.round(wm * hm * 16);
  for (let i = 0; i < count; i++) {
    const r = (0.09 + rand() * 0.09) * ppm;
    const x = edge + r + rand() * Math.max(1, W - 2 * (edge + r)), y = edge + r + rand() * Math.max(1, H - 2 * (edge + r));
    ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.beginPath(); ctx.arc(x + r * 0.25, y + r * 0.3, r, 0, 7); ctx.fill();
    for (let l = 0; l < 7; l++) {
      ctx.fillStyle = shade(l % 2 ? '#4f8a30' : '#6aa83c', Math.round((rand() - 0.5) * 30));
      ctx.beginPath(); ctx.ellipse(x + (rand() - 0.5) * r, y + (rand() - 0.5) * r, r * 0.6, r * 0.32, rand() * 3.14, 0, 7); ctx.fill();
    }
    const color = BLOOMS[(Math.floor((x / W) * 4) + id) % BLOOMS.length];
    for (let f = 0; f < 4; f++) {
      const fx = x + (rand() - 0.5) * r * 1.3, fy = y + (rand() - 0.5) * r * 1.3, fr = r * 0.26;
      ctx.fillStyle = color;
      for (let p = 0; p < 5; p++) { ctx.beginPath(); ctx.arc(fx + Math.cos((p * 6.283) / 5) * fr * 0.7, fy + Math.sin((p * 6.283) / 5) * fr * 0.7, fr * 0.62, 0, 7); ctx.fill(); }
      ctx.fillStyle = '#ffe27a'; ctx.beginPath(); ctx.arc(fx, fy, fr * 0.36, 0, 7); ctx.fill();
    }
  }
  el = image;
  if (beds.size > 30) beds.clear();
  beds.set(key, el);
  return el;
}
