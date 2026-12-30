// Фактуры рисуются кодом: бесшовное покрытие (цвет и рельеф), трава, кровля, камень, дерево. Общие для 2D и 3D.

/**
 * tile — метры, через которые раскладка повторяется без швов; angle — поворот рисунка в градусах.
 * stones отдаёт камни в «своих» (неповёрнутых) координатах.
 */
export type Pattern = {
  id: string; label: string; hint: string; tile: [number, number]; angle?: number;
  stones: (x0: number, y0: number, x1: number, y1: number, stone: (x: number, y: number, w: number, h: number) => void) => void;
};
export type Surface = { image: HTMLCanvasElement; w: number; h: number };

type Stones = Pattern['stones'];
const from = (a: number, step: number) => Math.floor(a / step) - 1;
const mod = (a: number, m: number) => ((a % m) + m) % m;

/* ---------- «Кирпичик» 198×98 мм, шаг 200×100 мм со швом ---------- */
const running: Stones = (x0, y0, x1, y1, stone) => {
  for (let j = from(y0, 0.1); j * 0.1 < y1; j++) for (let i = from(x0, 0.2); i * 0.2 < x1; i++) stone(i * 0.2 + (j & 1 ? 0.1 : 0), j * 0.1, 0.2, 0.1);
};
const stack: Stones = (x0, y0, x1, y1, stone) => {
  for (let j = from(y0, 0.1); j * 0.1 < y1; j++) for (let i = from(x0, 0.2); i * 0.2 < x1; i++) stone(i * 0.2, j * 0.1, 0.2, 0.1);
};
const herringbone: Stones = (x0, y0, x1, y1, stone) => {
  const u = 0.1;
  for (let s = Math.floor((x0 - y1) / (4 * u)) - 2; s <= Math.ceil((x1 - y0) / (4 * u)) + 2; s++)
    for (let k = Math.floor((x0 + y0) / (2 * u)) - 5; k <= Math.ceil((x1 + y1) / (2 * u)) + 5; k++) {
      stone((k + 2 * s) * u, (k - 2 * s) * u, 2 * u, u);
      stone((k + 2 * s) * u, (k + 1 - 2 * s) * u, u, 2 * u);
    }
};
const basket: Stones = (x0, y0, x1, y1, stone) => {
  for (let j = from(y0, 0.2); j * 0.2 < y1; j++) for (let i = from(x0, 0.2); i * 0.2 < x1; i++)
    for (const n of [0, 1]) {
      if ((i + j) & 1) stone(i * 0.2 + n * 0.1, j * 0.2, 0.1, 0.2);
      else stone(i * 0.2, j * 0.2 + n * 0.1, 0.2, 0.1);
    }
};
/** Перевязка со сдвигом на треть камня */
const third: Stones = (x0, y0, x1, y1, stone) => {
  for (let j = from(y0, 0.1); j * 0.1 < y1; j++) for (let i = from(x0, 0.2) - 1; i * 0.2 < x1; i++) stone(i * 0.2 + (mod(j, 3) * 0.2) / 3, j * 0.1, 0.2, 0.1);
};
/** Двойная перевязка: камни сдвигаются не в каждом ряду, а парами рядов */
const double: Stones = (x0, y0, x1, y1, stone) => {
  for (let j = from(y0, 0.1); j * 0.1 < y1; j++) for (let i = from(x0, 0.2); i * 0.2 < x1; i++) stone(i * 0.2 + (Math.floor(j / 2) & 1 ? 0.1 : 0), j * 0.1, 0.2, 0.1);
};
/** Вертушка: четыре камня вокруг половинки */
const pinwheel: Stones = (x0, y0, x1, y1, stone) => {
  for (let j = from(y0, 0.3); j * 0.3 < y1; j++) for (let i = from(x0, 0.3); i * 0.3 < x1; i++)
    for (const [x, y, w, h] of [[0, 0, 0.2, 0.1], [0.2, 0, 0.1, 0.2], [0.1, 0.2, 0.2, 0.1], [0, 0.1, 0.1, 0.2], [0.1, 0.1, 0.1, 0.1]]) stone(i * 0.3 + x, j * 0.3 + y, w, h);
};
/** Три ряда перевязки и ряд камней «стоя» */
const soldier: Stones = (x0, y0, x1, y1, stone) => {
  for (let b = from(y0, 0.5); b * 0.5 < y1; b++) {
    for (let r = 0; r < 3; r++) for (let i = from(x0, 0.2); i * 0.2 < x1; i++) stone(i * 0.2 + (r & 1 ? 0.1 : 0), b * 0.5 + r * 0.1, 0.2, 0.1);
    for (let i = from(x0, 0.1); i * 0.1 < x1; i++) stone(i * 0.1, b * 0.5 + 0.3, 0.1, 0.2);
  }
};
const D = 0.1 * Math.SQRT2; // период ёлочки, повёрнутой на 45°
const BRICK: Pattern[] = [
  { id: 'running', label: 'Перевязка', hint: 'Классика для дорожек, минимум подрезки', tile: [3.2, 3.2], stones: running },
  { id: 'herringbone', label: 'Ёлочка 90°', hint: 'Самая прочная — для заездов', tile: [3.2, 3.2], stones: herringbone },
  { id: 'herringbone45', label: 'Ёлочка 45°', hint: 'Диагональный рисунок, визуально расширяет', tile: [D * 24, D * 24], angle: 45, stones: herringbone },
  { id: 'basket', label: 'Паркет', hint: 'Квадраты из двух камней крест-накрест', tile: [3.2, 3.2], stones: basket },
  { id: 'stack', label: 'Рядовая', hint: 'Ровная сетка, современный вид', tile: [3.2, 3.2], stones: stack },
  { id: 'third', label: 'Треть камня', hint: 'Сдвиг на треть: мягкие «ступеньки»', tile: [3, 3], stones: third },
  { id: 'running45', label: 'Диагональ 45°', hint: 'Перевязка под углом к дому', tile: [D * 24, D * 24], angle: 45, stones: running },
  { id: 'double', label: 'Двойные ряды', hint: 'Сдвиг через два ряда, крупный рисунок', tile: [3.2, 3.2], stones: double },
  { id: 'pinwheel', label: 'Вертушка', hint: 'Четыре камня вокруг половинки', tile: [3, 3], stones: pinwheel },
  { id: 'soldier', label: 'С поясками', hint: 'Три ряда и пояс из камней «стоя»', tile: [3, 3], stones: soldier },
];

/* ---------- «Старый город»: камни 183 / 123 / 93 × 123 мм. Набор рядов условный — уточнить по заводскому. ---------- */
const H = 0.123;
/** Ряд длиной ровно 7 × 123 мм — поэтому рисунок стыкуется и под углом */
const SEQ = [0.183, 0.093, 0.123, 0.093, 0.183, 0.093, 0.093];
const ROW = 7 * H;
const SHIFT = [0, 0.31, 0.58, 0.14, 0.45, 0.72, 0.23];
const courses: Stones = (x0, y0, x1, y1, stone) => {
  for (let j = from(y0, H); j * H < y1; j++)
    for (let p = from(x0, ROW); p * ROW < x1 + ROW; p++) {
      let x = p * ROW - SHIFT[mod(j, 7)];
      for (const w of SEQ) { stone(x, j * H, w, H); x += w; }
    }
};
/** Квадраты 369×369 из трёх рядов, повёрнутые через один */
const BLOCK_ROWS = [[0.183, 0.093, 0.093], [0.093, 0.183, 0.093], [0.093, 0.093, 0.183], [0.123, 0.123, 0.123]];
const blocks: Stones = (x0, y0, x1, y1, stone) => {
  const side = 3 * H;
  for (let j = from(y0, side); j * side < y1; j++) for (let i = from(x0, side); i * side < x1; i++)
    for (let r = 0; r < 3; r++) {
      let at = 0;
      for (const w of BLOCK_ROWS[mod(i * 3 + j + r * (mod(i + j, 2) + 1), 4)]) {
        if ((i + j) & 1) stone(i * side + r * H, j * side + at, H, w);
        else stone(i * side + at, j * side + r * H, w, H);
        at += w;
      }
    }
};
/** Полосы: две строчки ровных квадратов, затем две строчки длинных камней вперевязку */
const stripes: Stones = (x0, y0, x1, y1, stone) => {
  for (let j = from(y0, H); j * H < y1; j++) {
    const squares = mod(j, 4) < 2;
    const row = squares ? [H] : [0.183, 0.093, 0.093];
    const period = squares ? H : 3 * H;
    for (let p = from(x0, period); p * period < x1 + period; p++) {
      let x = p * period - (mod(j, 4) === 3 ? 0.184 : 0);
      for (const w of row) { stone(x, j * H, w, H); x += w; }
    }
  }
};
/** Без сдвига: швы складываются в ровные прямоугольники */
const stacked: Stones = (x0, y0, x1, y1, stone) => {
  for (let j = from(y0, H); j * H < y1; j++)
    for (let p = from(x0, ROW); p * ROW < x1; p++) {
      let x = p * ROW;
      for (const w of SEQ) { stone(x, j * H, w, H); x += w; }
    }
};
/** Полоса 369×123 из трёх камней, лежачая или стоячая; порядок камней зависит от места */
function bar(stone: Parameters<Stones>[4], x: number, y: number, upright: boolean, variant: number) {
  let at = 0;
  for (const w of BLOCK_ROWS[mod(variant, 3)]) {
    if (upright) stone(x, y + at, H, w);
    else stone(x + at, y, w, H);
    at += w;
  }
}
/** Ёлочка из полос 3:1 */
const herring: Stones = (x0, y0, x1, y1, stone) => {
  for (let s = Math.floor((x0 - y1) / (6 * H)) - 2; s <= Math.ceil((x1 - y0) / (6 * H)) + 2; s++)
    for (let k = Math.floor((x0 + y0) / (2 * H)) - 6; k <= Math.ceil((x1 + y1) / (2 * H)) + 6; k++) {
      // порядок камней повторяется с тем же периодом, что и вся ёлочка
      bar(stone, (k + 3 * s) * H, (k - 3 * s) * H, false, mod(k, 6));
      bar(stone, (k + 3 * s) * H, (k + 1 - 3 * s) * H, true, mod(k, 6) + 1);
    }
};
/** Вертушка: четыре полосы вокруг квадрата из четырёх маленьких камней */
const windmill: Stones = (x0, y0, x1, y1, stone) => {
  const side = 4 * H;
  for (let j = from(y0, side); j * side < y1; j++) for (let i = from(x0, side); i * side < x1; i++) {
    const x = i * side, y = j * side;
    bar(stone, x, y, false, 0);
    bar(stone, x + 3 * H, y, true, 1);
    bar(stone, x + H, y + 3 * H, false, 2);
    bar(stone, x, y + H, true, 0);
    for (const [u, v] of [[1, 1], [2, 1], [1, 2], [2, 2]]) stone(x + u * H, y + v * H, H, H);
  }
};
/** Шахматка: квадраты из девяти маленьких чередуются с квадратами из стоячих полос */
const checker: Stones = (x0, y0, x1, y1, stone) => {
  const side = 3 * H;
  for (let j = from(y0, side); j * side < y1; j++) for (let i = from(x0, side); i * side < x1; i++)
    for (let r = 0; r < 3; r++) {
      if ((i + j) & 1) bar(stone, i * side + r * H, j * side, true, r);
      else for (let c = 0; c < 3; c++) stone(i * side + c * H, j * side + r * H, H, H);
    }
};
const OLD_TOWN: Pattern[] = [
  { id: 'rows', label: 'Рядовая', hint: 'Рисунок старинной брусчатки', tile: [ROW * 4, ROW * 4], stones: courses },
  { id: 'across', label: 'Поперечная', hint: 'Ряды поперёк — дорожка кажется шире', tile: [ROW * 4, ROW * 4], angle: 90, stones: courses },
  { id: 'diagonal', label: 'Диагональ 45°', hint: 'Динамичный рисунок для площадок', tile: [ROW * Math.SQRT2 * 3, ROW * Math.SQRT2 * 3], angle: 45, stones: courses },
  { id: 'parquet', label: 'Паркет', hint: 'Квадраты, повёрнутые через один', tile: [24 * H, 24 * H], stones: blocks },
  { id: 'stripes', label: 'Полосы', hint: 'Чередование рядов разного формата', tile: [24 * H, 24 * H], stones: stripes },
  { id: 'stacked', label: 'Ровные ряды', hint: 'Без сдвига, строгий рисунок', tile: [ROW * 4, ROW * 4], stones: stacked },
  { id: 'herring', label: 'Ёлочка', hint: 'Полосы из трёх камней «в ёлку»', tile: [24 * H, 24 * H], stones: herring },
  { id: 'herring45', label: 'Ёлочка 45°', hint: 'Та же ёлочка по диагонали', tile: [H * Math.SQRT2 * 18, H * Math.SQRT2 * 18], angle: 45, stones: herring },
  { id: 'windmill', label: 'Вертушка', hint: 'Полосы вокруг четырёх квадратов', tile: [24 * H, 24 * H], stones: windmill },
  { id: 'checker', label: 'Шахматка', hint: 'Мелкие квадраты и стоячие полосы', tile: [24 * H, 24 * H], stones: checker },
];

export const patternsFor = (category: string) => (category === 'kirpichik' ? BRICK : OLD_TOWN);

/** Оттенок камня и его цвет в смеси зависят только от места в фактуре — поэтому она стыкуется без швов */
const hash = (key: string) => {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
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

/** Камень: фаска (свет сверху-слева); в крупном масштабе ещё перелив и крапины гранитной крошки */
function drawStone(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string, gap: number, seed: number, detail: boolean) {
  const bevel = Math.max(1, gap * 1.4), r = gap * 1.5;
  x += gap / 2; y += gap / 2; w -= gap; h -= gap;
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fill();
  if (detail) {
    const rand = random(seed);
    const light = ctx.createLinearGradient(x, y, x + w, y + h);
    light.addColorStop(0, 'rgba(255,255,255,.13)'); light.addColorStop(0.5, 'rgba(255,255,255,0)'); light.addColorStop(1, 'rgba(0,0,0,.12)');
    ctx.fillStyle = light; ctx.fill();
    const dots = Math.min(14, Math.round((w * h) / 130));
    for (let i = 0; i < dots; i++) {
      ctx.fillStyle = rand() < 0.5 ? 'rgba(255,255,255,.17)' : 'rgba(0,0,0,.17)';
      const d = 1 + rand() * Math.max(1, gap * 1.4);
      ctx.fillRect(x + rand() * (w - d), y + rand() * (h - d), d, d);
    }
  }
  ctx.fillStyle = 'rgba(255,255,255,.3)';
  ctx.fillRect(x + r, y, w - 2 * r, bevel); ctx.fillRect(x, y + r, bevel, h - 2 * r);
  ctx.fillStyle = 'rgba(0,0,0,.3)';
  ctx.fillRect(x + r, y + h - bevel, w - 2 * r, bevel); ctx.fillRect(x + w - bevel, y + r, bevel, h - 2 * r);
}

type Cell = { x: number; y: number; w: number; h: number; key: string };
/** Камни, попадающие в окно wm × hm. При periodic камень и его копия через период получают один ключ. */
function layout(pattern: Pattern, wm: number, hm: number, periodic: boolean): Cell[] {
  const a = ((pattern.angle ?? 0) * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
  const corners = [[0, 0], [wm, 0], [0, hm], [wm, hm]].map(([x, y]) => [x * cos + y * sin, -x * sin + y * cos]);
  const xs = corners.map((c) => c[0]), ys = corners.map((c) => c[1]);
  const cells: Cell[] = [];
  pattern.stones(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), (x, y, w, h) => {
    const cx = (x + w / 2) * cos - (y + h / 2) * sin, cy = (x + w / 2) * sin + (y + h / 2) * cos;
    const rx = (Math.abs(w * cos) + Math.abs(h * sin)) / 2, ry = (Math.abs(w * sin) + Math.abs(h * cos)) / 2;
    if (cx - rx >= wm || cy - ry >= hm || cx + rx <= 0 || cy + ry <= 0) return;
    const key = periodic ? `${Math.round(mod(cx / wm, 1) * 2000) % 2000}:${Math.round(mod(cy / hm, 1) * 2000) % 2000}` : `${Math.round(cx * 500)}:${Math.round(cy * 500)}`;
    cells.push({ x, y, w, h, key });
  });
  return cells;
}

/** Каждому камню — номер цвета так, чтобы площадь цветов точно соответствовала долям (в процентах) */
function assign(cells: Cell[], shares: number[]) {
  const stones = [...new Map(cells.map((c) => [c.key, { area: c.w * c.h, order: hash(c.key) }])).entries()].sort((a, b) => a[1].order - b[1].order);
  const total = stones.reduce((s, [, v]) => s + v.area, 0), sum = shares.reduce((s, v) => s + v, 0);
  const limits = shares.map((_, i) => shares.slice(0, i + 1).reduce((s, v) => s + v, 0) / sum);
  const color = new Map<string, number>();
  let done = 0;
  for (const [key, { area }] of stones) {
    const at = (done + area / 2) / total;
    const i = limits.findIndex((l) => at <= l + 1e-9);
    color.set(key, i < 0 ? shares.length - 1 : i);
    done += area;
  }
  return color;
}

/** Обходит камни на canvas с учётом поворота рисунка */
function eachStone(ctx: CanvasRenderingContext2D, pattern: Pattern, cells: Cell[], kx: number, ky: number, ppm: number, fn: (x: number, y: number, w: number, h: number, key: string) => void) {
  ctx.save();
  ctx.scale(kx, ky);
  ctx.rotate(((pattern.angle ?? 0) * Math.PI) / 180);
  for (const c of cells) fn(c.x * ppm, c.y * ppm, c.w * ppm, c.h * ppm, c.key);
  ctx.restore();
}

function paving(pattern: Pattern, colors: string[], shares: number[], wm: number, hm: number, ppm: number, periodic: boolean) {
  const [el, ctx] = canvas(wm * ppm, hm * ppm);
  const gap = Math.max(1, ppm * 0.0065), detail = ppm >= 100;
  ctx.fillStyle = '#6d6556'; // песок в швах
  ctx.fillRect(0, 0, el.width, el.height);
  const cells = layout(pattern, wm, hm, periodic), color = assign(cells, shares);
  eachStone(ctx, pattern, cells, el.width / (wm * ppm), el.height / (hm * ppm), ppm, (x, y, w, h, key) => {
    const n = hash(key);
    drawStone(ctx, x, y, w, h, shade(colors[color.get(key)!], ((n >>> 8) % 25) - 12), gap, n, detail);
  });
  addGrain(ctx, el.width, el.height, detail ? 0.3 : 0.16);
  return el;
}

/** Карта нормалей из высот: швы утоплены, у камней скруглённая фаска */
function relief(pattern: Pattern, ppm: number) {
  const [wm, hm] = pattern.tile;
  const [el, ctx] = canvas(wm * ppm, hm * ppm);
  const W = el.width, H = el.height, gap = ppm * 0.0065;
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
  eachStone(ctx, pattern, layout(pattern, wm, hm, true), W / (wm * ppm), H / (hm * ppm), ppm, (x, y, w, h) => {
    for (const [inset, tone] of [[gap * 0.5, 100], [gap * 1.3, 170], [gap * 2.1, 215]]) {
      ctx.fillStyle = `rgb(${tone},${tone},${tone})`;
      ctx.beginPath(); ctx.roundRect(x + inset, y + inset, w - 2 * inset, h - 2 * inset, gap * 2); ctx.fill();
    }
  });
  addGrain(ctx, W, H, 0.35);
  const src = ctx.getImageData(0, 0, W, H).data;
  const out = ctx.createImageData(W, H);
  const at = (x: number, y: number) => src[(mod(y, H) * W + mod(x, W)) * 4];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const nx = (at(x - 1, y) - at(x + 1, y)) / 85, ny = (at(x, y + 1) - at(x, y - 1)) / 85;
    const len = Math.hypot(nx, ny, 1), i = (y * W + x) * 4;
    out.data[i] = (nx / len) * 127 + 128; out.data[i + 1] = (ny / len) * 127 + 128; out.data[i + 2] = (1 / len) * 127 + 128; out.data[i + 3] = 255;
  }
  ctx.putImageData(out, 0, 0);
  return el;
}

/** Ключ — id схемы, поэтому id не должны повторяться ни внутри формы, ни между формами */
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

/** ppm — пикселей на метр: берётся под масштаб экрана, чтобы швы оставались чёткими */
export const pavingSurface = (pattern: Pattern, colors: string[], shares: number[], ppm: number) =>
  cached(`p:${pattern.id}:${colors}:${shares}:${ppm}`, () => ({ image: paving(pattern, colors, shares, pattern.tile[0], pattern.tile[1], ppm, true), w: pattern.tile[0], h: pattern.tile[1] }));
export const pavingRelief = (pattern: Pattern) =>
  cached(`n:${pattern.id}`, () => ({ image: relief(pattern, 256), w: pattern.tile[0], h: pattern.tile[1] }));

/** Картинка wm × hm метров для карточек выбора и крупного образца */
export const swatch = (pattern: Pattern, colors: string[], shares: number[], wm: number, hm: number, px: number) =>
  cached(`s:${pattern.id}:${colors}:${shares}:${wm}:${hm}:${px}`, () => ({ image: paving(pattern, colors, shares, wm, hm, px / wm, false), w: wm, h: hm }));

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

/** То же, но обводкой текущего пути (бордюры под любым углом) */
export function strokeSurface(ctx: CanvasRenderingContext2D, s: Surface, originX: number, originY: number, scale: number) {
  const pattern = ctx.createPattern(s.image, 'repeat')!;
  pattern.setTransform(new DOMMatrix().translate(originX, originY).scale((scale * s.w) / s.image.width, (scale * s.h) / s.image.height));
  ctx.strokeStyle = pattern;
  ctx.stroke();
}
