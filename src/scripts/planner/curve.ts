// Изогнутые дорожки: плавная линия через опорные точки (сплайн Катмулла–Рома), длина, расстояние, упрощение рисунка от руки.
export type Pt = [number, number];

const dist = (a: Pt, b: Pt) => Math.hypot(b[0] - a[0], b[1] - a[1]);

/** Точки участка i (от pts[i] до следующей), не включая конечную */
export function segment(pts: Pt[], closed: boolean, i: number, step = 0.12): Pt[] {
  const n = pts.length;
  const get = (k: number): Pt => {
    if (closed) return pts[((k % n) + n) % n];
    // за концами продолжаем прямо, чтобы кривая не заворачивала
    if (k < 0) return [2 * pts[0][0] - pts[1][0], 2 * pts[0][1] - pts[1][1]];
    if (k >= n) return [2 * pts[n - 1][0] - pts[n - 2][0], 2 * pts[n - 1][1] - pts[n - 2][1]];
    return pts[k];
  };
  const p = [get(i - 1), get(i), get(i + 1), get(i + 2)];
  // «центростремительный» шаг параметра: без петель и острых клювов у неравномерных точек
  const t = [0];
  for (let k = 1; k < 4; k++) t.push(t[k - 1] + Math.max(1e-3, Math.sqrt(dist(p[k - 1], p[k]))));
  const count = Math.max(2, Math.ceil(dist(p[1], p[2]) / step));
  const mix = (a: Pt, b: Pt, ta: number, tb: number, x: number): Pt => {
    const u = (x - ta) / (tb - ta);
    return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
  };
  return Array.from({ length: count }, (_, k) => {
    const x = t[1] + ((t[2] - t[1]) * k) / count;
    const a1 = mix(p[0], p[1], t[0], t[1], x), a2 = mix(p[1], p[2], t[1], t[2], x), a3 = mix(p[2], p[3], t[2], t[3], x);
    return mix(mix(a1, a2, t[0], t[2], x), mix(a2, a3, t[1], t[3], x), t[1], t[2], x);
  });
}

export const segmentCount = (pts: Pt[], closed: boolean) => (closed ? pts.length : pts.length - 1);

/** Вся линия. У замкнутой последняя точка не повторяет первую. */
export function spline(pts: Pt[], closed = false, step = 0.12): Pt[] {
  if (pts.length < 3) return pts.slice();
  const out = Array.from({ length: segmentCount(pts, closed) }, (_, i) => segment(pts, closed, i, step)).flat();
  if (!closed) out.push(pts[pts.length - 1]);
  return out;
}

export function lineLength(line: Pt[], closed = false) {
  let s = 0;
  for (let i = 1; i < line.length; i++) s += dist(line[i - 1], line[i]);
  return closed && line.length > 2 ? s + dist(line[line.length - 1], line[0]) : s;
}

/** Расстояние от точки до линии */
export function distanceTo(line: Pt[], x: number, y: number, closed = false) {
  let best = Infinity;
  const n = closed ? line.length : line.length - 1;
  for (let i = 0; i < n; i++) {
    const [ax, ay] = line[i], [bx, by] = line[(i + 1) % line.length];
    const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
    const u = len ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len)) : 0;
    best = Math.min(best, Math.hypot(x - ax - dx * u, y - ay - dy * u));
  }
  return best;
}

/** Из сотен точек рисунка от руки оставляет опорные (Рамер — Дуглас — Пекер) */
export function simplify(line: Pt[], tolerance: number): Pt[] {
  if (line.length < 3) return line.slice();
  const [a, b] = [line[0], line[line.length - 1]];
  let worst = 0, at = 0;
  for (let i = 1; i < line.length - 1; i++) {
    const d = distanceTo([a, b], line[i][0], line[i][1]);
    if (d > worst) { worst = d; at = i; }
  }
  if (worst <= tolerance) return [a, b];
  return [...simplify(line.slice(0, at + 1), tolerance).slice(0, -1), ...simplify(line.slice(at), tolerance)];
}

/** Рисунок от руки → опорные точки дорожки; замкнутая, если конец вернулся к началу */
export function fromStroke(stroke: Pt[]) {
  const total = lineLength(stroke);
  if (total < 1) return null;
  // у «кольца» концы сходятся, и упрощать его надо по половинам
  const closed = total > 4 && dist(stroke[0], stroke[stroke.length - 1]) < 1;
  const half = Math.floor(stroke.length / 2);
  let tolerance = 0.12, pts: Pt[];
  do {
    pts = [...simplify(stroke.slice(0, half + 1), tolerance).slice(0, -1), ...simplify(stroke.slice(half), tolerance)];
    // слишком близкие опорные точки дают дрожащий край
    pts = pts.filter((p, i) => i === 0 || i === pts.length - 1 || dist(p, pts[i - 1]) >= 0.45);
    tolerance *= 1.4;
  } while (pts.length > 40);
  if (closed && pts.length > 3) pts.pop();
  return pts.length < 2 ? null : { pts, closed: closed && pts.length >= 3 };
}
