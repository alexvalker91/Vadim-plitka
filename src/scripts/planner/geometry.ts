// Геометрия участка (метры). Площадки и дорожки — многоугольники под любым углом, они могут пересекаться:
// пересечения считаются один раз. Сложение и вычитание фигур — Clipper (целые миллиметры, поэтому без сбоев на общих краях).
import ClipperLib from 'clipper-lib';
import { spline, type Pt } from './curve';

export type Point = { x: number; y: number };
/** Прямоугольник x,y,w×h, повёрнутый на angle градусов вокруг своего центра */
export type Rect = { x: number; y: number; w: number; h: number; angle?: number };
/** Изогнутая дорожка: плавная линия через pts шириной w */
export type Strip = { pts: Pt[]; w: number; closed?: boolean };
export type Shape = Rect | Strip;
/** Отрезок бордюра; nx, ny — наружная нормаль (в какую сторону от плитки лежит борт) */
export type Edge = { x1: number; y1: number; x2: number; y2: number; nx: number; ny: number };
export type Poly = { outer: Point[]; holes: Point[][] };
export type Region = {
  polys: Poly[];
  /** непрерывные участки бордюра: каждый следующий отрезок начинается в конце предыдущего */
  chains: Edge[][];
  edges: Edge[];
  area: number;
  edgeLength: number;
  has: (x: number, y: number) => boolean;
};

export function corners(r: Rect): Point[] {
  const a = ((r.angle ?? 0) * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => {
    const dx = (sx * r.w) / 2, dy = (sy * r.h) / 2;
    return { x: cx + dx * cos - dy * sin, y: cy + dx * sin + dy * cos };
  });
}

/** Точка внутри прямоугольника с учётом поворота */
export function contains(r: Rect, x: number, y: number) {
  const a = (-(r.angle ?? 0) * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
  const dx = x - (r.x + r.w / 2), dy = y - (r.y + r.h / 2);
  return Math.abs(dx * cos - dy * sin) <= r.w / 2 && Math.abs(dx * sin + dy * cos) <= r.h / 2;
}

const SCALE = 1000;
type IntPath = { X: number; Y: number }[];
const toInt = (pts: Point[]): IntPath => pts.map((p) => ({ X: Math.round(p.x * SCALE), Y: Math.round(p.y * SCALE) }));
const fromInt = (path: IntPath): Point[] => path.map((p) => ({ x: p.X / SCALE, y: p.Y / SCALE }));

function boolean(type: number, subject: IntPath[], clip: IntPath[]) {
  const c = new ClipperLib.Clipper();
  c.AddPaths(subject, ClipperLib.PolyType.ptSubject, true);
  if (clip.length) c.AddPaths(clip, ClipperLib.PolyType.ptClip, true);
  const tree = new ClipperLib.PolyTree();
  c.Execute(type, tree, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
  return tree;
}

/** Внешние контуры с их вырезами; внутри выреза может лежать ещё один остров */
function polygons(node: any, out: Poly[] = []) {
  for (const child of node.Childs()) {
    out.push({ outer: fromInt(child.Contour()), holes: child.Childs().map((h: any) => fromInt(h.Contour())) });
    for (const hole of child.Childs()) polygons(hole, out);
  }
  return out;
}

const ringArea = (ring: Point[]) => Math.abs(ring.reduce((s, p, i) => { const q = ring[(i + 1) % ring.length]; return s + p.x * q.y - q.x * p.y; }, 0)) / 2;

/** Лента шириной w вдоль кривой. Где она пересекает сама себя (восьмёрка), площадь считается один раз. */
function strip({ pts, w, closed }: Strip): IntPath[] {
  const line = spline(pts, closed).map(([x, y]) => ({ x, y }));
  const offset = new ClipperLib.ClipperOffset(2, 0.008 * SCALE);
  offset.AddPath(toInt(line), ClipperLib.JoinType.jtRound, closed ? ClipperLib.EndType.etClosedLine : ClipperLib.EndType.etOpenButt);
  const out: IntPath[] = new ClipperLib.Paths();
  offset.Execute(out, (w / 2) * SCALE);
  // объединение с самим собой расставляет направления обхода у контуров и вырезов
  return ClipperLib.Clipper.PolyTreeToPaths(boolean(ClipperLib.ClipType.ctUnion, out, []));
}

/**
 * Мощёная часть = объединение paving (в границах участка) минус постройки и вырезы (клумбы).
 * Вдоль стен построек борт не ставится, вокруг вырезов — ставится.
 */
export function region(paving: Shape[], buildings: Rect[], holes: Rect[] = [], field?: { w: number; h: number }): Region {
  let subject = paving.flatMap((r) => ('pts' in r ? strip(r) : [toInt(corners(r))]));
  if (field && subject.length) {
    const tree = boolean(ClipperLib.ClipType.ctIntersection, subject, [toInt(corners({ x: 0, y: 0, ...field }))]);
    subject = ClipperLib.Clipper.PolyTreeToPaths(tree);
  }
  const cut = [...buildings, ...holes].map((r) => toInt(corners(r)));
  const polys = subject.length ? polygons(boolean(ClipperLib.ClipType.ctDifference, subject, cut)) : [];
  const rings = polys.flatMap((p) => [p.outer, ...p.holes]);
  // у изогнутых дорожек контуры длинные: сначала отсеиваем по высоте кольца
  const spans = rings.map((ring) => ring.reduce(([lo, hi], p) => [Math.min(lo, p.y), Math.max(hi, p.y)], [Infinity, -Infinity]));
  const has = (x: number, y: number) => {
    let inside = false;
    for (const [n, ring] of rings.entries())
      if (y >= spans[n][0] && y <= spans[n][1]) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const a = ring[i], b = ring[j];
        if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
      }
    return inside;
  };

  // Бордюр: весь контур плитки, кроме мест, где она примыкает к постройке
  const breaks = buildings.flatMap(corners);
  const chains: Edge[][] = [];
  for (const ring of rings) {
    const pieces: (Edge | null)[] = [];
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length];
      const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
      if (len < 0.002) return;
      // режем отрезок там, где на нём лежит угол постройки: дальше стена заканчивается
      const at = [0, 1, ...breaks.flatMap((p) => {
        const t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / (len * len);
        return t > 0.001 && t < 0.999 && Math.abs((p.x - a.x) * dy - (p.y - a.y) * dx) / len < 0.003 ? [t] : [];
      })].sort((m, n) => m - n);
      for (let k = 0; k < at.length - 1; k++) {
        const x1 = a.x + dx * at[k], y1 = a.y + dy * at[k], x2 = a.x + dx * at[k + 1], y2 = a.y + dy * at[k + 1];
        const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
        let nx = dy / len, ny = -dx / len;
        if (has(mx + nx * 0.004, my + ny * 0.004)) { nx = -nx; ny = -ny; }
        pieces.push(buildings.some((r) => contains(r, mx + nx * 0.02, my + ny * 0.02)) ? null : { x1, y1, x2, y2, nx, ny });
      }
    });
    // собираем непрерывные участки; начинаем после разрыва, чтобы участок не распался на два
    const gap = pieces.indexOf(null);
    const order = gap < 0 ? pieces : [...pieces.slice(gap), ...pieces.slice(0, gap)];
    let chain: Edge[] = [];
    for (const piece of order) {
      if (piece) chain.push(piece);
      else if (chain.length) { chains.push(chain); chain = []; }
    }
    if (chain.length) chains.push(chain);
  }
  const edges = chains.flat();
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const area = polys.reduce((s, p) => s + ringArea(p.outer) - p.holes.reduce((h, ring) => h + ringArea(ring), 0), 0);
  return { polys, chains, edges, area: r2(area), edgeLength: r2(edges.reduce((s, e) => s + Math.hypot(e.x2 - e.x1, e.y2 - e.y1), 0)), has };
}
