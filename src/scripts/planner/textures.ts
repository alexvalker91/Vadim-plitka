// Фактуры рисуются кодом: бесшовное покрытие (цвет и рельеф), трава, кровля, камень, дерево. Общие для 2D и 3D.

/** tile — метры, через которые раскладка повторяется без швов */
export type Pattern = {
  id: string; label: string; tile: [number, number];
  stones: (x0: number, y0: number, x1: number, y1: number, stone: (x: number, y: number, w: number, h: number) => void) => void;
};
export type Surface = { image: HTMLCanvasElement; w: number; h: number };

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
/** Цвет и оттенок камня зависят только от его места в фактуре — поэтому она стыкуется без швов */
const hash = (x: number, y: number) => {
  let h = Math.imul(Math.round(x * 1000) + 7919, 374761393) ^ Math.imul(Math.round(y * 1000) + 104729, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
};
/** Повторяемый генератор случайных чисел (mulberry32) */
export function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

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

/** Рисует fn во всех копиях, заходящих на бесшовную плитку W×H */
function wrap(W: number, H: number, x: number, y: number, pad: number, fn: (x: number, y: number) => void) {
  for (const dx of [-W, 0, W]) for (const dy of [-H, 0, H])
    if (x + dx > -pad && x + dx < W + pad && y + dy > -pad && y + dy < H + pad) fn(x + dx, y + dy);
}

let grain: HTMLCanvasElement | null = null;
/** Бетонное зерно */
function addGrain(ctx: CanvasRenderingContext2D, w: number, h: number, alpha = 0.22) {
  if (!grain) {
    const [el, g] = canvas(256, 256), rand = random(11);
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

/** Камень: фаска (свет сверху-слева), мягкий перелив и крапины гранитной крошки */
function drawStone(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string, gap: number, seed: number) {
  const bevel = Math.max(1, gap * 1.5), r = gap * 1.6, rand = random(seed);
  x += gap / 2; y += gap / 2; w -= gap; h -= gap;
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fill();
  const light = ctx.createLinearGradient(x, y, x + w, y + h);
  light.addColorStop(0, 'rgba(255,255,255,.13)'); light.addColorStop(0.5, 'rgba(255,255,255,0)'); light.addColorStop(1, 'rgba(0,0,0,.12)');
  ctx.fillStyle = light; ctx.fill();
  const dots = Math.min(14, Math.round((w * h) / 130));
  for (let i = 0; i < dots; i++) {
    ctx.fillStyle = rand() < 0.5 ? 'rgba(255,255,255,.17)' : 'rgba(0,0,0,.17)';
    const d = 1 + rand() * Math.max(1, gap * 1.4);
    ctx.fillRect(x + rand() * (w - d), y + rand() * (h - d), d, d);
  }
  ctx.fillStyle = 'rgba(255,255,255,.26)';
  ctx.fillRect(x + r, y, w - 2 * r, bevel); ctx.fillRect(x, y + r, bevel, h - 2 * r);
  ctx.fillStyle = 'rgba(0,0,0,.26)';
  ctx.fillRect(x + r, y + h - bevel, w - 2 * r, bevel); ctx.fillRect(x + w - bevel, y + r, bevel, h - 2 * r);
}

/** Обходит камни прямоугольника wm × hm метров в пикселях */
function eachStone(pattern: Pattern, wm: number, hm: number, sx: number, sy: number, periodic: boolean, fn: (x: number, y: number, w: number, h: number, n: number) => void) {
  pattern.stones(0, 0, wm, hm, (x, y, w, h) => {
    if (x >= wm || y >= hm || x + w <= 0 || y + h <= 0) return;
    fn(x * sx, y * sy, w * sx, h * sy, periodic ? hash(mod(x + 1e-6, wm), mod(y + 1e-6, hm)) : hash(x, y));
  });
}

function paving(pattern: Pattern, colors: string[], wm: number, hm: number, ppm: number, periodic: boolean) {
  const [el, ctx] = canvas(wm * ppm, hm * ppm);
  const gap = Math.max(0.8, ppm * 0.006);
  ctx.fillStyle = '#857c6c'; // песок в швах
  ctx.fillRect(0, 0, el.width, el.height);
  eachStone(pattern, wm, hm, el.width / wm, el.height / hm, periodic, (x, y, w, h, n) =>
    drawStone(ctx, x, y, w, h, shade(colors[n % colors.length], ((n >>> 8) % 29) - 14), gap, n));
  addGrain(ctx, el.width, el.height, 0.3);
  return el;
}

/** Карта нормалей из высот: швы утоплены, у камней скруглённая фаска */
function relief(pattern: Pattern, ppm: number) {
  const [wm, hm] = pattern.tile;
  const [el, ctx] = canvas(wm * ppm, hm * ppm);
  const W = el.width, H = el.height, gap = ppm * 0.006;
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
  eachStone(pattern, wm, hm, W / wm, H / hm, true, (x, y, w, h) => {
    for (const [inset, tone] of [[gap * 0.5, 110], [gap * 1.3, 175], [gap * 2.1, 215]]) {
      ctx.fillStyle = `rgb(${tone},${tone},${tone})`;
      ctx.beginPath(); ctx.roundRect(x + inset, y + inset, w - 2 * inset, h - 2 * inset, gap * 2); ctx.fill();
    }
  });
  addGrain(ctx, W, H, 0.35);
  const src = ctx.getImageData(0, 0, W, H).data;
  const out = ctx.createImageData(W, H);
  const at = (x: number, y: number) => src[(mod(y, H) * W + mod(x, W)) * 4];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const nx = (at(x - 1, y) - at(x + 1, y)) / 90, ny = (at(x, y + 1) - at(x, y - 1)) / 90;
    const len = Math.hypot(nx, ny, 1), i = (y * W + x) * 4;
    out.data[i] = (nx / len) * 127 + 128; out.data[i + 1] = (ny / len) * 127 + 128; out.data[i + 2] = (1 / len) * 127 + 128; out.data[i + 3] = 255;
  }
  ctx.putImageData(out, 0, 0);
  return el;
}

const cache = new Map<string, Surface>();
function cached(key: string, make: () => Surface) {
  let s = cache.get(key);
  if (!s) {
    s = make();
    if (cache.size > 90) cache.delete(cache.keys().next().value!);
    cache.set(key, s);
  }
  return s;
}

export const pavingSurface = (category: string, pattern: Pattern, colors: string[]) =>
  cached(`p:${category}:${pattern.id}:${colors}`, () => ({ image: paving(pattern, colors, pattern.tile[0], pattern.tile[1], 240, true), w: pattern.tile[0], h: pattern.tile[1] }));
export const pavingRelief = (pattern: Pattern) =>
  cached(`n:${pattern.id}`, () => ({ image: relief(pattern, 240), w: pattern.tile[0], h: pattern.tile[1] }));

/** Картинка для карточек выбора и крупного образца */
export const swatch = (pattern: Pattern, colors: string[], wm: number, hm: number, px: number) =>
  cached(`s:${pattern.id}:${colors}:${wm}:${hm}:${px}`, () => ({ image: paving(pattern, colors, wm, hm, px / wm, false), w: wm, h: hm }));

function make(key: string, w: number, h: number, wm: number, hm: number, paint: (ctx: CanvasRenderingContext2D, rand: () => number) => void) {
  return cached(key, () => {
    const [image, ctx] = canvas(w, h);
    paint(ctx, random(key.length * 977 + w));
    return { image, w: wm, h: hm };
  });
}

export const grassSurface = () => make('grass', 768, 768, 3.4, 3.4, (ctx, rand) => {
  const size = 768;
  ctx.fillStyle = '#5c8a35'; ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 160; i++) {
    const x = rand() * size, y = rand() * size, r = 30 + rand() * 90, tone = rand();
    wrap(size, size, x, y, r, (cx, cy) => {
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      g.addColorStop(0, tone < 0.4 ? 'rgba(160,200,70,.20)' : tone < 0.75 ? 'rgba(40,80,25,.20)' : 'rgba(150,160,60,.14)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    });
  }
  const blades = ['#79ab45', '#4d7a2c', '#92c058', '#3f6a25', '#6b9c3b', '#a5cc66'];
  ctx.lineCap = 'round';
  for (let i = 0; i < 26000; i++) {
    const x = rand() * size, y = rand() * size, a = -Math.PI / 2 + (rand() - 0.5) * 2.4, len = 3 + rand() * 7;
    ctx.strokeStyle = blades[i % blades.length]; ctx.lineWidth = 0.8 + rand();
    wrap(size, size, x, y, 12, (cx, cy) => { ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len); ctx.stroke(); });
  }
  for (let i = 0; i < 70; i++) {
    const x = rand() * size, y = rand() * size;
    ctx.fillStyle = i % 3 ? '#f4f2e4' : '#ffd95e';
    wrap(size, size, x, y, 4, (cx, cy) => { ctx.beginPath(); ctx.arc(cx, cy, 1.7, 0, 7); ctx.fill(); });
  }
});

export const concreteSurface = (color: string) => make(`c:${color}`, 256, 256, 1, 1, (ctx) => {
  ctx.fillStyle = color; ctx.fillRect(0, 0, 256, 256);
  addGrain(ctx, 256, 256, 0.42);
});

/** Черепица: ряды с тенью под каждым и волной */
export const roofSurface = (color: string) => make(`roof:${color}`, 256, 256, 1.2, 1.2, (ctx, rand) => {
  ctx.fillStyle = color; ctx.fillRect(0, 0, 256, 256);
  const rows = 4, cols = 6, rh = 256 / rows, cw = 256 / cols;
  for (let r = 0; r < rows; r++) for (let c = -1; c <= cols; c++) {
    const x = c * cw + (r % 2 ? cw / 2 : 0), y = r * rh;
    const g = ctx.createLinearGradient(x, 0, x + cw, 0);
    g.addColorStop(0, 'rgba(0,0,0,.28)'); g.addColorStop(0.45, 'rgba(255,255,255,.14)'); g.addColorStop(1, 'rgba(0,0,0,.22)');
    ctx.fillStyle = g; ctx.fillRect(x, y, cw, rh);
    ctx.fillStyle = `rgba(255,255,255,${rand() * 0.06})`; ctx.fillRect(x, y, cw, rh);
    ctx.fillStyle = 'rgba(0,0,0,.42)'; ctx.fillRect(x, y + rh - 9, cw, 9);
    ctx.fillStyle = 'rgba(255,255,255,.2)'; ctx.fillRect(x + 2, y + rh - 13, cw - 4, 4);
  }
  addGrain(ctx, 256, 256, 0.2);
});

/** Натуральный камень для цоколя и столбов */
export const stoneSurface = () => make('stone', 256, 256, 1, 1, (ctx, rand) => {
  ctx.fillStyle = '#5d564e'; ctx.fillRect(0, 0, 256, 256);
  for (let r = 0; r < 5; r++) {
    let x = -rand() * 40;
    while (x < 256) {
      const w = 34 + rand() * 54, tone = 105 + rand() * 60;
      ctx.fillStyle = `rgb(${tone + 8},${tone},${tone - 10})`;
      wrap(256, 256, x + w / 2, r * 51 + 25, w, (cx, cy) => { ctx.beginPath(); ctx.roundRect(cx - w / 2 + 2, cy - 23, w - 4, 47, 9); ctx.fill(); });
      x += w;
    }
  }
  addGrain(ctx, 256, 256, 0.55);
});

export const woodSurface = (color: string) => make(`wood:${color}`, 256, 256, 1, 1, (ctx, rand) => {
  ctx.fillStyle = color; ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 420; i++) {
    ctx.strokeStyle = rand() < 0.5 ? 'rgba(60,30,10,.22)' : 'rgba(255,225,185,.14)';
    ctx.lineWidth = 0.6 + rand() * 1.6;
    const x = rand() * 256, y = rand() * 256, len = 30 + rand() * 120;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.bezierCurveTo(x + len / 3, y + (rand() - 0.5) * 6, x + (2 * len) / 3, y + (rand() - 0.5) * 6, x + len, y); ctx.stroke();
  }
});

export const plasterSurface = (color: string) => make(`pl:${color}`, 256, 256, 1.5, 1.5, (ctx) => {
  ctx.fillStyle = color; ctx.fillRect(0, 0, 256, 256);
  addGrain(ctx, 256, 256, 0.16);
});

export const asphaltSurface = () => make('asphalt', 256, 256, 2, 2, (ctx) => {
  ctx.fillStyle = '#4b4e52'; ctx.fillRect(0, 0, 256, 256);
  addGrain(ctx, 256, 256, 0.7);
});

export const soilSurface = () => make('soil', 256, 256, 1, 1, (ctx, rand) => {
  ctx.fillStyle = '#4a3526'; ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 900; i++) {
    ctx.fillStyle = rand() < 0.5 ? 'rgba(25,15,8,.55)' : 'rgba(150,110,75,.4)';
    ctx.beginPath(); ctx.arc(rand() * 256, rand() * 256, 1 + rand() * 3.5, 0, 7); ctx.fill();
  }
});

/** Заливка текущего пути бесшовной фактурой; origin — экранные координаты начала участка, scale — пикс./м */
export function fillSurface(ctx: CanvasRenderingContext2D, s: Surface, originX: number, originY: number, scale: number, angle = 0) {
  const pattern = ctx.createPattern(s.image, 'repeat')!;
  pattern.setTransform(new DOMMatrix().translate(originX, originY).rotate(angle).scale((scale * s.w) / s.image.width, (scale * s.h) / s.image.height));
  ctx.fillStyle = pattern;
  ctx.fill();
}
