// Фактуры рисуются кодом: бесшовные плитки покрытия, трава, бетон борта. Общие для 2D и 3D.

/** pw × ph — период раскладки в метрах, repeat — сколько метров брать в одну бесшовную текстуру */
export type Pattern = {
  id: string; label: string; tile: [number, number];
  stones: (x0: number, y0: number, x1: number, y1: number, stone: (x: number, y: number, w: number, h: number) => void) => void;
};

const from = (a: number, step: number) => Math.floor(a / step) - 1;

/** «Кирпичик» 198×98 мм, шаг 200×100 мм со швом */
const BRICK: Pattern[] = [
  { id: 'running', label: 'Перевязка', tile: [3.2, 3.2], stones: (x0, y0, x1, y1, stone) => {
    for (let j = from(y0, 0.1); j * 0.1 < y1; j++) for (let i = from(x0, 0.2); i * 0.2 < x1; i++) stone(i * 0.2 + (j & 1 ? 0.1 : 0), j * 0.1, 0.2, 0.1);
  } },
  { id: 'stack', label: 'Рядовая', tile: [3.2, 3.2], stones: (x0, y0, x1, y1, stone) => {
    for (let j = from(y0, 0.1); j * 0.1 < y1; j++) for (let i = from(x0, 0.2); i * 0.2 < x1; i++) stone(i * 0.2, j * 0.1, 0.2, 0.1);
  } },
  { id: 'herringbone', label: 'Ёлочка', tile: [3.2, 3.2], stones: (x0, y0, x1, y1, stone) => {
    const u = 0.1;
    for (let s = Math.floor((x0 - y1) / (4 * u)) - 2; s <= Math.ceil((x1 - y0) / (4 * u)) + 2; s++)
      for (let k = Math.floor((x0 + y0) / (2 * u)) - 5; k <= Math.ceil((x1 + y1) / (2 * u)) + 5; k++) {
        stone((k + 2 * s) * u, (k - 2 * s) * u, 2 * u, u);
        stone((k + 2 * s) * u, (k + 1 - 2 * s) * u, u, 2 * u);
      }
  } },
  { id: 'basket', label: 'Паркет', tile: [3.2, 3.2], stones: (x0, y0, x1, y1, stone) => {
    for (let j = from(y0, 0.2); j * 0.2 < y1; j++) for (let i = from(x0, 0.2); i * 0.2 < x1; i++)
      for (const n of [0, 1]) {
        if ((i + j) & 1) stone(i * 0.2 + n * 0.1, j * 0.2, 0.1, 0.2);
        else stone(i * 0.2, j * 0.2 + n * 0.1, 0.2, 0.1);
      }
  } },
];

/** «Старый город»: ряды 123 мм из камней 183 / 123 / 93 мм. Схема условная — уточнить по заводской. */
const SEQ = [0.183, 0.123, 0.093, 0.123, 0.183, 0.093, 0.123];
const PERIOD = SEQ.reduce((s, w) => s + w, 0);
const OLD_TOWN: Pattern[] = [
  { id: 'rows', label: 'Рядовая', tile: [PERIOD * 4, 0.123 * 18], stones: (x0, y0, x1, y1, stone) => {
    for (let j = from(y0, 0.123); j * 0.123 < y1; j++) {
      const shift = ((((j % 18) + 18) % 18) * 7 % 18) / 100;
      for (let p = from(x0, PERIOD); p * PERIOD < x1 + PERIOD; p++) {
        let x = p * PERIOD - shift;
        for (const w of SEQ) { stone(x, j * 0.123, w, 0.123); x += w; }
      }
    }
  } },
];

export const patternsFor = (category: string) => (category === 'kirpichik' ? BRICK : OLD_TOWN);

const mod = (a: number, m: number) => ((a % m) + m) % m;
/** Цвет и оттенок камня зависят только от его места в текстуре — поэтому она стыкуется без швов */
const hash = (x: number, y: number) => {
  let h = Math.imul(Math.round(x * 1000) + 7919, 374761393) ^ Math.imul(Math.round(y * 1000) + 104729, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
};
let seed = 1;
const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

export function shade(hex: string, d: number) {
  const n = parseInt(hex.slice(1), 16);
  const c = (s: number) => Math.max(0, Math.min(255, ((n >> s) & 255) + d));
  return `rgb(${c(16)},${c(8)},${c(0)})`;
}

export function canvas(w: number, h: number) {
  const el = document.createElement('canvas');
  el.width = Math.max(1, Math.round(w)); el.height = Math.max(1, Math.round(h));
  return [el, el.getContext('2d')!] as const;
}

let grain: HTMLCanvasElement | null = null;
/** Бетонное зерно */
function addGrain(ctx: CanvasRenderingContext2D, w: number, h: number, alpha = 0.22) {
  if (!grain) {
    const [el, g] = canvas(256, 256);
    const img = g.createImageData(256, 256);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = rand() < 0.5 ? 40 + rand() * 80 : 150 + rand() * 90;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    grain = el;
  }
  ctx.save();
  ctx.globalAlpha = alpha; ctx.globalCompositeOperation = 'overlay';
  ctx.fillStyle = ctx.createPattern(grain, 'repeat')!;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

/** Камень с фаской: свет сверху-слева */
function drawStone(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string, gap: number) {
  const bevel = Math.max(1, gap * 1.3), r = gap * 1.2;
  x += gap / 2; y += gap / 2; w -= gap; h -= gap;
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,.2)';
  ctx.fillRect(x + r, y, w - 2 * r, bevel); ctx.fillRect(x, y + r, bevel, h - 2 * r);
  ctx.fillStyle = 'rgba(0,0,0,.22)';
  ctx.fillRect(x + r, y + h - bevel, w - 2 * r, bevel); ctx.fillRect(x + w - bevel, y + r, bevel, h - 2 * r);
}

/** Покрытие в прямоугольнике wm × hm метров; periodic — для бесшовной текстуры */
function paving(pattern: Pattern, colors: string[], wm: number, hm: number, ppm: number, periodic: boolean) {
  const [el, ctx] = canvas(wm * ppm, hm * ppm);
  const sx = el.width / wm, sy = el.height / hm, gap = Math.max(0.8, ppm * 0.006);
  ctx.fillStyle = '#8b8477'; // песок в швах
  ctx.fillRect(0, 0, el.width, el.height);
  pattern.stones(0, 0, wm, hm, (x, y, w, h) => {
    if (x >= wm || y >= hm || x + w <= 0 || y + h <= 0) return;
    const n = periodic ? hash(mod(x + 1e-6, wm), mod(y + 1e-6, hm)) : hash(x, y);
    drawStone(ctx, x * sx, y * sy, w * sx, h * sy, shade(colors[n % colors.length], ((n >>> 8) % 25) - 12), gap);
  });
  addGrain(ctx, el.width, el.height);
  return el;
}

export type Surface = { image: HTMLCanvasElement; w: number; h: number };
const cache = new Map<string, Surface>();
function cached(key: string, make: () => Surface) {
  let s = cache.get(key);
  if (!s) {
    s = make();
    if (cache.size > 80) cache.delete(cache.keys().next().value!);
    cache.set(key, s);
  }
  return s;
}

export const pavingSurface = (category: string, pattern: Pattern, colors: string[]) =>
  cached(`p:${category}:${pattern.id}:${colors}`, () => ({ image: paving(pattern, colors, pattern.tile[0], pattern.tile[1], 220, true), w: pattern.tile[0], h: pattern.tile[1] }));

/** Картинка для карточек выбора и крупного образца */
export const swatch = (pattern: Pattern, colors: string[], wm: number, hm: number, px: number) =>
  cached(`s:${pattern.id}:${colors}:${wm}:${hm}:${px}`, () => ({ image: paving(pattern, colors, wm, hm, px / wm, false), w: wm, h: hm }));

export const grassSurface = () => cached('grass', () => {
  const size = 512;
  const [image, ctx] = canvas(size, size);
  ctx.fillStyle = '#6f9148'; ctx.fillRect(0, 0, size, size);
  const wrap = (x: number, y: number, pad: number, fn: (x: number, y: number) => void) => {
    for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size])
      if (x + dx > -pad && x + dx < size + pad && y + dy > -pad && y + dy < size + pad) fn(x + dx, y + dy);
  };
  for (let i = 0; i < 90; i++) {
    const x = rand() * size, y = rand() * size, r = 25 + rand() * 60, light = rand() < 0.5;
    wrap(x, y, r, (cx, cy) => {
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      g.addColorStop(0, light ? 'rgba(160,190,90,.18)' : 'rgba(50,80,30,.18)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    });
  }
  const blades = ['#83a857', '#5d7f3a', '#94b566', '#4f7033', '#789c4c'];
  ctx.lineWidth = 1.4; ctx.lineCap = 'round';
  for (let i = 0; i < 9000; i++) {
    const x = rand() * size, y = rand() * size, a = rand() * Math.PI * 2, len = 3 + rand() * 6;
    ctx.strokeStyle = blades[i % blades.length];
    wrap(x, y, 10, (cx, cy) => { ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len); ctx.stroke(); });
  }
  return { image, w: 3, h: 3 };
});

export const concreteSurface = (color: string) => cached(`c:${color}`, () => {
  const [image, ctx] = canvas(256, 256);
  ctx.fillStyle = color; ctx.fillRect(0, 0, 256, 256);
  addGrain(ctx, 256, 256, 0.3);
  return { image, w: 1, h: 1 };
});

/** Заливка текущего пути бесшовной фактурой; origin — экранные координаты начала участка, scale — пикс./м */
export function fillSurface(ctx: CanvasRenderingContext2D, s: Surface, originX: number, originY: number, scale: number) {
  const pattern = ctx.createPattern(s.image, 'repeat')!;
  pattern.setTransform(new DOMMatrix([(scale * s.w) / s.image.width, 0, 0, (scale * s.h) / s.image.height, originX, originY]));
  ctx.fillStyle = pattern;
  ctx.fill();
}
