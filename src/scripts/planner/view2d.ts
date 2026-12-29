// Вид сверху: участок, плитка, бордюры, постройки, растения, забор и выделение с ручками.
import type { Region } from './geometry';
import { KIND_NAMES, fenceRuns, frontSide, isBuilding, isPlant, layer, type Item, type Project, type Side } from './model';
import { flowerBed, plantSprite } from './sprites';
import { concreteSurface, fillSurface, grassSurface, roofSurface, woodSurface, type Surface } from './textures';

/** экран = (ox, oy) + метры × scale */
export type Camera = { scale: number; ox: number; oy: number };
export type Curb = { color: string; width: number; height: number };
/** pavingAt(ppm) — фактура покрытия под нужную чёткость; relief — только для 3D */
export type Scene = { field: Project['field']; items: Item[]; region: Region; pavingAt: (ppm: number) => Surface; relief: Surface; curb: Curb | null; fence: boolean };
type Ctx = CanvasRenderingContext2D;

const poly = (ctx: Ctx, pts: number[][]) => { ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); };
/** Тень с мягкими краями (shadowBlur не зависит от масштаба canvas, поэтому считаем от метра) */
const softShadow = (ctx: Ctx, scale: number, height: number) => {
  const k = ctx.getTransform().a;
  ctx.shadowColor = 'rgba(10,18,6,.42)'; ctx.shadowBlur = height * scale * 0.45 * k;
  ctx.shadowOffsetX = height * scale * 0.55 * k; ctx.shadowOffsetY = height * scale * 0.45 * k;
};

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
  const plot = () => { ctx.beginPath(); ctx.rect(X(0), Y(0), field.w * scale, field.h * scale); };

  const back = ctx.createLinearGradient(0, 0, 0, height);
  back.addColorStop(0, '#323940'); back.addColorStop(1, '#20252a');
  ctx.fillStyle = back; ctx.fillRect(0, 0, width, height);
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 36; ctx.shadowOffsetY = 14;
  ctx.fillStyle = '#5c8a35'; plot(); ctx.fill();
  ctx.restore();
  plot(); fillSurface(ctx, grassSurface(), ox, oy, scale);
  // полосы после газонокосилки
  for (let x = 0, i = 0; x < field.w; x += 1.3, i++) {
    ctx.fillStyle = i % 2 ? 'rgba(0,20,0,.07)' : 'rgba(235,255,190,.08)';
    ctx.fillRect(X(x), Y(0), Math.min(1.3, field.w - x) * scale, field.h * scale);
  }

  // Бордюры рисуются до плитки: всё, что заезжает внутрь мощения, она закроет
  if (curb && region.edges.length) {
    const t = Math.max(3, curb.width * scale);
    const boxes = region.edges.map((e) => {
      const x = X(e.x1) - (e.nx < 0 ? t : e.nx ? 0 : t), y = Y(e.y1) - (e.ny < 0 ? t : e.ny ? 0 : t);
      return { e, x, y, w: e.nx ? t : (e.x2 - e.x1) * scale + 2 * t, h: e.ny ? t : (e.y2 - e.y1) * scale + 2 * t };
    });
    ctx.fillStyle = 'rgba(10,18,6,.34)';
    for (const b of boxes) ctx.fillRect(b.x + t * 0.45, b.y + t * 0.45, b.w, b.h);
    for (const b of boxes) { ctx.beginPath(); ctx.rect(b.x, b.y, b.w, b.h); fillSurface(ctx, concreteSurface(curb.color), ox, oy, scale); }
    for (const { e, x, y, w, h } of boxes) {
      const g = e.nx ? ctx.createLinearGradient(x, 0, x + w, 0) : ctx.createLinearGradient(0, y, 0, y + h);
      g.addColorStop(0, 'rgba(255,255,255,.45)'); g.addColorStop(0.45, 'rgba(255,255,255,.12)'); g.addColorStop(1, 'rgba(0,0,0,.34)');
      ctx.fillStyle = g; ctx.fillRect(x, y, w, h);
      ctx.fillStyle = 'rgba(0,0,0,.42)'; // стыки через каждый метр
      if (e.nx) for (let m = Math.ceil(e.y1); m < e.y2; m++) ctx.fillRect(x, Y(m), w, 1.2);
      else for (let m = Math.ceil(e.x1); m < e.x2; m++) ctx.fillRect(X(m), y, 1.2, h);
    }
  }

  if (region.cells.length) {
    const paved = () => {
      ctx.beginPath();
      for (const c of region.cells) {
        const x = Math.round(X(c.x)), y = Math.round(Y(c.y));
        ctx.rect(x, y, Math.round(X(c.x + c.w)) - x, Math.round(Y(c.y + c.h)) - y);
      }
    };
    // чёткость фактуры по реальному размеру метра на экране
    const need = scale * ctx.getTransform().a;
    paved(); fillSurface(ctx, s.pavingAt(need <= 90 ? 90 : need <= 170 ? 160 : 256), ox, oy, scale);
    // затенение у краёв — покрытие выглядит объёмным
    ctx.save(); paved(); ctx.clip();
    const d = 0.28 * scale;
    for (const e of region.edges) {
      const x = X(e.x1), y = Y(e.y1);
      const g = ctx.createLinearGradient(x, y, x - e.nx * d, y - e.ny * d);
      g.addColorStop(0, 'rgba(20,16,8,.34)'); g.addColorStop(1, 'rgba(20,16,8,0)');
      ctx.fillStyle = g;
      if (e.nx) ctx.fillRect(Math.min(x, x - e.nx * d), y, d, (e.y2 - e.y1) * scale);
      else ctx.fillRect(x, Math.min(y, y - e.ny * d), (e.x2 - e.x1) * scale, d);
    }
    ctx.restore();
  }

  if (grid) {
    ctx.strokeStyle = 'rgba(255,255,255,.25)'; ctx.lineWidth = 1; ctx.beginPath();
    for (let x = 1; x < field.w; x++) { ctx.moveTo(X(x), Y(0)); ctx.lineTo(X(x), Y(field.h)); }
    for (let y = 1; y < field.h; y++) { ctx.moveTo(X(0), Y(y)); ctx.lineTo(X(field.w), Y(y)); }
    ctx.stroke();
  }

  const sorted = [...s.items].sort((a, b) => layer(a) - layer(b));
  for (const item of sorted.filter((i) => !isPlant(i))) {
    const x = X(item.x), y = Y(item.y), w = item.w * scale, h = item.h * scale;
    if (isBuilding(item)) building(ctx, cam, item, s.items, x, y, w, h);
    else if (item.kind === 'car') car(ctx, scale, x, y, w, h);
    else if (item.kind === 'flowers') ctx.drawImage(flowerBed(item.w, item.h, item.id), x, y, w, h);
  }
  if (s.fence) fence(ctx, cam, s);
  for (const item of sorted.filter(isPlant)) {
    const r = (Math.min(item.w, item.h) / 2) * scale, cx = X(item.x + item.w / 2), cy = Y(item.y + item.h / 2);
    const sprite = plantSprite(item.kind as 'tree' | 'bush' | 'thuja', item.id);
    const d = (item.kind === 'tree' ? 0.8 : item.kind === 'thuja' ? 0.55 : 0.22) * scale;
    ctx.drawImage(sprite.shadow, cx - r + d, cy - r + d * 0.8, r * 2.1, r * 2.1);
    ctx.drawImage(sprite.image, cx - r * 1.05, cy - r * 1.05, r * 2.1, r * 2.1);
  }

  // солнце сверху-слева
  const reach = Math.max(field.w, field.h) * scale;
  const sun = ctx.createRadialGradient(X(0), Y(0), 0, X(0), Y(0), reach * 1.45);
  sun.addColorStop(0, 'rgba(255,226,150,.2)'); sun.addColorStop(0.55, 'rgba(255,240,200,0)'); sun.addColorStop(1, 'rgba(20,30,60,.16)');
  ctx.save(); plot(); ctx.clip(); ctx.globalCompositeOperation = 'soft-light'; ctx.fillStyle = sun; ctx.fill(); ctx.globalCompositeOperation = 'source-over'; ctx.restore();

  for (const b of s.items.filter(isBuilding)) pill(ctx, KIND_NAMES[b.kind], X(b.x + b.w / 2), Y(b.y + b.h / 2));
}

/** Забор: деревянные пролёты, столбы, каменные тумбы у проёмов */
function fence(ctx: Ctx, cam: Camera, s: Scene) {
  const { scale, ox, oy } = cam, { field } = s;
  const t = Math.max(3, 0.09 * scale), post = Math.max(4, 0.16 * scale);
  for (const { side, runs } of fenceRuns(s.items, field)) {
    const point = (a: number): [number, number] => side === 'top' ? [ox + a * scale, oy] : side === 'bottom' ? [ox + a * scale, oy + field.h * scale]
      : side === 'left' ? [ox, oy + a * scale] : [ox + field.w * scale, oy + a * scale];
    for (const [a, b] of runs) {
      const [x1, y1] = point(a), [x2, y2] = point(b);
      ctx.save();
      softShadow(ctx, scale, 0.6);
      ctx.beginPath(); ctx.rect(x1 - (y1 === y2 ? 0 : t / 2), y1 - (y1 === y2 ? t / 2 : 0), y1 === y2 ? x2 - x1 : t, y1 === y2 ? t : y2 - y1);
      ctx.fillStyle = '#8a5f3a'; ctx.fill();
      ctx.restore();
      fillSurface(ctx, woodSurface('#9a6b42'), ox, oy, scale);
      const n = Math.max(1, Math.round((b - a) / 2.2));
      for (let i = 0; i <= n; i++) {
        const [px, py] = point(a + ((b - a) * i) / n);
        const gate = (i === 0 && a > 0.01) || (i === n && Math.abs(b - (side === 'top' || side === 'bottom' ? field.w : field.h)) > 0.01);
        const size = gate ? post * 2 : post;
        ctx.fillStyle = gate ? '#b7aea0' : '#2e333a';
        ctx.fillRect(px - size / 2, py - size / 2, size, size);
        ctx.fillStyle = gate ? '#d9d2c5' : '#4b525a';
        ctx.fillRect(px - size / 3, py - size / 3, size / 1.5, size / 1.5);
      }
    }
  }
}

const AXIS: Record<Side, [number, number]> = { bottom: [0, 1], top: [0, -1], right: [1, 0], left: [-1, 0] };

/** Крыша: четыре (дом) или два (гараж) ската с черепицей, свет сверху-слева */
function building(ctx: Ctx, cam: Camera, item: Item, items: Item[], x: number, y: number, w: number, h: number) {
  const { scale, ox, oy } = cam;
  const house = item.kind === 'house';
  const front = frontSide(item, items);
  const horizontal = front.side === 'top' || front.side === 'bottom';
  const [nx, ny] = AXIS[front.side];
  const wall = horizontal ? w : h;
  const along = (house ? Math.min(Math.max(front.along * scale, 0.9 * scale), wall - 0.9 * scale) : wall / 2);
  // точка на передней стене: a — вдоль стены, out — наружу
  const at = (a: number, out: number): [number, number] => horizontal ? [x + a, (ny > 0 ? y + h : y) + ny * out] : [(nx > 0 ? x + w : x) + nx * out, y + a];
  const rect = (a0: number, a1: number, o0: number, o1: number) => {
    const [ax, ay] = at(a0, o0), [bx, by] = at(a1, o1);
    ctx.beginPath(); ctx.rect(Math.min(ax, bx), Math.min(ay, by), Math.abs(bx - ax), Math.abs(by - ay));
  };

  // крыльцо у дома / отмостка перед воротами
  if (house) {
    for (const [out, tone] of [[1.05, '#8f887c'], [0.8, '#bdb6a8']] as [number, string][]) {
      ctx.save(); softShadow(ctx, scale, 0.18); rect(along - 0.85 * scale, along + 0.85 * scale, -2, out * scale); ctx.fillStyle = tone; ctx.fill(); ctx.restore();
    }
  }
  ctx.save(); softShadow(ctx, scale, 1.3); ctx.fillStyle = '#39404a'; ctx.fillRect(x, y, w, h); ctx.restore();

  const roof = roofSurface(house ? '#434b55' : '#4b535c');
  // angle — поворот рядов черепицы вдоль карниза
  const slope = (pts: number[][], light: number, angle: number) => {
    poly(ctx, pts);
    fillSurface(ctx, roof, ox, oy, scale, angle);
    ctx.fillStyle = light > 0 ? `rgba(255,244,214,${light})` : `rgba(6,10,20,${-light})`;
    ctx.fill();
  };
  const ridge = (lines: number[][][]) => {
    ctx.lineCap = 'round';
    for (const [color, wide, dy] of [['rgba(0,0,0,.45)', 0.17, 0.05], ['#2c323a', 0.15, 0], ['rgba(255,255,255,.3)', 0.045, -0.02]] as [string, number, number][]) {
      ctx.strokeStyle = color; ctx.lineWidth = Math.max(1, wide * scale); ctx.beginPath();
      for (const [a, b] of lines) { ctx.moveTo(a[0] + dy * scale, a[1] + dy * scale); ctx.lineTo(b[0] + dy * scale, b[1] + dy * scale); }
      ctx.stroke();
    }
  };
  if (house) {
    const wide = w >= h, k = Math.min(w, h) / 2;
    const a = wide ? [x + k, y + h / 2] : [x + w / 2, y + k];
    const b = wide ? [x + w - k, y + h / 2] : [x + w / 2, y + h - k];
    const [tl, tr, br, bl] = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
    slope(wide ? [tl, tr, b, a] : [tl, tr, a], 0.2, 180);
    slope(wide ? [tr, br, b] : [tr, br, b, a], -0.22, 270);
    slope(wide ? [br, bl, a, b] : [br, bl, b], -0.32, 0);
    slope(wide ? [bl, tl, a] : [bl, tl, a, b], 0.08, 90);
    ridge([[tl, a], [bl, a], [tr, wide ? b : a], [br, b], [a, b]]);
    // мансардное окно и труба
    const sw = 0.9 * scale, sh = 0.62 * scale, sx = x + w * 0.3 - sw / 2, sy = y + h * 0.2 - sh / 2;
    ctx.fillStyle = '#c9d0d8'; ctx.fillRect(sx - 2, sy - 2, sw + 4, sh + 4);
    const glass = ctx.createLinearGradient(sx, sy, sx + sw, sy + sh);
    glass.addColorStop(0, '#bfe0f5'); glass.addColorStop(0.5, '#4f7390'); glass.addColorStop(1, '#2c4256');
    ctx.fillStyle = glass; ctx.fillRect(sx, sy, sw, sh);
    const cs = 0.55 * scale, cx = x + w * 0.68, cy = y + h * 0.28;
    ctx.save(); softShadow(ctx, scale, 0.7); ctx.fillStyle = '#8a4a38'; ctx.fillRect(cx, cy, cs, cs); ctx.restore();
    ctx.fillStyle = '#b9b2a4'; ctx.fillRect(cx - 2, cy - 2, cs + 4, cs * 0.18);
    ctx.fillStyle = '#1d2024'; ctx.fillRect(cx + cs * 0.25, cy + cs * 0.3, cs / 2, cs / 2);
  } else {
    if (horizontal) {
      slope([[x, y], [x + w / 2, y], [x + w / 2, y + h], [x, y + h]], 0.16, 90);
      slope([[x + w / 2, y], [x + w, y], [x + w, y + h], [x + w / 2, y + h]], -0.24, 270);
      ridge([[[x + w / 2, y], [x + w / 2, y + h]]]);
    } else {
      slope([[x, y], [x + w, y], [x + w, y + h / 2], [x, y + h / 2]], 0.16, 180);
      slope([[x, y + h / 2], [x + w, y + h / 2], [x + w, y + h], [x, y + h]], -0.24, 0);
      ridge([[[x, y + h / 2], [x + w, y + h / 2]]]);
    }
  }
  // водосток по краю
  ctx.strokeStyle = '#e9ecef'; ctx.lineWidth = Math.max(1.5, 0.07 * scale); ctx.strokeRect(x, y, w, h);
  // козырёк над входом / ворота
  if (house) {
    ctx.save(); softShadow(ctx, scale, 0.35); rect(along - 0.75 * scale, along + 0.75 * scale, 0, 0.5 * scale); ctx.fillStyle = '#59616b'; ctx.fill(); ctx.restore();
  } else {
    const len = Math.min(3, ((horizontal ? item.w : item.h) - 0.6)) * scale;
    rect(along - len / 2, along + len / 2, -1, 0.14 * scale); ctx.fillStyle = '#dfe3e7'; ctx.fill();
  }
}

/** Большой внедорожник сверху: капот смотрит вниз. Без эмблем и названий марок. */
function car(ctx: Ctx, scale: number, x: number, y: number, w: number, h: number) {
  ctx.save();
  ctx.translate(x + w / 2, y + h / 2);
  if (w > h) { ctx.rotate(-Math.PI / 2); [w, h] = [h, w]; }
  const path = (bx: number, by: number, bw: number, bh: number, r: number) => { ctx.beginPath(); ctx.roundRect(bx * w, by * h, bw * w, bh * h, r * w); };
  const box = (bx: number, by: number, bw: number, bh: number, r: number, color: string | CanvasGradient) => { path(bx, by, bw, bh, r); ctx.fillStyle = color; ctx.fill(); };
  const across = (stops: string[]) => { const g = ctx.createLinearGradient(-0.47 * w, 0, 0.47 * w, 0); stops.forEach((c, i) => g.addColorStop(i / (stops.length - 1), c)); return g; };
  const sky = (y0: number, y1: number) => { const g = ctx.createLinearGradient(-0.3 * w, y0 * h, 0.3 * w, y1 * h); g.addColorStop(0, '#9cc3df'); g.addColorStop(0.4, '#33495c'); g.addColorStop(1, '#16212b'); return g; };

  ctx.save(); softShadow(ctx, scale, 0.45); box(-0.46, -0.47, 0.92, 0.94, 0.15, '#c9ccc9'); ctx.restore();
  for (const wy of [-0.37, 0.21]) for (const wx of [-0.52, 0.39]) box(wx, wy, 0.13, 0.17, 0.04, '#17191b');
  box(-0.47, -0.49, 0.94, 0.98, 0.14, across(['#b9bdba', '#f4f6f3', '#ffffff', '#f4f6f3', '#b9bdba']));
  for (const wy of [-0.375, 0.205]) for (const wx of [-0.485, 0.415]) box(wx, wy, 0.07, 0.18, 0.03, '#2b2f33');
  box(-0.58, 0.1, 0.12, 0.05, 0.03, '#1f2327'); box(0.46, 0.1, 0.12, 0.05, 0.03, '#1f2327');
  box(-0.39, 0.175, 0.78, 0.285, 0.08, across(['#dfe2df', '#ffffff', '#f7f9f6', '#ffffff', '#dfe2df']));
  ctx.strokeStyle = 'rgba(0,0,0,.16)'; ctx.lineWidth = 1; ctx.beginPath();
  for (const lx of [-0.24, 0.24]) { ctx.moveTo(lx * w, 0.19 * h); ctx.lineTo(lx * 0.92 * w, 0.44 * h); }
  ctx.stroke();
  poly(ctx, [[-0.4 * w, 0.175 * h], [0.4 * w, 0.175 * h], [0.34 * w, 0.075 * h], [-0.34 * w, 0.075 * h]]); ctx.fillStyle = sky(0.07, 0.19); ctx.fill();
  box(-0.4, -0.45, 0.8, 0.53, 0.07, sky(-0.45, 0.1));
  box(-0.34, -0.405, 0.68, 0.475, 0.09, across(['#0d0f12', '#2a3038', '#15181c', '#0d0f12']));
  box(-0.26, -0.13, 0.52, 0.14, 0.05, sky(-0.13, 0.05));
  box(-0.32, -0.39, 0.028, 0.44, 0.01, '#c3c8cd'); box(0.292, -0.39, 0.028, 0.44, 0.01, '#c3c8cd');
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
