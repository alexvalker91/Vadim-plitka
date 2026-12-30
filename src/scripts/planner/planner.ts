// Конструктор участка (/ukladka/konstruktor/): Alpine-компонент `planner`. Подключается только на этой странице.
import Alpine from 'alpinejs';
import { formatNumber, pluralize } from '../../lib/format';
import { contains, region, type Rect, type Region } from './geometry';
import * as M from './model';
import { distanceTo, fromStroke, spline, type Pt } from './curve';
import { estimate, type Line, type PlannerProduct } from './estimate';
import { patternsFor, pavingRelief, pavingSurface, swatch, type Pattern } from './textures';
import { drawScene, drawSelection, drawStroke, handlesOf, type Camera, type Scene } from './view2d';
import type { Shot, View3d } from './view3d';

const KEY = 'gb-planner-v2';
type Point = { x: number; y: number };
type Gesture =
  | { type: 'move'; id: number; dx: number; dy: number }
  | { type: 'resize'; id: number; handle: string; from: M.Item }
  | { type: 'rotate'; id: number; from: M.Item; grab: number }
  | { type: 'node'; id: number; index: number; start: Point; moved: boolean }
  | { type: 'draw'; stroke: Pt[] }
  | { type: 'pan'; start: Point; panX: number; panY: number; moved: boolean }
  | { type: 'pinch'; dist: number; mid: Point };

/** Готовые сочетания (цвета — colorSlug): показываются только те, что целиком есть в каталоге */
const COMBOS = [
  { name: 'Осень', model: 'Старый город', colors: ['korichnevyj', 'oranzhevyj'], shares: [50, 50], curb: 'bort-trotuarnyj-chernyj-grafit', pattern: 'rows' },
  { name: 'Классика', model: 'Старый город', colors: ['seryj', 'chernyj-grafit'], shares: [60, 40], curb: 'bort-trotuarnyj-chernyj-grafit', pattern: 'parquet' },
  { name: 'Триколор', model: 'Старый город', colors: ['seryj', 'belyj', 'chernyj-grafit'], shares: [20, 30, 50], curb: 'bort-trotuarnyj-chernyj-grafit', pattern: 'diagonal' },
  { name: 'Светлый двор', model: 'Старый город', colors: ['belyj', 'seryj'], shares: [30, 70], curb: 'bort-trotuarnyj-seryj', pattern: 'across' },
  { name: 'Кирпичный', model: 'Кирпичик 60 мм', colors: ['krasnyj', 'chernyj-grafit'], shares: [70, 30], curb: 'bort-trotuarnyj-chernyj-grafit', pattern: 'herringbone45' },
  { name: 'Парковка', model: 'Кирпичик 80 мм', colors: ['seryj', 'sinij'], shares: [80, 20], curb: 'bort-dorozhnyj-seryj', pattern: 'basket' },
];
type Combo = (typeof COMBOS)[number];
type Color = { key: string; name: string; hex: string; product: PlannerProduct | null };

const urls = new WeakMap<HTMLCanvasElement, string>();
const url = (s: { image: HTMLCanvasElement }) => {
  let u = urls.get(s.image);
  if (!u) urls.set(s.image, (u = s.image.toDataURL('image/jpeg', 0.86)));
  return u;
};

function planner(products: PlannerProduct[], terms: { palletDeposit: number }, info: { phone: string; site: string }) {
  const tiles = products.filter((p) => p.type === 'tile');
  const curbs = products.filter((p) => p.type === 'curb');
  const models = [...new Set(tiles.map((p) => p.model))];
  /** Все цвета, что есть в каталоге, — для любой формы */
  const allColors = [...new Map(tiles.map((p) => [p.colorSlug, { key: p.colorSlug, name: p.color, hex: p.colorHex }])).values()];
  const colorByKey = (key: string) => allColors.find((c) => c.key === key)!;
  const stock = (model: string, key: string) => tiles.find((p) => p.model === model && p.colorSlug === key) ?? null;

  // всё, что не должно быть реактивным
  let board: HTMLCanvasElement, stage: HTMLElement;
  let view3d: View3d | null = null, shown3d = '';
  let frame = 0, toastTimer = 0;
  const cam: Camera = { scale: 1, ox: 0, oy: 0 };
  let zoom = 1, panX = 0, panY = 0;
  const pointers = new Map<number, Point>();
  let gesture: Gesture | null = null;
  let history: string[] = [], at = 0;
  let tap = { index: -1, time: 0 }; // для двойного нажатия по точке кривой
  const STROKE_WIDTH = 1.2;
  let cache: { key: string; value: Region } | null = null;
  let editor: HTMLElement;

  const component = {
    ...M.demo(),
    selected: 0, tab: 'plot', view: '2d', night: false, full: false, busy: false, spinning: false,
    combos: COMBOS.filter((c) => models.includes(c.model) && c.colors.every((k) => stock(c.model, k))),
    canUndo: false, canRedo: false, toast: '', link: '', added: '', closeup: false, drawing: false, node: -1,
    models, curbs, kinds: M.KIND_NAMES, fmt: formatNumber, pl: pluralize,

    init(this: any) {
      editor = this.$root;
      board = this.$refs.board;
      stage = this.$refs.stage;
      let saved: M.Project | null = null;
      try { saved = M.sanitize(JSON.parse(localStorage.getItem(KEY) || 'null')); } catch { /* начинаем с примера */ }
      saved ? this.apply(saved) : this.fix();
      history = [JSON.stringify(this.project())];
      this.openShared();
      window.addEventListener('hashchange', () => this.openShared());

      new ResizeObserver(() => this.request()).observe(stage);
      // не даём странице прокручиваться, если палец попал в объект или план развёрнут
      board.addEventListener('touchstart', (e) => {
        const p = this.local(e.touches[0]);
        if (this.full || this.drawing || e.touches.length > 1 || this.handleAt(p, true) || this.itemAt(this.world(p))) e.preventDefault();
      }, { passive: false });
      board.addEventListener('wheel', (e) => {
        if (!(e.ctrlKey || e.metaKey || this.full)) return; // обычная прокрутка листает страницу
        e.preventDefault();
        this.zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), this.local(e));
      }, { passive: false });
      this.$watch('full', (v: boolean) => { document.documentElement.style.overflow = v ? 'hidden' : ''; });

      Alpine.effect(() => {
        const data = JSON.stringify(this.project());
        void [this.selected, this.view, this.night, this.full, this.node, this.drawing];
        try { localStorage.setItem(KEY, data); } catch { /* приватный режим */ }
        this.request();
      });
    },

    /* ---------- состояние и история ---------- */
    project(this: any): M.Project {
      return { field: { ...this.field }, items: this.items.map((i: M.Item) => (i.pts ? { ...i, pts: i.pts.map((q) => [...q] as Pt) } : { ...i })), model: this.model, colors: [...this.colors], shares: [...this.shares], pattern: this.pattern, curb: this.curb, reserve: this.reserve, fence: this.fence };
    },
    apply(this: any, p: M.Project) {
      Object.assign(this, p);
      this.fix();
    },
    /** Приводит выбор к существующим товарам (каталог мог обновиться) */
    fix(this: any) {
      if (!models.includes(this.model)) this.model = models[0];
      // в старых проектах и ссылках вместо цвета записан slug товара
      const keys: string[] = this.colors.map((s: string) => tiles.find((t) => t.slug === s)?.colorSlug ?? s).filter((k: string) => colorByKey(k));
      this.colors = keys.length ? [...new Set(keys)] : [this.palette.find((c: Color) => c.product)!.key];
      this.shares = M.cleanShares(this.shares, this.colors.length);
      if (!this.patterns.some((p: Pattern) => p.id === this.pattern)) this.pattern = this.patterns[0].id;
      if (this.curb && !curbs.some((c) => c.slug === this.curb)) this.curb = '';
    },
    commit(this: any) {
      const now = JSON.stringify(this.project());
      if (now === history[at]) return;
      history = [...history.slice(0, at + 1), now].slice(-80);
      at = history.length - 1;
      this.marks();
    },
    marks(this: any) { this.canUndo = at > 0; this.canRedo = at < history.length - 1; },
    travel(this: any, step: number) {
      const next = history[at + step];
      if (!next) return;
      at += step;
      this.node = -1;
      this.apply(JSON.parse(next));
      if (!this.sel) this.selected = 0;
      this.marks();
    },
    undo(this: any) { this.travel(-1); },
    redo(this: any) { this.travel(1); },
    notify(this: any, text: string) {
      this.toast = text;
      clearTimeout(toastTimer);
      toastTimer = window.setTimeout(() => { this.toast = ''; }, 4500);
    },
    openShared(this: any) {
      if (!location.hash.startsWith('#p=')) return;
      const p = M.decode(location.hash.slice(3));
      window.history.replaceState(null, '', location.pathname + location.search);
      if (!p) return this.notify('Ссылка на проект повреждена');
      this.apply(p);
      this.selected = 0;
      this.commit();
      this.notify('Открыт проект по ссылке. «Отменить» вернёт ваш');
    },

    /* ---------- плитка ---------- */
    /** Все цвета для выбранной формы; product = null — такого в каталоге нет, изготовят под заказ */
    get palette(): Color[] { return allColors.map((c) => ({ ...c, product: stock((this as any).model, c.key) })); },
    /** Любой товар выбранной формы: у него берутся размер ряда, поддон и вес */
    get ref(): PlannerProduct { return tiles.find((p) => p.model === (this as any).model)!; },
    get patterns(): Pattern[] { return patternsFor((this as any).ref.category); },
    get patternObj(): Pattern { return (this as any).patterns.find((p: Pattern) => p.id === (this as any).pattern) ?? (this as any).patterns[0]; },
    get hexes(): string[] { return (this as any).colors.map((k: string) => colorByKey(k).hex); },
    colorName(key: string) { return colorByKey(key).name.split('/')[0]; },
    colorHex(key: string) { return colorByKey(key).hex; },
    inStock(this: any, key: string) { return Boolean(stock(this.model, key)); },
    /** «серый 20 % + белый 30 % + черный 50 %» */
    get colorNames(): string {
      const self = this as any;
      return self.colors.map((k: string, i: number) => colorByKey(k).name.toLowerCase() + (self.colors.length > 1 ? ` ${self.shares[i]} %` : '')).join(' + ');
    },
    pickModel(this: any, m: string) {
      this.model = m;
      // оставляем цвета, которые есть у новой формы в каталоге
      const keep = this.colors.filter((k: string) => stock(m, k));
      if (keep.length !== this.colors.length) { this.colors = keep; this.shares = M.equalShares(keep.length || 1); }
      this.fix();
      this.commit();
    },
    toggleColor(this: any, key: string) {
      if (this.colors.includes(key)) {
        if (this.colors.length === 1) return;
        this.colors = this.colors.filter((k: string) => k !== key);
      } else this.colors = [...this.colors, key];
      this.shares = M.equalShares(this.colors.length);
      this.commit();
    },
    setShare(this: any, i: number, value: string) {
      const v = parseFloat(value);
      if (isFinite(v)) this.shares = M.setShare(this.shares, i, v);
    },
    equalize(this: any) { this.shares = M.equalShares(this.colors.length); this.commit(); },
    applyCombo(this: any, c: Combo) {
      this.model = c.model;
      this.colors = [...c.colors];
      this.shares = [...c.shares];
      this.pattern = c.pattern;
      this.curb = c.curb;
      this.fix();
      this.commit();
    },
    isCombo(this: any, c: Combo) { return this.model === c.model && String(this.colors) === String(c.colors) && String(this.shares) === String(c.shares) && this.curb === c.curb && this.pattern === c.pattern; },
    comboThumb(c: Combo) {
      const list = c.colors.map((k) => stock(c.model, k)!);
      const pattern = patternsFor(list[0].category).find((p) => p.id === c.pattern)!;
      return url(swatch(pattern, list.map((p) => p.colorHex), c.shares, 0.9, 0.5, 240));
    },
    modelThumb(m: string) {
      const p = tiles.find((t) => t.model === m)!;
      return url(swatch(patternsFor(p.category)[0], [p.colorHex], [100], 0.9, 0.5, 240));
    },
    colorThumb(this: any, hex: string) { return url(swatch(this.patternObj, [hex], [100], 0.36, 0.36, 96)); },
    patternThumb(this: any, p: Pattern) { return url(swatch(p, this.hexes, this.shares, 1.1, 0.74, 360)); },
    get sample(): string { return url(swatch((this as any).patternObj, (this as any).hexes, (this as any).shares, 1.4, 0.8, 760)); },
    /** Большой образец 2,4 × 1,6 м — рисуем, только когда его открыли */
    get bigSample(): string { return (this as any).closeup ? url(swatch((this as any).patternObj, (this as any).hexes, (this as any).shares, 2.4, 1.6, 1500)) : ''; },

    /* ---------- объекты ---------- */
    get sel(): M.Item | undefined { return (this as any).items.find((i: M.Item) => i.id === (this as any).selected); },
    title(this: any, item: M.Item) {
      const same = this.items.filter((i: M.Item) => i.kind === item.kind);
      return M.KIND_NAMES[item.kind] + (same.length > 1 ? ` ${same.findIndex((i: M.Item) => i.id === item.id) + 1}` : '');
    },
    add(this: any, kind: M.Kind) {
      if (this.items.length >= M.MAX_ITEMS) return this.notify('Слишком много объектов на участке');
      // в середину видимой части плана, со сдвигом, чтобы новые не ложились друг на друга
      const mid = this.view === '2d' ? this.world({ x: stage.clientWidth / 2, y: stage.clientHeight / 2 }) : { x: this.field.w / 2, y: this.field.h / 2 };
      const step = (this.items.length % 5) * 0.4;
      const [w, h] = M.DEFAULT_SIZE[kind];
      const item: M.Item = { id: Math.max(0, ...this.items.map((i: M.Item) => i.id)) + 1, kind, x: mid.x - w / 2 + step, y: mid.y - h / 2 + step, w, h };
      M.fit(item, this.field);
      this.items.push(item);
      this.pick(item.id);
      this.commit();
    },
    pick(this: any, id: number) {
      if (id !== this.selected) this.node = -1;
      this.selected = id;
    },
    /* ---------- изогнутые дорожки ---------- */
    toggleDraw(this: any) {
      this.drawing = !this.drawing;
      if (!this.drawing) return;
      this.pick(0);
      this.view === '3d' && this.setView('2d');
      stage.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    },
    finishStroke(this: any, stroke: Pt[]) {
      this.drawing = false;
      const curve = fromStroke(stroke);
      if (!curve) return this.notify('Нарисуйте подлиннее: нажмите и ведите');
      if (this.items.length >= M.MAX_ITEMS) return this.notify('Слишком много объектов на участке');
      const item: M.Item = { id: Math.max(0, ...this.items.map((i: M.Item) => i.id)) + 1, kind: 'path', x: 0, y: 0, w: STROKE_WIDTH, h: 0, pts: curve.pts, ...(curve.closed ? { closed: true } : {}) };
      M.fit(item, this.field);
      this.items.push(item);
      this.pick(item.id);
      this.commit();
      this.notify('Готово. Тяните белые точки, чтобы поправить изгиб');
    },
    get curve(): M.Item | undefined { const s = (this as any).sel; return s?.pts ? s : undefined; },
    removeNode(this: any) {
      const item = this.curve;
      if (!item || this.node < 0 || item.pts.length <= 2) return;
      item.pts = item.pts.filter((_: Pt, i: number) => i !== this.node);
      this.node = -1;
      M.fit(item, this.field);
      this.commit();
    },
    setClosed(this: any, closed: boolean) {
      const item = this.curve;
      if (!item) return;
      if (closed && item.pts.length < 3) return this.notify('Добавьте ещё точку, чтобы замкнуть');
      if (closed) item.closed = true; else delete item.closed;
      M.fit(item, this.field);
      this.commit();
    },
    setWidth(this: any, value: string) {
      const item = this.curve, v = parseFloat(value.replace(',', '.'));
      if (!item || !isFinite(v)) return;
      item.w = v;
      M.fit(item, this.field);
    },
    remove(this: any) {
      this.items = this.items.filter((i: M.Item) => i.id !== this.selected);
      this.pick(0);
      this.commit();
    },
    duplicate(this: any) {
      if (!this.sel || this.items.length >= M.MAX_ITEMS) return;
      const copy: M.Item = { ...this.sel, id: Math.max(...this.items.map((i: M.Item) => i.id)) + 1, x: this.sel.x + 0.6, y: this.sel.y + 0.6 };
      if (copy.pts) copy.pts = copy.pts.map(([x, y]) => [x + 0.6, y + 0.6] as Pt);
      M.fit(copy, this.field);
      this.items.push(copy);
      this.pick(copy.id);
      this.commit();
    },
    /** Кнопка «Повернуть»: ещё на 90° */
    rotate(this: any) {
      const item = this.sel;
      if (!item) return;
      if (item.pts) {
        const cx = item.x + (Math.max(...item.pts.map((p: Pt) => p[0])) - item.x) / 2, cy = item.y + (Math.max(...item.pts.map((p: Pt) => p[1])) - item.y) / 2;
        item.pts = item.pts.map(([x, y]: Pt) => [cx - (y - cy), cy + (x - cx)] as Pt);
        M.moveCurve(item, 0, 0, this.field);
        return this.commit();
      }
      if (item.angle) {
        item.angle += 90;
        M.fit(item, this.field);
        return this.commit();
      }
      const cx = item.x + item.w / 2, cy = item.y + item.h / 2;
      [item.w, item.h] = [item.h, item.w];
      item.x = cx - item.w / 2; item.y = cy - item.h / 2;
      M.fit(item, this.field);
      this.commit();
    },
    get canTurn(): boolean { const s = (this as any).sel; return Boolean(s) && M.isRotatable(s); },
    setAngle(this: any, value: string) {
      const item = this.sel, v = parseFloat(value.replace(',', '.'));
      if (!item || !M.isRotatable(item) || !isFinite(v)) return;
      item.angle = v;
      M.fit(item, this.field);
    },
    setSel(this: any, key: 'x' | 'y' | 'w' | 'h', value: string) {
      const item = this.sel, v = parseFloat(value.replace(',', '.'));
      if (!item || !isFinite(v)) return;
      if (item.pts) {
        M.moveCurve(item, key === 'x' ? v - item.x : 0, key === 'y' ? v - item.y : 0, this.field);
        return this.commit();
      }
      item[key] = v;
      if (M.isPlant(item) && (key === 'w' || key === 'h')) item.w = item.h = v;
      M.fit(item, this.field);
      this.commit();
    },
    setField(this: any, key: 'w' | 'h', value: string) {
      const v = parseFloat(value.replace(',', '.'));
      if (!isFinite(v)) return;
      this.field[key] = M.round(M.clamp(v, M.FIELD_MIN, M.FIELD_MAX));
      for (const i of this.items) M.fit(i, this.field);
      this.fitView();
      this.commit();
    },
    reset(this: any) {
      this.apply(M.demo());
      this.selected = 0;
      this.fitView();
      this.commit();
    },
    keys(this: any, e: KeyboardEvent) {
      // Слушаем всё окно: Safari не даёт кнопкам фокус по клику, и событие приходит от body
      const target = e.target as HTMLElement;
      const inside = editor.contains(target);
      if ((!inside && target !== document.body) || target.matches('input:not([type=checkbox]), select, textarea')) return;
      if ((Alpine.store('lead') as any)?.open) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && (e.code === 'KeyZ' || e.code === 'KeyY')) { e.preventDefault(); e.shiftKey || e.code === 'KeyY' ? this.redo() : this.undo(); return; }
      if (e.key === 'Escape') { if (this.closeup) this.closeup = false; else if (this.drawing) this.drawing = false; else if (this.selected) this.pick(0); else this.full = false; return; }
      if (!this.sel) return;
      // в 3D выделение видно только в списке на вкладке «Участок»
      if (e.key === 'Delete' || e.key === 'Backspace') {
        // у кривой с выбранной точкой убираем точку, а не всю дорожку
        if (this.view === '2d' || this.tab === 'plot') { e.preventDefault(); this.curve && this.node >= 0 && this.curve.pts.length > 2 ? this.removeNode() : this.remove(); }
        return;
      }
      if (this.view !== '2d' || !inside) return; // стрелки вне конструктора листают страницу
      const d = e.shiftKey ? 0.5 : 0.1;
      const move = ({ ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, -d], ArrowDown: [0, d] } as Record<string, number[]>)[e.key];
      if (!move) return;
      e.preventDefault();
      if (this.curve && this.node >= 0) {
        this.curve.pts[this.node] = [this.curve.pts[this.node][0] + move[0], this.curve.pts[this.node][1] + move[1]];
        M.fit(this.curve, this.field);
      } else if (this.curve) M.moveCurve(this.curve, move[0], move[1], this.field);
      else {
        this.sel.x += move[0]; this.sel.y += move[1];
        M.fit(this.sel, this.field);
      }
      this.commit();
    },

    /* ---------- мышь и пальцы ---------- */
    local(e: { clientX: number; clientY: number }): Point {
      const r = board.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    },
    world(p: Point): Point { return { x: (p.x - cam.ox) / cam.scale, y: (p.y - cam.oy) / cam.scale }; },
    handleAt(this: any, p: Point, touch: boolean) {
      return this.sel ? handlesOf(cam, this.sel).find((h) => Math.hypot(h.x - p.x, h.y - p.y) <= (touch ? 20 : 11)) : undefined;
    },
    itemAt(this: any, p: Point): M.Item | undefined {
      return [...this.items].sort((a: M.Item, b: M.Item) => M.layer(a) - M.layer(b)).reverse()
        .find((i: M.Item) => (i.pts ? distanceTo(spline(i.pts, i.closed), p.x, p.y, i.closed) <= i.w / 2 + 0.15 : contains(i, p.x, p.y)));
    },
    down(this: any, e: PointerEvent) {
      if (e.button > 0 || pointers.size >= 2) return;
      board.setPointerCapture(e.pointerId);
      board.focus({ preventScroll: true });
      const p = this.local(e);
      pointers.set(e.pointerId, p);
      if (pointers.size === 2) {
        this.commit();
        const [a, b] = [...pointers.values()];
        gesture = { type: 'pinch', dist: Math.hypot(a.x - b.x, a.y - b.y), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
        return;
      }
      if (this.drawing) {
        const w = this.world(p);
        gesture = { type: 'draw', stroke: [[w.x, w.y]] };
        return;
      }
      const handle = this.handleAt(p, e.pointerType === 'touch');
      if (handle?.id === 'bend' || (handle && this.curve)) {
        const item = this.sel;
        let index = Number(handle.id.slice(1));
        if (handle.id === 'bend') { M.toCurve(item); M.fit(item, this.field); index = 1; }
        else if (handle.id[0] === 'm') {
          if (item.pts.length >= M.MAX_POINTS) return;
          const w = this.world(p);
          item.pts = [...item.pts.slice(0, index + 1), [w.x, w.y] as Pt, ...item.pts.slice(index + 1)];
          index += 1;
        }
        this.node = index;
        gesture = { type: 'node', id: item.id, index, start: p, moved: handle.id[0] !== 'p' };
        return;
      }
      if (handle) {
        const from = { ...this.sel }, w = this.world(p);
        // угол, под которым взялись за ручку: дальше поворачиваем на разницу
        gesture = handle.id === 'rot'
          ? { type: 'rotate', id: this.selected, from, grab: Math.atan2(w.y - (from.y + from.h / 2), w.x - (from.x + from.w / 2)) }
          : { type: 'resize', id: this.selected, handle: handle.id, from };
        return;
      }
      const w = this.world(p), item = this.itemAt(w);
      if (item) {
        this.node = -1;
        this.selected = item.id;
        gesture = { type: 'move', id: item.id, dx: w.x - item.x, dy: w.y - item.y };
      } else gesture = { type: 'pan', start: p, panX, panY, moved: false };
    },
    move(this: any, e: PointerEvent) {
      const p = this.local(e);
      if (!pointers.has(e.pointerId)) {
        if (e.pointerType === 'mouse') {
          const h = this.handleAt(p, false);
          board.style.cursor = this.drawing ? 'crosshair' : h
            ? h.id === 'bend' || this.curve ? 'grab' : h.id === 'rot' ? 'grab' : this.sel.angle ? 'crosshair' : `${({ n: 'ns', s: 'ns', e: 'ew', w: 'ew', nw: 'nwse', se: 'nwse', ne: 'nesw', sw: 'nesw' } as Record<string, string>)[h.id]}-resize`
            : this.itemAt(this.world(p)) ? 'move' : 'grab';
        }
        return;
      }
      pointers.set(e.pointerId, p);
      const g = gesture;
      if (!g) return;
      if (g.type === 'pinch') {
        if (pointers.size < 2) return;
        const [a, b] = [...pointers.values()];
        const dist = Math.hypot(a.x - b.x, a.y - b.y), mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        this.zoomAt(dist / (g.dist || dist), mid);
        panX -= (mid.x - g.mid.x) / cam.scale; panY -= (mid.y - g.mid.y) / cam.scale;
        g.dist = dist; g.mid = mid;
      } else if (g.type === 'draw') {
        const w = this.world(p), last = g.stroke[g.stroke.length - 1];
        const next: Pt = [M.clamp(w.x, 0, this.field.w), M.clamp(w.y, 0, this.field.h)];
        if (Math.hypot(next[0] - last[0], next[1] - last[1]) > 0.08) g.stroke.push(next);
      } else if (g.type === 'node') {
        const item = this.items.find((i: M.Item) => i.id === g.id);
        if (!item?.pts || (!g.moved && Math.hypot(p.x - g.start.x, p.y - g.start.y) < 5)) return;
        g.moved = true;
        const w = this.world(p);
        const q: Pt = [M.round(w.x), M.round(w.y)];
        // конец дорожки прилипает к другому её концу — так замыкается кольцо
        const other = g.index === 0 ? item.pts[item.pts.length - 1] : g.index === item.pts.length - 1 ? item.pts[0] : null;
        item.pts = item.pts.map((old: Pt, i: number) => (i === g.index ? q : old));
        if (other && item.pts.length > 3 && !item.closed && Math.hypot(q[0] - other[0], q[1] - other[1]) < 0.4) item.pts[g.index] = [...other] as Pt;
        M.fit(item, this.field);
      } else if (g.type === 'pan') {
        if (!g.moved && Math.hypot(p.x - g.start.x, p.y - g.start.y) < 6) return;
        g.moved = true;
        panX = g.panX - (p.x - g.start.x) / cam.scale; panY = g.panY - (p.y - g.start.y) / cam.scale;
      } else {
        const item = this.items.find((i: M.Item) => i.id === g.id);
        if (!item) return;
        const w = this.world(p);
        if (g.type === 'move') this.dragTo(item, w.x - g.dx, w.y - g.dy);
        else if (g.type === 'rotate') this.turnTo(item, g.from, g.grab, w);
        else this.resize(item, g.from, g.handle, w);
      }
      this.request();
    },
    up(this: any, e: PointerEvent) {
      if (!pointers.delete(e.pointerId)) return;
      if (gesture?.type === 'pan' && !gesture.moved && e.type === 'pointerup') this.pick(0);
      if (gesture?.type === 'draw') { const stroke = gesture.stroke; gesture = null; if (e.type === 'pointerup') this.finishStroke(stroke); else this.drawing = false; }
      if (gesture?.type === 'node') {
        const item = this.curve;
        if (item && !gesture.moved && e.type === 'pointerup') {
          // два быстрых нажатия по точке убирают её
          if (tap.index === gesture.index && Date.now() - tap.time < 400) { tap = { index: -1, time: 0 }; gesture = null; this.removeNode(); }
          else tap = { index: gesture.index, time: Date.now() };
        } else if (item) {
          // свели концы — замыкаем
          const [a, b] = [item.pts[0], item.pts[item.pts.length - 1]];
          if (!item.closed && item.pts.length > 3 && a[0] === b[0] && a[1] === b[1]) { item.pts = item.pts.slice(0, -1); item.closed = true; this.node = -1; M.fit(item, this.field); }
        }
        if (gesture) this.commit();
      }
      if (gesture?.type === 'move' || gesture?.type === 'resize' || gesture?.type === 'rotate') this.commit();
      gesture = null;
      this.request();
    },
    dragTo(this: any, item: M.Item, x: number, y: number) {
      if (item.pts) return M.moveCurve(item, M.round(x) - item.x, M.round(y) - item.y, this.field);
      x = M.round(x); y = M.round(y);
      if (!M.isPlant(item) && !item.angle) {
        const e = M.edgesOf(this.items, this.field, item.id);
        x += M.magnet([x, x + item.w], e.x);
        y += M.magnet([y, y + item.h], e.y);
      }
      item.x = x; item.y = y;
      M.fit(item, this.field);
    },
    /** Поворот за круглую ручку: свободно, с лёгким прилипанием к 0, 45 и 90° */
    turnTo(this: any, item: M.Item, from: M.Item, grab: number, p: Point) {
      let angle = (from.angle ?? 0) + ((Math.atan2(p.y - (from.y + from.h / 2), p.x - (from.x + from.w / 2)) - grab) * 180) / Math.PI;
      const near = Math.round(angle / 45) * 45;
      angle = Math.abs(angle - near) <= 4 ? near : Math.round(angle);
      // каждый раз от исходного: fit меняет стороны местами на 90°
      Object.assign(item, { x: from.x, y: from.y, w: from.w, h: from.h, angle });
      M.fit(item, this.field);
    },
    resize(this: any, item: M.Item, from: M.Item, handle: string, p: Point) {
      if (from.angle) return this.resizeTurned(item, from, handle, p);
      const edges = M.edgesOf(this.items, this.field, item.id);
      const snap = (v: number, t: number[]) => { const r = M.round(v); return M.isPlant(item) ? r : r + M.magnet([r], t); };
      let l = from.x, t = from.y, r = from.x + from.w, b = from.y + from.h;
      if (handle.includes('w')) l = M.clamp(snap(p.x, edges.x), 0, r - M.SIZE_MIN);
      if (handle.includes('e')) r = M.clamp(snap(p.x, edges.x), l + M.SIZE_MIN, this.field.w);
      if (handle.includes('n')) t = M.clamp(snap(p.y, edges.y), 0, b - M.SIZE_MIN);
      if (handle.includes('s')) b = M.clamp(snap(p.y, edges.y), t + M.SIZE_MIN, this.field.h);
      if (M.isPlant(item)) {
        const size = Math.max(r - l, b - t);
        if (handle.includes('w')) l = r - size; else r = l + size;
        if (handle.includes('n')) t = b - size; else b = t + size;
      }
      Object.assign(item, { x: l, y: t, w: r - l, h: b - t });
      M.fit(item, this.field);
    },
    /** Растягивание повёрнутого: тянем сторону вдоль самой фигуры, противоположная стоит на месте */
    resizeTurned(this: any, item: M.Item, from: M.Item, handle: string, p: Point) {
      const a = (from.angle! * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
      const cx = from.x + from.w / 2, cy = from.y + from.h / 2;
      const u = (p.x - cx) * cos + (p.y - cy) * sin, v = -(p.x - cx) * sin + (p.y - cy) * cos;
      let l = -from.w / 2, r = from.w / 2, t = -from.h / 2, b = from.h / 2;
      if (handle.includes('w')) l = Math.min(M.round(u), r - M.SIZE_MIN);
      if (handle.includes('e')) r = Math.max(M.round(u), l + M.SIZE_MIN);
      if (handle.includes('n')) t = Math.min(M.round(v), b - M.SIZE_MIN);
      if (handle.includes('s')) b = Math.max(M.round(v), t + M.SIZE_MIN);
      const mu = (l + r) / 2, mv = (t + b) / 2, w = r - l, h = b - t;
      Object.assign(item, { x: cx + mu * cos - mv * sin - w / 2, y: cy + mu * sin + mv * cos - h / 2, w, h, angle: from.angle });
      M.fit(item, this.field);
    },
    zoomAt(this: any, factor: number, p: Point) {
      const w = this.world(p), base = cam.scale / zoom;
      zoom = M.clamp(zoom * factor, 0.8, 7);
      const scale = base * zoom;
      panX = (stage.clientWidth / 2 - p.x) / scale + w.x - this.field.w / 2;
      panY = (stage.clientHeight / 2 - p.y) / scale + w.y - this.field.h / 2;
      cam.scale = scale; cam.ox = p.x - w.x * scale; cam.oy = p.y - w.y * scale;
      this.request();
    },
    zoomBy(this: any, factor: number) { this.zoomAt(factor, { x: stage.clientWidth / 2, y: stage.clientHeight / 2 }); },
    fitView(this: any) {
      zoom = 1; panX = panY = 0;
      if (this.view === '3d') this.look('overview');
      this.request();
    },
    /* ---------- ракурсы 3D ---------- */
    look(this: any, shot: Shot) { this.spinning = false; view3d?.fly(shot); },
    toggleSpin(this: any) { this.spinning = !this.spinning; view3d?.spin(this.spinning); },

    /* ---------- отрисовка ---------- */
    get region(): Region {
      const self = this as any;
      const pick = (f: (i: M.Item) => boolean) => self.items.filter(f).map((i: M.Item) => (i.pts ? { pts: i.pts.map((q) => [...q] as Pt), w: i.w, closed: i.closed } : { x: i.x, y: i.y, w: i.w, h: i.h, angle: i.angle }));
      const paving = pick(M.isPaving), buildings = pick(M.isBuilding), holes = pick(M.isHole), field = { w: self.field.w, h: self.field.h };
      const key = JSON.stringify([paving, buildings, holes, field]);
      if (cache?.key !== key) cache = { key, value: region(paving, buildings as Rect[], holes as Rect[], field) };
      return cache!.value;
    },
    scene(this: any): Scene {
      const pattern: Pattern = this.patternObj, colors: string[] = this.hexes, shares: number[] = [...this.shares];
      const curb = curbs.find((c) => c.slug === this.curb);
      const road = curb?.category === 'bort-dorozhnyj';
      return {
        field: { ...this.field }, items: this.items.map((i: M.Item) => ({ ...i })), region: this.region,
        pavingAt: (ppm: number) => pavingSurface(pattern, colors, shares, ppm),
        // рельеф нужен только в 3D — не считаем его лишний раз
        get relief() { return pavingRelief(pattern); },
        fence: this.fence,
        curb: curb ? { color: curb.colorHex, width: road ? 0.15 : 0.08, height: road ? 0.2 : 0.13 } : null,
      };
    },
    request(this: any) {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => (this.view === '3d' ? this.paint3d() : this.paint()));
    },
    paint(this: any) {
      const w = stage.clientWidth, h = stage.clientHeight, dpr = Math.min(devicePixelRatio || 1, 2);
      if (!w || !h) return;
      if (board.width !== Math.round(w * dpr) || board.height !== Math.round(h * dpr)) { board.width = Math.round(w * dpr); board.height = Math.round(h * dpr); }
      const ctx = board.getContext('2d')!;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const pad = w < 500 ? 10 : 36;
      cam.scale = Math.min((w - 2 * pad) / this.field.w, (h - 2 * pad) / this.field.h) * zoom;
      cam.ox = w / 2 - (this.field.w / 2 + panX) * cam.scale;
      cam.oy = h / 2 - (this.field.h / 2 + panY) * cam.scale;
      drawScene(ctx, cam, w, h, this.scene(), gesture?.type === 'move' || gesture?.type === 'resize' || gesture?.type === 'rotate');
      if (this.sel) drawSelection(ctx, cam, this.sel, (n) => formatNumber(n, 1), this.node);
      if (gesture?.type === 'draw') drawStroke(ctx, cam, gesture.stroke, STROKE_WIDTH);
    },
    paint3d(this: any) {
      if (!view3d) return;
      view3d.resize();
      const key = JSON.stringify([this.project(), this.night]);
      if (key !== shown3d) { shown3d = key; view3d.update(this.scene(), this.night); }
    },
    async setView(this: any, view: '2d' | '3d') {
      if (view === this.view) return;
      this.view = view;
      if (view === '2d') { view3d?.stop(); this.spinning = false; }
      if (view === '3d' && !view3d) {
        this.busy = true;
        await this.$nextTick();
        try {
          const { create3d } = await import('./view3d');
          view3d = create3d(this.$refs.host3d, () => { this.spinning = false; });
        } catch (e) {
          console.warn(e);
          this.view = '2d';
          this.notify('3D не запустилось: браузер не поддерживает WebGL');
        }
        this.busy = false;
      }
      this.request();
    },

    /* ---------- расчёт и корзина ---------- */
    /** Наклонные участки режутся больше прямых: запас на подрезку 10 % вместо 5 % */
    get reservePercent(): number { return (this as any).items.some((i: M.Item) => M.isPaving(i) && (i.angle || i.pts)) ? 10 : 5; },
    get est() {
      const self = this as any;
      const mix = self.colors.map((k: string, i: number) => ({ product: stock(self.model, k), ref: self.ref, color: colorByKey(k).name, share: self.shares[i] }));
      return estimate(self.region.area, self.region.edgeLength, mix, curbs.find((c) => c.slug === self.curb) ?? null, self.reserve ? self.reservePercent : 0, terms.palletDeposit);
    },
    get addedKey(): string { return M.encode((this as any).project()); },
    get isAdded(): boolean { return (this as any).added !== '' && (this as any).added === (this as any).addedKey; },
    addToCart(this: any) {
      const cart = Alpine.store('cart') as any;
      const lines = this.est.lines;
      if (!lines.length) return;
      const stocked = lines.filter((l: Line) => !l.custom);
      const slugs: string[] = stocked.map((l: Line) => l.slug);
      // позиции прошлой версии проекта, которых больше нет, убираем
      for (const s of cart.projectSlugs as string[]) if (!slugs.includes(s)) cart.remove(s);
      for (const l of stocked) cart.set(l.slug, l.n);
      cart.projectSlugs = slugs;
      // цветов под заказ в прайсе нет — передаём их менеджеру отдельными строками
      cart.custom = lines.filter((l: Line) => l.custom).map((l: Line) => `${l.title}: ${l.n} ${pluralize(l.n, 'ряд', 'ряда', 'рядов')} = ${formatNumber(l.q)} м², поддонов ${l.pallets}`);
      cart.note = `Раскладка «${this.patternObj.label}», цвета: ${this.colorNames}`;
      cart.project = this.shareUrl();
      this.added = this.addedKey;
    },

    /* ---------- ссылка и картинка ---------- */
    shareUrl(this: any) { return `${location.origin}/ukladka/konstruktor/#p=${M.encode(this.project())}`; },
    async share(this: any) {
      const link = this.shareUrl();
      if (navigator.share && matchMedia('(pointer: coarse)').matches) {
        try { await navigator.share({ title: 'Проект участка — Grait-Bet', url: link }); return; }
        catch (e) { if ((e as Error).name === 'AbortError') return; }
      }
      try { await navigator.clipboard.writeText(link); this.notify('Ссылка на проект скопирована'); }
      catch { this.link = link; }
    },
    save(this: any) {
      let picture: HTMLCanvasElement;
      if (this.view === '3d' && view3d) picture = view3d.snapshot();
      else {
        const scale = Math.min(1920 / this.field.w, 1600 / this.field.h), pad = 40;
        picture = document.createElement('canvas');
        picture.width = Math.round(this.field.w * scale) + pad * 2;
        picture.height = Math.round(this.field.h * scale) + pad * 2;
        drawScene(picture.getContext('2d')!, { scale, ox: pad, oy: pad }, picture.width, picture.height, this.scene());
      }
      const W = Math.max(picture.width, 900), size = Math.round(W / 58), footer = size * 5;
      const out = document.createElement('canvas');
      out.width = W; out.height = picture.height + footer;
      const ctx = out.getContext('2d')!;
      ctx.fillStyle = '#1e2226'; ctx.fillRect(0, 0, out.width, out.height);
      ctx.drawImage(picture, (W - picture.width) / 2, 0);
      const y = picture.height + size * 1.8;
      ctx.fillStyle = '#f29a2e'; ctx.font = `700 ${Math.round(size * 1.25)}px system-ui, sans-serif`;
      ctx.fillText('Grait-Bet · проект участка', size, y);
      ctx.fillStyle = '#fff'; ctx.font = `${size}px system-ui, sans-serif`;
      ctx.fillText(`${this.model}: ${this.colorNames} · мощение ${formatNumber(this.region.area)} м²`, size, y + size * 1.9, W - size * 14);
      ctx.textAlign = 'right';
      ctx.fillText(info.phone, W - size, y);
      ctx.fillText(info.site, W - size, y + size * 1.9);
      out.toBlob((blob) => {
        if (!blob) return this.notify('Не удалось сохранить картинку');
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `grait-bet-uchastok-${this.view}.png`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      }, 'image/png');
    },
  };
  return component;
}

document.addEventListener('alpine:init', () => Alpine.data('planner', planner as any));
