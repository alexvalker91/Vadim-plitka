// Модель проекта участка: объекты, значения по умолчанию, проверка, ссылка на проект. Единицы — метры.
import { lineLength, spline, type Pt } from './curve';
export type Kind = 'area' | 'path' | 'house' | 'garage' | 'tree' | 'bush' | 'car' | 'thuja' | 'flowers';
/** x,y,w,h — прямоугольник до поворота; angle — градусы вокруг его центра (нет поля = прямо) */
export type Item = {
  id: number; kind: Kind; x: number; y: number; w: number; h: number; angle?: number;
  /** изогнутая дорожка: опорные точки; тогда w — ширина, h — длина, x,y — левый верхний угол линии */
  pts?: Pt[]; closed?: boolean;
};
export const CURVE_WIDTH: [number, number] = [0.6, 4];
export const MAX_POINTS = 60;
export type Project = {
  field: { w: number; h: number };
  items: Item[];
  model: string;      // модель плитки из каталога
  colors: string[];   // коды цветов (colorSlug); несколько = смесь
  shares: number[];   // доли цветов в процентах, в сумме 100
  pattern: string;
  curb: string;       // slug борта или ''
  reserve: boolean;
  fence: boolean;     // декорация: забор по краю участка
};

/** Порядок важен: в ссылке на проект вид объекта записан номером, новые добавлять только в конец */
export const KINDS: Kind[] = ['area', 'path', 'house', 'garage', 'tree', 'bush', 'car', 'thuja', 'flowers'];
export const KIND_NAMES: Record<Kind, string> = { area: 'Площадка', path: 'Дорожка', house: 'Дом', garage: 'Гараж', tree: 'Дерево', bush: 'Куст', car: 'Машина', thuja: 'Туя', flowers: 'Клумба' };
export const DEFAULT_SIZE: Record<Kind, [number, number]> = { area: [4, 4], path: [1.2, 6], house: [7, 5], garage: [4, 6], tree: [2.4, 2.4], bush: [0.9, 0.9], car: [2.1, 5], thuja: [0.8, 0.8], flowers: [2.4, 1.2] };

export const isPaving = (i: Item) => i.kind === 'area' || i.kind === 'path';
export const isBuilding = (i: Item) => i.kind === 'house' || i.kind === 'garage';
/** Растения сохраняют круглую форму */
export const isPlant = (i: Item) => i.kind === 'tree' || i.kind === 'bush' || i.kind === 'thuja';
/** Клумба вырезает плитку под собой */
export const isHole = (i: Item) => i.kind === 'flowers';
/** Под любым углом можно поставить то, что лежит на земле: дорожки, площадки и клумбы */
export const isRotatable = (i: Item) => (isPaving(i) && !i.pts) || isHole(i);
/** Порядок наложения на плане: плитка снизу, растения сверху */
export const layer = (i: Item) => (isPaving(i) ? 0 : isHole(i) ? 1 : i.kind === 'car' ? 2 : isBuilding(i) ? 3 : 4);

export const FIELD_MIN = 6, FIELD_MAX = 30, SIZE_MIN = 0.5, MAX_ITEMS = 60;
export const round = (n: number) => Math.round(n * 10) / 10;
export const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

export function demo(): Project {
  let id = 0;
  const item = (kind: Kind, x: number, y: number, w: number, h: number): Item => ({ id: ++id, kind, x, y, w, h });
  return {
    field: { w: 18, h: 14 },
    items: [
      item('house', 2, 1, 7.5, 5.5),
      item('garage', 12, 1, 4.5, 6),
      item('path', 5, 6.5, 1.5, 7.5),
      item('area', 11.5, 7, 5.5, 7),
      item('path', 6.5, 9, 5, 1.4),
      item('area', 1.6, 6.5, 3.4, 3.6),
      item('car', 13.2, 8.2, 2.1, 5),
      item('flowers', 7.2, 7.1, 2.8, 1.3),
      item('flowers', 7.2, 11, 3.4, 1),
      item('tree', 1.2, 10.4, 2.8, 2.8),
      item('tree', 8.4, 11.6, 2.2, 2.2),
      item('thuja', 0.5, 1.2, 0.9, 0.9),
      item('thuja', 0.5, 2.6, 0.9, 0.9),
      item('thuja', 0.5, 4, 0.9, 0.9),
      item('thuja', 0.5, 5.4, 0.9, 0.9),
      item('bush', 9.9, 1.2, 1.1, 1.1),
      item('bush', 10.2, 2.8, 1.3, 1.3),
      item('bush', 9.9, 4.6, 1, 1),
      item('bush', 17, 0.3, 0.8, 0.8),
    ],
    model: 'Старый город', colors: ['korichnevyj', 'oranzhevyj'], shares: [50, 50], pattern: 'rows',
    curb: 'bort-trotuarnyj-chernyj-grafit', reserve: true, fence: true,
  };
}

/** Угол в пределах −90…90: прямоугольник, повёрнутый на 180°, совпадает сам с собой */
export const normAngle = (a: number) => ((((a + 90) % 180) + 180) % 180) - 90;

/** Держит объект в границах участка и допустимых размеров */
export function fit(item: Item, field: Project['field']) {
  if (item.pts) return fitCurve(item, field);
  if (item.angle !== undefined) {
    let a = Math.round(normAngle(item.angle));
    // ровно 90° — это тот же прямой прямоугольник, только со сменой сторон
    if (Math.abs(a) === 90) {
      const cx = item.x + item.w / 2, cy = item.y + item.h / 2;
      [item.w, item.h] = [item.h, item.w];
      item.x = cx - item.w / 2; item.y = cy - item.h / 2;
      a = 0;
    }
    if (a && isRotatable(item)) item.angle = a; else delete item.angle;
  }
  item.w = round(clamp(item.w, SIZE_MIN, field.w));
  item.h = round(clamp(item.h, SIZE_MIN, field.h));
  if (!item.angle) {
    item.x = round(clamp(item.x, 0, field.w - item.w));
    item.y = round(clamp(item.y, 0, field.h - item.h));
    return;
  }
  // повёрнутый: в границах участка должен остаться весь, вместе с углами
  const rad = (item.angle * Math.PI) / 180, cos = Math.abs(Math.cos(rad)), sin = Math.abs(Math.sin(rad));
  const k = Math.min(1, field.w / (item.w * cos + item.h * sin), field.h / (item.w * sin + item.h * cos));
  const cx0 = item.x + item.w / 2, cy0 = item.y + item.h / 2;
  if (k < 1) { item.w = Math.floor(item.w * k * 10) / 10; item.h = Math.floor(item.h * k * 10) / 10; }
  const bw = item.w * cos + item.h * sin, bh = item.w * sin + item.h * cos;
  item.x = Math.round((clamp(cx0, bw / 2, field.w - bw / 2) - item.w / 2) * 100) / 100;
  item.y = Math.round((clamp(cy0, bh / 2, field.h - bh / 2) - item.h / 2) * 100) / 100;
}

function fitCurve(item: Item, field: Project['field']) {
  const r2 = (n: number) => Math.round(n * 100) / 100;
  item.pts = item.pts!.map(([x, y]) => [r2(clamp(x, 0, field.w)), r2(clamp(y, 0, field.h))] as Pt);
  item.w = round(clamp(item.w, ...CURVE_WIDTH));
  if (item.pts.length < 3) delete item.closed;
  delete item.angle;
  item.x = Math.min(...item.pts.map((p) => p[0]));
  item.y = Math.min(...item.pts.map((p) => p[1]));
  item.h = round(lineLength(spline(item.pts, item.closed), item.closed));
}

/** Сдвигает изогнутую дорожку целиком, не искажая её у края участка */
export function moveCurve(item: Item, dx: number, dy: number, field: Project['field']) {
  const xs = item.pts!.map((p) => p[0]), ys = item.pts!.map((p) => p[1]);
  dx = clamp(dx, -Math.min(...xs), field.w - Math.max(...xs));
  dy = clamp(dy, -Math.min(...ys), field.h - Math.max(...ys));
  item.pts = item.pts!.map(([x, y]) => [x + dx, y + dy] as Pt);
  fit(item, field);
}

/** Прямая дорожка → изогнутая: три точки вдоль длинной стороны */
export function toCurve(item: Item) {
  const a = ((item.angle ?? 0) * Math.PI) / 180, long = item.h >= item.w;
  const length = long ? item.h : item.w, width = long ? item.w : item.h;
  const [ux, uy] = long ? [-Math.sin(a), Math.cos(a)] : [Math.cos(a), Math.sin(a)];
  const cx = item.x + item.w / 2, cy = item.y + item.h / 2;
  item.pts = [-0.5, 0, 0.5].map((k) => [cx + ux * length * k, cy + uy * length * k] as Pt);
  item.w = clamp(width, ...CURVE_WIDTH);
  delete item.angle;
}

/** Примагничивание: на сколько сдвинуть значения values, чтобы одно из них совпало с ближайшим краем targets */
export function magnet(values: number[], targets: number[], dist = 0.18) {
  let best = 0, delta = dist;
  for (const v of values) for (const t of targets) if (Math.abs(t - v) < Math.abs(delta)) { delta = t - v; best = delta; }
  return best;
}
export const edgesOf = (items: Item[], field: Project['field'], skip: number) => ({
  x: [0, field.w, ...items.filter((i) => i.id !== skip && !isPlant(i) && !i.angle && !i.pts).flatMap((i) => [i.x, i.x + i.w])],
  y: [0, field.h, ...items.filter((i) => i.id !== skip && !isPlant(i) && !i.angle && !i.pts).flatMap((i) => [i.y, i.y + i.h])],
});

/** Разбор проекта из localStorage или ссылки: всё чужое и некорректное отбрасывается */
export function sanitize(raw: any): Project | null {
  const n = (v: unknown) => (typeof v === 'number' && isFinite(v) ? v : null);
  const s = (v: unknown) => (typeof v === 'string' && v.length <= 80 ? v : '');
  const fw = n(raw?.field?.w), fh = n(raw?.field?.h);
  if (fw === null || fh === null || !Array.isArray(raw.items)) return null;
  const field = { w: round(clamp(fw, FIELD_MIN, FIELD_MAX)), h: round(clamp(fh, FIELD_MIN, FIELD_MAX)) };
  const items: Item[] = [];
  for (const r of raw.items.slice(0, MAX_ITEMS)) {
    if (!KINDS.includes(r?.kind) || [r.x, r.y, r.w, r.h].some((v) => n(v) === null)) continue;
    const item: Item = { id: items.length + 1, kind: r.kind, x: r.x, y: r.y, w: r.w, h: r.h };
    if (n(r.angle)) item.angle = r.angle;
    if (item.kind === 'path' && Array.isArray(r.pts)) {
      const pts = r.pts.slice(0, MAX_POINTS).filter((p: unknown) => Array.isArray(p) && n(p[0]) !== null && n(p[1]) !== null).map((p: number[]) => [p[0], p[1]] as Pt);
      if (pts.length >= 2) { item.pts = pts; item.closed = r.closed === true && pts.length >= 3; if (!item.closed) delete item.closed; }
    }
    fit(item, field);
    items.push(item);
  }
  const colors = Array.isArray(raw.colors) ? raw.colors.map(s).filter(Boolean).slice(0, 8) : [];
  return {
    colors, shares: cleanShares(raw.shares, colors.length),
    field, items, model: s(raw.model), pattern: s(raw.pattern), curb: s(raw.curb), reserve: raw.reserve !== false, fence: raw.fence !== false,
  };
}

/** Проект → строка для ссылки (base64url) и обратно */
export function encode(p: Project): string {
  const data = [1, p.field.w, p.field.h, p.model, p.colors, p.pattern, p.curb, p.reserve ? 1 : 0, p.items.map((i) => [KINDS.indexOf(i.kind), i.x, i.y, i.w, i.h, ...(i.pts ? [0, i.pts.flatMap(([x, y]) => [Math.round(x * 20), Math.round(y * 20)]), i.closed ? 1 : 0] : i.angle ? [i.angle] : [])]), p.fence ? 1 : 0, p.shares];
  const bytes = new TextEncoder().encode(JSON.stringify(data));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export function decode(text: string): Project | null {
  try {
    const bin = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
    const [v, w, h, model, colors, pattern, curb, reserve, items, fence, shares] = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))));
    if (v !== 1) return null;
    return sanitize({ field: { w, h }, model, colors, pattern, curb, reserve: reserve === 1, fence: fence !== 0, shares, items: items.map((i: any[]) => ({
      kind: KINDS[i[0]], x: i[1], y: i[2], w: i[3], h: i[4], angle: i[5], closed: i[7] === 1,
      // точки кривой записаны целыми числами: 1 = 5 см
      pts: Array.isArray(i[6]) ? Array.from({ length: Math.floor(i[6].length / 2) }, (_, k) => [i[6][k * 2] / 20, i[6][k * 2 + 1] / 20]) : undefined,
    })) });
  } catch {
    return null;
  }
}

export type Side = 'top' | 'bottom' | 'left' | 'right';
/** Есть ли плитка в точке участка (см. region() в geometry.ts) */
type Paved = (x: number, y: number) => boolean;

/** С какой стороны к постройке подходит плитка — там ворота гаража и дверь дома. along — середина подхода (м от начала стены). */
export function frontSide(b: Item, paved: Paved): { side: Side; along: number } {
  let best = { side: 'bottom' as Side, along: b.w / 2, hits: 0 };
  const sides: [Side, number, (a: number) => [number, number]][] = [
    ['bottom', b.w, (a) => [b.x + a, b.y + b.h + 0.15]],
    ['top', b.w, (a) => [b.x + a, b.y - 0.15]],
    ['right', b.h, (a) => [b.x + b.w + 0.15, b.y + a]],
    ['left', b.h, (a) => [b.x - 0.15, b.y + a]],
  ];
  for (const [side, length, point] of sides) {
    let hits = 0, sum = 0;
    for (let a = 0.05; a < length; a += 0.1) if (paved(...point(a))) { hits++; sum += a; }
    if (hits > best.hits) best = { side, along: sum / hits, hits };
  }
  return { side: best.side, along: best.along };
}

/** Участки забора вдоль сторон: там, где к краю участка выходит плитка, остаётся проём */
export function fenceRuns(paved: Paved, field: Project['field']) {
  const sides: { side: Side; length: number; point: (a: number) => [number, number] }[] = [
    { side: 'top', length: field.w, point: (a) => [a, 0.04] },
    { side: 'bottom', length: field.w, point: (a) => [a, field.h - 0.04] },
    { side: 'left', length: field.h, point: (a) => [0.04, a] },
    { side: 'right', length: field.h, point: (a) => [field.w - 0.04, a] },
  ];
  return sides.map(({ side, length, point }) => {
    const runs: [number, number][] = [];
    const step = 0.05;
    let from: number | null = null;
    for (let i = 0; i * step < length - 1e-9; i++) {
      const open = paved(...point(i * step + step / 2));
      if (!open && from === null) from = i * step;
      if (open && from !== null) { runs.push([from, i * step]); from = null; }
    }
    if (from !== null) runs.push([from, length]);
    // обрывки забора короче 20 см не ставим
    return { side, length, runs: runs.filter(([a, b]) => b - a > 0.2).map(([a, b]) => [Math.round(a * 100) / 100, Math.round(b * 100) / 100] as [number, number]) };
  });
}

/* ---------- доли цветов в смеси, % ---------- */
export const SHARE_MIN = 5;

export function equalShares(n: number) {
  const base = Math.floor(100 / Math.max(1, n));
  return Array.from({ length: n }, (_, i) => base + (i < 100 - base * n ? 1 : 0));
}

/** Делит total между цветами idx в прежней пропорции, не меньше SHARE_MIN каждому */
function split(shares: number[], idx: number[], total: number, out: number[]) {
  let rest = total, free = idx;
  // сначала фиксируем тех, кому по пропорции досталось бы меньше минимума
  for (;;) {
    const sum = free.reduce((s, j) => s + shares[j], 0);
    const small = free.filter((j) => (sum > 0 ? (shares[j] / sum) * rest : rest / free.length) < SHARE_MIN);
    if (!small.length || small.length === free.length) break;
    for (const j of small) { out[j] = SHARE_MIN; rest -= SHARE_MIN; }
    free = free.filter((j) => !small.includes(j));
  }
  const sum = free.reduce((s, j) => s + shares[j], 0);
  for (const j of free) out[j] = Math.floor(sum > 0 ? (shares[j] / sum) * rest : rest / free.length);
  // остаток от округления — самой большой доле
  const top = free.reduce((a, b) => (out[b] > out[a] ? b : a), free[0]);
  out[top] += total - idx.reduce((s, j) => s + out[j], 0);
}

/**
 * Задаёт долю цвета i. Разницу забирают цвета ниже в списке, а уже заданные выше не меняются —
 * так можно набрать, например, 20 / 30 / 50 по очереди. Если внизу не хватает, делятся верхние.
 */
export function setShare(shares: number[], i: number, value: number) {
  const n = shares.length;
  if (n < 2) return [100];
  const mine = Math.round(clamp(value, SHARE_MIN, 100 - SHARE_MIN * (n - 1)));
  const out = [...shares];
  out[i] = mine;
  const before = shares.map((_, j) => j).slice(0, i), after = shares.map((_, j) => j).slice(i + 1);
  const room = 100 - mine - before.reduce((s, j) => s + shares[j], 0);
  if (after.length && room >= SHARE_MIN * after.length) split(shares, after, room, out);
  else {
    for (const j of after) out[j] = SHARE_MIN;
    split(shares, before, 100 - mine - SHARE_MIN * after.length, out);
  }
  return out;
}

/** Доли из ссылки или памяти: если они не складываются в 100 — делим поровну */
export function cleanShares(raw: unknown, n: number) {
  const ok = Array.isArray(raw) && raw.length === n && raw.every((v) => Number.isInteger(v) && v >= 1 && v <= 100) && raw.reduce((s, v) => s + v, 0) === 100;
  return ok ? [...(raw as number[])] : equalShares(n);
}
