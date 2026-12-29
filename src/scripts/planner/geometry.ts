// Геометрия участка (метры). Площадки и дорожки — прямоугольники, они могут пересекаться
// (так получаются повороты и Г-образные формы): пересечения считаются один раз.
export type Rect = { x: number; y: number; w: number; h: number };
/** Отрезок бордюра; nx, ny — наружная нормаль (в какую сторону от плитки лежит борт) */
export type Edge = { x1: number; y1: number; x2: number; y2: number; nx: number; ny: number };
export type Region = { cells: Rect[]; area: number; edges: Edge[]; edgeLength: number };

const uniq = (v: number[]) => [...new Set(v.map((n) => Math.round(n * 1000) / 1000))].sort((a, b) => a - b);
const has = (r: Rect, x: number, y: number) => x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.h;

/**
 * Мощёная часть = объединение paving минус постройки и вырезы (клумбы).
 * Вдоль стен построек борт не ставится, вокруг вырезов — ставится.
 */
export function region(paving: Rect[], buildings: Rect[], holes: Rect[] = []): Region {
  const all = [...paving, ...buildings, ...holes];
  const xs = uniq(all.flatMap((r) => [r.x, r.x + r.w]));
  const ys = uniq(all.flatMap((r) => [r.y, r.y + r.h]));
  // 0 — пусто, 1 — плитка, 2 — постройка
  const grid = xs.slice(1).map((x1, i) => ys.slice(1).map((y1, j) => {
    const cx = (xs[i] + x1) / 2, cy = (ys[j] + y1) / 2;
    if (buildings.some((r) => has(r, cx, cy))) return 2;
    return !holes.some((r) => has(r, cx, cy)) && paving.some((r) => has(r, cx, cy)) ? 1 : 0;
  }));
  const cells: Rect[] = [];
  const edges: Edge[] = [];
  let area = 0;
  grid.forEach((col, i) => col.forEach((v, j) => {
    if (v !== 1) return;
    const x = xs[i], y = ys[j], w = xs[i + 1] - x, h = ys[j + 1] - y;
    cells.push({ x, y, w, h });
    area += w * h;
    const empty = (a: number, b: number) => (grid[a]?.[b] ?? 0) === 0;
    if (empty(i - 1, j)) edges.push({ x1: x, y1: y, x2: x, y2: y + h, nx: -1, ny: 0 });
    if (empty(i + 1, j)) edges.push({ x1: x + w, y1: y, x2: x + w, y2: y + h, nx: 1, ny: 0 });
    if (empty(i, j - 1)) edges.push({ x1: x, y1: y, x2: x + w, y2: y, nx: 0, ny: -1 });
    if (empty(i, j + 1)) edges.push({ x1: x, y1: y + h, x2: x + w, y2: y + h, nx: 0, ny: 1 });
  }));
  const r2 = (n: number) => Math.round(n * 100) / 100;
  return { cells, area: r2(area), edges, edgeLength: r2(edges.reduce((s, e) => s + Math.abs(e.x2 - e.x1) + Math.abs(e.y2 - e.y1), 0)) };
}
