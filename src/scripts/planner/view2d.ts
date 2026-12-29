// Вид сверху: участок, плитка, бордюры, постройки и растения, выделение с ручками.
import type { Region } from './geometry';
import { KIND_NAMES, frontSide, isBuilding, isPlant, layer, type Item, type Project } from './model';
import { concreteSurface, fillSurface, grassSurface, shade, type Surface } from './textures';

/** экран = (ox, oy) + метры × scale */
export type Camera = { scale: number; ox: number; oy: number };
export type Curb = { color: string; width: number; height: number };
export type Scene = { field: Project['field']; items: Item[]; region: Region; paving: Surface; curb: Curb | null };
type Ctx = CanvasRenderingContext2D;

const poly = (ctx: Ctx, pts: number[][]) => { ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); };

function pill(ctx: Ctx, text: string, x: number, y: number, dark = true) {
  ctx.font = '600 12px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const w = ctx.measureText(text).width + 14;
  ctx.fillStyle = dark ? 'rgba(30,34,38,.82)' : '#fff';
  ctx.beginPath(); ctx.roundRect(x - w / 2, y - 10, w, 20, 10); ctx.fill();
  ctx.fillStyle = dark ? '#fff' : '#1e2226'; ctx.fillText(text, x, y + 0.5);
}

export function drawScene(ctx: Ctx, cam: Camera, width: number, height: number, s: Scene, grid = false) {
  const { scale, ox, oy } = cam, { field, region, curb } = s;
  const X = (m: number) => ox + m * scale, Y = (m: number) => oy + m * scale;

  ctx.fillStyle = '#272c31'; ctx.fillRect(0, 0, width, height);
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = 30; ctx.shadowOffsetY = 10;
  ctx.fillStyle = '#6f9148'; ctx.fillRect(X(0), Y(0), field.w * scale, field.h * scale);
  ctx.restore();
  ctx.beginPath(); ctx.rect(X(0), Y(0), field.w * scale, field.h * scale);
  fillSurface(ctx, grassSurface(), ox, oy, scale);

  // Бордюры рисуются до плитки: всё, что заезжает внутрь мощения, она закроет
  if (curb && region.edges.length) {
    const t = Math.max(3, curb.width * scale);
    const boxes = region.edges.map((e) => {
      const x = X(e.x1) - (e.nx < 0 ? t : e.nx ? 0 : t), y = Y(e.y1) - (e.ny < 0 ? t : e.ny ? 0 : t);
      return { e, x, y, w: e.nx ? t : (e.x2 - e.x1) * scale + 2 * t, h: e.ny ? t : (e.y2 - e.y1) * scale + 2 * t };
    });
    ctx.fillStyle = 'rgba(0,0,0,.3)';
    for (const b of boxes) ctx.fillRect(b.x + t * 0.35, b.y + t * 0.35, b.w, b.h);
    for (const b of boxes) { ctx.beginPath(); ctx.rect(b.x, b.y, b.w, b.h); fillSurface(ctx, concreteSurface(curb.color), ox, oy, scale); }
    for (const { e, x, y, w, h } of boxes) {
      ctx.fillStyle = 'rgba(255,255,255,.28)'; ctx.fillRect(x, y, w, h > w ? h : 1.5);
      // стыки через каждый метр
      ctx.fillStyle = 'rgba(0,0,0,.4)';
      if (e.nx) for (let m = Math.ceil(e.y1); m < e.y2; m++) ctx.fillRect(x, Y(m), w, 1.2);
      else for (let m = Math.ceil(e.x1); m < e.x2; m++) ctx.fillRect(X(m), y, 1.2, h);
    }
  }

  if (region.cells.length) {
    ctx.beginPath();
    for (const c of region.cells) {
      const x = Math.round(X(c.x)), y = Math.round(Y(c.y));
      ctx.rect(x, y, Math.round(X(c.x + c.w)) - x, Math.round(Y(c.y + c.h)) - y);
    }
    fillSurface(ctx, s.paving, ox, oy, scale);
  }

  if (grid) {
    ctx.strokeStyle = 'rgba(255,255,255,.22)'; ctx.lineWidth = 1; ctx.beginPath();
    for (let x = 1; x < field.w; x++) { ctx.moveTo(X(x), Y(0)); ctx.lineTo(X(x), Y(field.h)); }
    for (let y = 1; y < field.h; y++) { ctx.moveTo(X(0), Y(y)); ctx.lineTo(X(field.w), Y(y)); }
    ctx.stroke();
  }

  for (const item of [...s.items].sort((a, b) => layer(a) - layer(b))) {
    const x = X(item.x), y = Y(item.y), w = item.w * scale, h = item.h * scale;
    if (isBuilding(item)) building(ctx, scale, item, s.items, x, y, w, h);
    else if (item.kind === 'car') car(ctx, x, y, w, h);
    else if (isPlant(item)) plant(ctx, scale, item, x + w / 2, y + h / 2, Math.min(w, h) / 2);
  }
  for (const b of s.items.filter(isBuilding)) pill(ctx, KIND_NAMES[b.kind], X(b.x + b.w / 2), Y(b.y + b.h / 2));
}

/** Крыша: четыре (дом) или два (гараж) ската, свет сверху-слева */
function building(ctx: Ctx, scale: number, item: Item, items: Item[], x: number, y: number, w: number, h: number) {
  const d = 0.5 * scale;
  ctx.fillStyle = 'rgba(0,0,0,.28)';
  poly(ctx, [[x + w, y], [x + w + d, y + d], [x + w + d, y + h + d], [x + d, y + h + d], [x, y + h], [x + w, y + h]]); ctx.fill();

  const house = item.kind === 'house';
  const base = house ? '#a2503c' : '#59626b';
  const front = frontSide(item, items);
  const slope = (pts: number[][], tone: number, alongX: boolean, step: number) => {
    poly(ctx, pts); ctx.fillStyle = shade(base, tone); ctx.fill();
    ctx.save(); ctx.clip();
    ctx.strokeStyle = house ? 'rgba(0,0,0,.2)' : 'rgba(255,255,255,.14)'; ctx.lineWidth = 1.2; ctx.beginPath();
    const s = Math.max(5, step * scale);
    if (alongX) for (let v = y + s; v < y + h; v += s) { ctx.moveTo(x, v); ctx.lineTo(x + w, v); }
    else for (let v = x + s; v < x + w; v += s) { ctx.moveTo(v, y); ctx.lineTo(v, y + h); }
    ctx.stroke(); ctx.restore();
  };
  ctx.strokeStyle = 'rgba(255,255,255,.45)'; ctx.lineWidth = 2;
  if (house) {
    const wide = w >= h, k = Math.min(w, h) / 2;
    const a = wide ? [x + k, y + h / 2] : [x + w / 2, y + k];
    const b = wide ? [x + w - k, y + h / 2] : [x + w / 2, y + h - k];
    const [tl, tr, br, bl] = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
    slope(wide ? [tl, tr, b, a] : [tl, tr, a], 22, true, 0.3);
    slope(wide ? [tr, br, b] : [tr, br, b, a], -18, false, 0.3);
    slope(wide ? [br, bl, a, b] : [br, bl, b], -28, true, 0.3);
    slope(wide ? [bl, tl, a] : [bl, tl, a, b], 8, false, 0.3);
    ctx.beginPath();
    for (const [c, p] of [[tl, a], [bl, a], [tr, wide ? b : a], [br, b]]) { ctx.moveTo(c[0], c[1]); ctx.lineTo(p[0], p[1]); }
    ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
    const cs = 0.5 * scale, cx = x + w * 0.68, cy = y + h * 0.3;
    ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.fillRect(cx + cs * 0.3, cy + cs * 0.3, cs, cs);
    ctx.fillStyle = '#7d3f30'; ctx.fillRect(cx, cy, cs, cs);
    ctx.fillStyle = '#2a2f34'; ctx.fillRect(cx + cs * 0.25, cy + cs * 0.25, cs / 2, cs / 2);
  } else {
    const vertical = front.side === 'top' || front.side === 'bottom'; // конёк идёт к воротам
    if (vertical) {
      slope([[x, y], [x + w / 2, y], [x + w / 2, y + h], [x, y + h]], 18, true, 0.45);
      slope([[x + w / 2, y], [x + w, y], [x + w, y + h], [x + w / 2, y + h]], -14, true, 0.45);
    } else {
      slope([[x, y], [x + w, y], [x + w, y + h / 2], [x, y + h / 2]], 18, false, 0.45);
      slope([[x, y + h / 2], [x + w, y + h / 2], [x + w, y + h], [x, y + h]], -14, false, 0.45);
    }
    ctx.beginPath();
    if (vertical) { ctx.moveTo(x + w / 2, y); ctx.lineTo(x + w / 2, y + h); } else { ctx.moveTo(x, y + h / 2); ctx.lineTo(x + w, y + h / 2); }
    ctx.stroke();
  }
  // козырёк у входа / ворота
  const along = front.along * scale, len = (house ? 1.2 : Math.min(3, (front.side === 'top' || front.side === 'bottom' ? item.w : item.h) * 0.8)) * scale, t = Math.max(3, 0.16 * scale);
  ctx.fillStyle = house ? '#e8d9b8' : '#cfd4da';
  const g = house ? along : ((front.side === 'top' || front.side === 'bottom' ? w : h) / 2);
  if (front.side === 'bottom') ctx.fillRect(x + g - len / 2, y + h - t / 2, len, t);
  else if (front.side === 'top') ctx.fillRect(x + g - len / 2, y - t / 2, len, t);
  else if (front.side === 'right') ctx.fillRect(x + w - t / 2, y + g - len / 2, t, len);
  else ctx.fillRect(x - t / 2, y + g - len / 2, t, len);
}

function plant(ctx: Ctx, scale: number, item: Item, cx: number, cy: number, r: number) {
  const tree = item.kind === 'tree';
  const d = (tree ? 0.55 : 0.2) * scale;
  const sh = ctx.createRadialGradient(cx + d, cy + d, r * 0.2, cx + d, cy + d, r * 1.1);
  sh.addColorStop(0, 'rgba(0,0,0,.4)'); sh.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = sh; ctx.beginPath(); ctx.arc(cx + d, cy + d, r * 1.1, 0, Math.PI * 2); ctx.fill();
  const greens = tree ? ['#3f6b2a', '#4d7d31', '#5d9139'] : ['#4e7a2e', '#639338', '#7aab47'];
  const blob = (dx: number, dy: number, br: number, color: string) => {
    const g = ctx.createRadialGradient(cx + dx - br * 0.35, cy + dy - br * 0.35, br * 0.1, cx + dx, cy + dy, br);
    g.addColorStop(0, shade(color, 45)); g.addColorStop(1, color);
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx + dx, cy + dy, br, 0, Math.PI * 2); ctx.fill();
  };
  const n = tree ? 7 : 5;
  for (let i = 0; i < n; i++) {
    const a = ((i + item.id * 0.37) / n) * Math.PI * 2;
    blob(Math.cos(a) * r * 0.5, Math.sin(a) * r * 0.5, r * 0.5, greens[i % 2]);
  }
  blob(0, 0, r * 0.62, greens[2]);
}

/** Большой внедорожник сверху: капот смотрит вниз. Без эмблем и названий марок. */
function car(ctx: Ctx, x: number, y: number, w: number, h: number) {
  ctx.save();
  ctx.translate(x + w / 2, y + h / 2);
  if (w > h) { ctx.rotate(-Math.PI / 2); [w, h] = [h, w]; }
  const box = (bx: number, by: number, bw: number, bh: number, r: number, color: string) => { ctx.fillStyle = color; ctx.beginPath(); ctx.roundRect(bx * w, by * h, bw * w, bh * h, r * w); ctx.fill(); };
  const shape = (pts: number[][], color: string) => { poly(ctx, pts.map(([px, py]) => [px * w, py * h])); ctx.fillStyle = color; ctx.fill(); };

  box(-0.4, -0.43, 0.97, 0.96, 0.16, 'rgba(0,0,0,.32)');
  // колёса и арки
  for (const wy of [-0.37, 0.21]) for (const wx of [-0.52, 0.39]) box(wx, wy, 0.13, 0.17, 0.04, '#17191b');
  box(-0.47, -0.49, 0.94, 0.98, 0.13, '#eceeeb');
  for (const wy of [-0.375, 0.205]) for (const wx of [-0.485, 0.415]) box(wx, wy, 0.07, 0.18, 0.03, '#2b2f33');
  // зеркала
  box(-0.57, 0.1, 0.11, 0.05, 0.03, '#1f2327'); box(0.46, 0.1, 0.11, 0.05, 0.03, '#1f2327');
  // капот: крышка с рёбрами
  box(-0.39, 0.17, 0.78, 0.29, 0.07, '#f7f8f6');
  ctx.strokeStyle = 'rgba(0,0,0,.18)'; ctx.lineWidth = 1; ctx.beginPath();
  for (const lx of [-0.24, 0.24]) { ctx.moveTo(lx * w, 0.19 * h); ctx.lineTo(lx * 0.92 * w, 0.44 * h); }
  ctx.stroke();
  // стёкла и чёрная «парящая» крыша
  shape([[-0.4, 0.17], [0.4, 0.17], [0.34, 0.075], [-0.34, 0.075]], '#27333d');
  box(-0.4, -0.45, 0.8, 0.53, 0.07, '#27333d');
  box(-0.34, -0.405, 0.68, 0.475, 0.08, '#14171a');
  box(-0.26, -0.13, 0.52, 0.14, 0.05, '#2c3a46'); // люк
  box(-0.32, -0.39, 0.028, 0.44, 0.01, '#aab0b6'); box(0.292, -0.39, 0.028, 0.44, 0.01, '#aab0b6'); // рейлинги
  // решётка, фары и вертикальные задние фонари
  box(-0.22, 0.462, 0.44, 0.022, 0.01, '#1b1f23');
  box(-0.42, 0.458, 0.17, 0.02, 0.01, '#fff7d6'); box(0.25, 0.458, 0.17, 0.02, 0.01, '#fff7d6');
  box(-0.445, -0.485, 0.07, 0.06, 0.02, '#c8402f'); box(0.375, -0.485, 0.07, 0.06, 0.02, '#c8402f');
  ctx.restore();
}

/* ---------- выделение ---------- */
export type Handle = { id: string; x: number; y: number };
export function handlesOf(cam: Camera, item: Item): Handle[] {
  if (item.kind === 'car') return [];
  const x0 = cam.ox + item.x * cam.scale, y0 = cam.oy + item.y * cam.scale, w = item.w * cam.scale, h = item.h * cam.scale;
  const corners = [['nw', 0, 0], ['ne', 1, 0], ['se', 1, 1], ['sw', 0, 1]];
  const sides = isPlant(item) ? [] : [['n', 0.5, 0], ['e', 1, 0.5], ['s', 0.5, 1], ['w', 0, 0.5]];
  return [...corners, ...sides].map(([id, fx, fy]) => ({ id: id as string, x: x0 + (fx as number) * w, y: y0 + (fy as number) * h }));
}

export function drawSelection(ctx: Ctx, cam: Camera, item: Item, fmt: (n: number) => string) {
  const x = cam.ox + item.x * cam.scale, y = cam.oy + item.y * cam.scale, w = item.w * cam.scale, h = item.h * cam.scale;
  ctx.lineWidth = 3; ctx.strokeStyle = '#1e2226'; ctx.strokeRect(x, y, w, h);
  ctx.lineWidth = 2; ctx.strokeStyle = '#f29a2e'; ctx.setLineDash([7, 5]); ctx.strokeRect(x, y, w, h); ctx.setLineDash([]);
  for (const p of handlesOf(cam, item)) {
    ctx.fillStyle = '#fff'; ctx.strokeStyle = '#f29a2e'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(p.x, p.y, 6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }
  pill(ctx, `${fmt(item.w)} м`, x + w / 2, y - 18, false);
  pill(ctx, `${fmt(item.h)} м`, x + w + 34, y + h / 2, false);
}
