import Alpine from 'alpinejs';
import { formatRow } from '../lib/format';

type ClientProduct = {
  slug: string; category: string; model: string; name: string; color: string; colorHex: string;
  thickness: number | null; unit: string; price: number; oldPrice: number | null;
  sqmPerRow: number | null; rowsPerPallet: number | null; pcsPerPallet: number | null;
  weight: number | null; type: 'tile' | 'curb'; image: string; second?: boolean;
};
type Area = { slug: string; name: string; distanceKm: number };
type Truck = { maxTons: number; name: string };
type Method = { id: string; short: string; trucks: Truck[] };
type Terms = { palletDeposit: number; palletSize: string; palletReturnDays: number; halvaMin: number; halvaMax: number; halvaDefault: number };
type Line = { p: ClientProduct; q: number; unit: number; sum: number; old: number; pallets: number; kg: number; rows?: number };
const plural = (n: number, one: string, few: string, many: string) => {
  const a = n % 10, b = n % 100;
  return a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 10 || b >= 20) ? few : many;
};
// +1e-6: 67 × 0,785 должно давать 52,60, а не 52,59 из-за двоичной дроби
const r2 = (n: number) => Math.round(n * 100 + 1e-6) / 100;

const fmt = (n: number, d = 2) =>
  n.toLocaleString('ru-RU', { minimumFractionDigits: d, maximumFractionDigits: d }).replace(/\u00a0/g, ' ');
const money = (n: number) => `${fmt(n)} руб.`;

/* ---------- Общий расчёт строк (калькулятор и корзина) ---------- */
/** Цена за единицу: в рассрочку «Халва» — полная, без акционной скидки */
const unitPrice = (p: ClientProduct, halva: boolean) => (halva && p.oldPrice ? p.oldPrice : p.price);
/** n — ряды для плитки, штуки для борта */
function makeLine(p: ClientProduct, n: number, halva: boolean): Line {
  const tile = p.type === 'tile';
  const q = tile ? r2(n * (p.sqmPerRow || 0)) : n;
  const unit = unitPrice(p, halva);
  const perPallet = tile ? p.rowsPerPallet : p.pcsPerPallet;
  return {
    p, q, unit, rows: tile ? n : undefined,
    sum: r2(q * unit), old: p.oldPrice ? r2(q * p.oldPrice) : 0,
    pallets: perPallet ? Math.ceil(n / perPallet) : 0,
    kg: (p.weight || 0) * q,
  };
}
const lineText = (l: Line) => l.rows
  ? `• ${l.p.name}: ${l.rows} ${plural(l.rows, 'ряд', 'ряда', 'рядов')} = ${fmt(l.q)} м² × ${fmt(l.unit)} = ${money(l.sum)}`
  : `• ${l.p.name}: ${l.q} шт. (пог. м) × ${fmt(l.unit)} = ${money(l.sum)}`;
function truckFor(method: Method | undefined, tons: number) {
  const trucks = method?.trucks ?? [];
  if (!tons || !trucks.length) return '';
  const fit = trucks.find((x) => tons <= x.maxTons);
  if (fit) return fit.name;
  const max = trucks[trucks.length - 1];
  const n = Math.ceil(tons / max.maxTons);
  return `${n} ${plural(n, 'рейс', 'рейса', 'рейсов')}: ${max.name}`;
}

/* ---------- Отправка заявок ---------- */
export type LeadPayload = {
  type: 'callback' | 'order' | 'estimate' | 'question' | 'cart';
  name?: string; phone: string; comment?: string; product?: string; estimate?: string;
  page?: string; website?: string; ts?: number;
  lastName?: string; firstName?: string; middleName?: string; org?: string; unp?: string; consent?: boolean;
};

async function sendLead(payload: LeadPayload): Promise<{ ok: boolean; message?: string; order?: string }> {
  const { ts, ...rest } = payload;
  const body = { ...rest, page: location.pathname, elapsed: ts ? Date.now() - ts : undefined };
  if (import.meta.env.DEV) {
    // Локальная разработка: PHP не выполняется — показываем payload в консоли
    console.groupCollapsed('%c[Grait-Bet] Заявка (dev, не отправлена)', 'color:#e0821a;font-weight:bold');
    console.log(body);
    console.groupEnd();
    await new Promise((r) => setTimeout(r, 500));
    return { ok: true, order: body.type === 'cart' ? 'GB-DEV-0000' : undefined };
  }
  try {
    const res = await fetch('/api/send-lead.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    return res.ok && data.ok ? { ok: true, order: data.order } : { ok: false, message: data.error };
  } catch {
    return { ok: false };
  }
}

const normalizePhone = (s: string) => s.replace(/[^\d+]/g, '');
const phoneValid = (s: string) => normalizePhone(s).replace(/\D/g, '').length >= 9;

/** Маска +375 (XX) XXX-XX-XX — мягкая, не мешает вводить российские и др. номера. */
function maskPhone(v: string) {
  let d = v.replace(/\D/g, '');
  if (!d) return '';
  if (d.startsWith('80')) d = '375' + d.slice(2);
  if (!d.startsWith('375')) return '+' + d.slice(0, 15);
  const p = d.slice(3, 12);
  let out = '+375';
  if (p.length) out += ' (' + p.slice(0, 2);
  if (p.length >= 2) out += ')';
  if (p.length > 2) out += ' ' + p.slice(2, 5);
  if (p.length > 5) out += '-' + p.slice(5, 7);
  if (p.length > 7) out += '-' + p.slice(7, 9);
  return out;
}

const CART_KEY = 'gb-cart-v1';
type CartItem = { slug: string; n: number };

document.addEventListener('alpine:init', () => {
  /* ---------- Корзина (хранится в браузере клиента) ----------
   * Только slug и количество (ряды / штуки): цены всегда берутся из свежего products.json.
   * Повторное добавление того же товара ЗАМЕНЯЕТ количество, а не суммирует. */
  Alpine.store('cart', {
    items: [] as CartItem[],
    method: 'manipulator', town: '', payment: 'epos', months: 0,
    /** Ссылка на проект из конструктора участка и товары, которые он добавил */
    project: '', projectSlugs: [] as string[],
    /** Из конструктора: позиции без цены (цвет под заказ) и описание раскладки */
    custom: [] as string[], note: '',
    init() {
      this.load();
      Alpine.effect(() => {
        const data = JSON.stringify({ items: this.items, method: this.method, town: this.town, payment: this.payment, months: this.months, project: this.project, projectSlugs: this.projectSlugs, custom: this.custom, note: this.note });
        try { localStorage.setItem(CART_KEY, data); } catch { /* приватный режим */ }
      });
      window.addEventListener('storage', (e) => { if (e.key === CART_KEY) this.load(); });
    },
    load() {
      try {
        const d = JSON.parse(localStorage.getItem(CART_KEY) || 'null');
        if (!d) return;
        const items = (Array.isArray(d.items) ? d.items : []).filter((i: CartItem) => i && typeof i.slug === 'string' && Number.isInteger(i.n) && i.n > 0);
        if (JSON.stringify(items) !== JSON.stringify(this.items)) this.items = items;
        for (const k of ['method', 'town', 'payment', 'project', 'note'] as const) if (typeof d[k] === 'string') this[k] = d[k];
        if (Array.isArray(d.custom)) this.custom = d.custom.filter((s: unknown) => typeof s === 'string').slice(0, 20);
        if (Array.isArray(d.projectSlugs)) this.projectSlugs = d.projectSlugs.filter((s: unknown) => typeof s === 'string');
        if (Number.isInteger(d.months)) this.months = d.months;
      } catch { /* повреждённые данные — начинаем с пустой корзины */ }
    },
    get count() { return this.items.length + this.custom.length; },
    qty(slug: string) { return this.items.find((i) => i.slug === slug)?.n || 0; },
    set(slug: string, n: number) {
      n = Math.min(99999, Math.floor(n));
      if (!(n > 0)) return this.remove(slug);
      const item = this.items.find((i) => i.slug === slug);
      if (item) item.n = n;
      else this.items.push({ slug, n });
    },
    remove(slug: string) { this.items = this.items.filter((i) => i.slug !== slug); },
    clear() { this.items = []; this.project = ''; this.projectSlugs = []; this.custom = []; this.note = ''; },
    /** Проект прикладываем, только пока в корзине есть хоть что-то из него */
    get attached(): string { return this.custom.length || this.items.some((i) => this.projectSlugs.includes(i.slug)) ? this.project : ''; },
  });

  Alpine.store('lead', {
    open: false,
    title: 'Быстрый заказ / консультация',
    type: 'callback' as LeadPayload['type'],
    product: '',
    estimate: '',
    show(opts: { title?: string; type?: LeadPayload['type']; product?: string; estimate?: string } = {}) {
      this.title = opts.title || 'Быстрый заказ / консультация';
      this.type = opts.type || 'callback';
      this.product = opts.product || '';
      this.estimate = opts.estimate || '';
      this.open = true;
      document.documentElement.style.overflow = 'hidden';
    },
    close() {
      this.open = false;
      document.documentElement.style.overflow = '';
    },
  });

  Alpine.data('leadForm', (inline: { type?: LeadPayload['type']; product?: string } = {}) => ({
    name: '', phone: '', comment: '', website: '', ts: Date.now(),
    status: 'idle' as 'idle' | 'sending' | 'ok' | 'error', error: '',
    onPhone(e: Event) { this.phone = maskPhone((e.target as HTMLInputElement).value); },
    async submit() {
      this.error = '';
      if (!phoneValid(this.phone)) { this.error = 'Укажите номер телефона, чтобы мы могли перезвонить'; return; }
      this.status = 'sending';
      const store = Alpine.store('lead') as any;
      const fromModal = !inline.type;
      const res = await sendLead({
        type: fromModal ? store.type : inline.type!,
        product: fromModal ? store.product : inline.product,
        estimate: fromModal ? store.estimate : undefined,
        name: this.name.trim(), phone: this.phone, comment: this.comment.trim(),
        website: this.website, ts: this.ts,
      });
      this.status = res.ok ? 'ok' : 'error';
      if (!res.ok) this.error = res.message || 'Не удалось отправить. Позвоните нам: +375 (29) 852-51-51';
    },
    reset() { this.status = 'idle'; this.name = ''; this.phone = ''; this.comment = ''; this.ts = Date.now(); },
  }));

  /* ---------- Калькулятор сметы ----------
   * Плитка отгружается КРАТНО ПОЛНОМУ РЯДУ на поддоне 120×80:
   *   rows = ceil(targetSqm / sqmPerRow), shippedSqm = rows × sqmPerRow,
   *   pallets = ceil(rows / rowsPerPallet). Борт — целыми штуками (1 шт = 1 пог. м).
   * Два режима оплаты:
   *   cash  — карта / наличные / E-POS / QR: цена со скидкой (price);
   *   halva — рассрочка «Халва» 4–7 мес.: ПОЛНАЯ цена без скидки (oldPrice, если есть), платёж = итог ÷ срок.
   * Залог за поддон и сроки рассрочки — из company.json. */
  Alpine.data('calculator', (products: ClientProduct[], areas: Area[], methods: Method[], terms: Terms) => {
    const tiles = products.filter((p) => p.type === 'tile');
    const models = [...new Set(tiles.map((p) => p.model))];
    const curbsOf = (cat: string) => products.filter((p) => p.category === cat);
    return {
      models, areas, methods, terms,
      model: models[0],
      tileSlug: tiles[0]?.slug,
      mode: 'area' as 'area' | 'dims',
      area: 50 as number | string,
      length: 10 as number | string,
      width: 5 as number | string,
      reserve: true,
      curbT: { slug: curbsOf('bort-trotuarnyj')[0]?.slug, m: 0 as number | string },
      curbD: { slug: curbsOf('bort-dorozhnyj')[0]?.slug, m: 0 as number | string },
      method: 'manipulator',
      pay: 'cash' as 'cash' | 'halva',
      months: terms.halvaDefault,
      get monthsList() { const a: number[] = []; for (let m = terms.halvaMin; m <= terms.halvaMax; m++) a.push(m); return a; },
      /** Цена за единицу в выбранном режиме оплаты */
      unit(p: ClientProduct) { return unitPrice(p, this.pay === 'halva'); },
      town: areas[0]?.slug || '',
      phone: '', name: '', website: '', ts: Date.now(),
      status: 'idle' as 'idle' | 'sending' | 'ok' | 'error', error: '',
      curbsT: curbsOf('bort-trotuarnyj'),
      curbsD: curbsOf('bort-dorozhnyj'),

      get colors() { return tiles.filter((p) => p.model === this.model); },
      get tile() { return products.find((p) => p.slug === this.tileSlug) || this.colors[0]; },
      pickModel(m: string) {
        const cur = this.tile?.color;
        this.model = m;
        this.tileSlug = (this.colors.find((p) => p.color === cur) || this.colors[0]).slug;
      },
      num(v: number | string) { const n = parseFloat(String(v).replace(',', '.')); return isFinite(n) && n > 0 ? n : 0; },
      get baseSqm() { return this.mode === 'area' ? this.num(this.area) : r2(this.num(this.length) * this.num(this.width)); },
      get perimeter() { return this.mode === 'dims' ? r2(2 * (this.num(this.length) + this.num(this.width))) : 0; },
      get targetSqm() { return r2(this.baseSqm * (this.reserve ? 1.05 : 1)); },
      get rows() {
        const per = this.tile?.sqmPerRow;
        return per && this.targetSqm ? Math.ceil(this.targetSqm / per - 1e-9) : 0;
      },
      get shippedSqm() { return this.tile?.sqmPerRow ? r2(this.rows * this.tile.sqmPerRow) : 0; },
      get rowsHint() {
        if (!this.rows) return '';
        return `Округлено до ${this.rows} ${plural(this.rows, 'полного ряда', 'полных рядов', 'полных рядов')} (отгрузка кратно ряду): ${fmt(this.shippedSqm)} м²`;
      },
      perimeterToCurb() { this.curbT.m = Math.ceil(this.perimeter); },
      tileLine(): Line | null {
        return this.tile && this.rows ? makeLine(this.tile, this.rows, this.pay === 'halva') : null;
      },
      curbLine(slug: string, m: number | string): Line | null {
        const p = products.find((x) => x.slug === slug);
        const pcs = Math.ceil(this.num(m) - 1e-9);
        return p && pcs ? makeLine(p, pcs, this.pay === 'halva') : null;
      },
      get lines() {
        return [this.tileLine(), this.curbLine(this.curbT.slug, this.curbT.m), this.curbLine(this.curbD.slug, this.curbD.m)].filter(Boolean) as Line[];
      },
      get total() { return r2(this.lines.reduce((s, l) => s + l.sum, 0)); },
      /** Экономия по акции — только при оплате картой/наличными/QR */
      get saving() { return this.pay === 'halva' ? 0 : r2(this.lines.reduce((s, l) => s + (l.old ? l.old - l.sum : 0), 0)); },
      /** Сколько стоила бы та же партия при оплате картой/наличными (для подсказки в режиме «Халвы») */
      get cashTotal() { return r2(this.lines.reduce((s, l) => s + r2(l.q * l.p.price), 0)); },
      get pallets() { return this.lines.reduce((s, l) => s + l.pallets, 0); },
      get deposit() { return this.pallets * terms.palletDeposit; },
      get tons() { return this.lines.reduce((s, l) => s + l.kg, 0) / 1000; },
      get halvaMonthly() { return this.months ? r2(this.total / this.months) : 0; },
      get payLabel() { return this.pay === 'halva' ? `Рассрочка по карте «Халва» на ${this.months} мес. (цены без учёта скидки)` : 'Карта / наличные / E-POS / QR-код'; },
      get methodObj() { return methods.find((m) => m.id === this.method)!; },
      get truck() { return truckFor(this.methodObj, this.tons); },
      townOther: '',
      get townName() {
        return this.town === 'other' ? this.townOther.trim() : this.areas.find((a) => a.slug === this.town)?.name || '';
      },
      /* Добавление расчёта в корзину */
      addedKey: '',
      get linesKey() { return JSON.stringify(this.lines.map((l) => [l.p.slug, l.rows ?? l.q])); },
      get isAdded() { return this.addedKey !== '' && this.addedKey === this.linesKey; },
      addToCart() {
        if (!this.lines.length) return;
        const cart = Alpine.store('cart') as any;
        for (const l of this.lines) cart.set(l.p.slug, l.rows ?? l.q);
        cart.method = this.method;
        cart.town = this.townName;
        if (this.pay === 'halva') { cart.payment = 'halva'; cart.months = this.months; }
        else if (cart.payment === 'halva') cart.payment = 'epos';
        this.addedKey = this.linesKey;
      },
      fmt, money, pl: plural, formatRow,
      get summary() {
        const rows = this.lines.map(lineText);
        return [
          `Оплата: ${this.payLabel}`,
          this.mode === 'dims' ? `Площадка: ${fmt(this.num(this.length), 1)} × ${fmt(this.num(this.width), 1)} м = ${fmt(this.baseSqm)} м², периметр ${fmt(this.perimeter, 1)} м` : `Площадь: ${fmt(this.baseSqm)} м²`,
          this.reserve ? '(с запасом +5% на подрезку)' : '',
          ...rows,
          `Итого продукция с НДС: ${money(this.total)}`,
          `Поддонов ${terms.palletSize}: ${this.pallets}, залог ${money(this.deposit)} (возвратный, до ${terms.palletReturnDays} дней)`,
          `Вес партии: ~${fmt(this.tons, 1)} т`,
          `Получение: ${this.methodObj.short}${this.truck ? ' — ' + this.truck : ''}`,
          this.method !== 'pickup' && this.townName ? `Куда: ${this.townName}` : '',
          this.pay === 'halva' ? `Платёж по «Халве»: ~${money(this.halvaMonthly)}/мес. × ${this.months} мес.` : '',
        ].filter(Boolean).join('\n');
      },
      onPhone(e: Event) { this.phone = maskPhone((e.target as HTMLInputElement).value); },
      async send() {
        this.error = '';
        if (!this.lines.length) { this.error = 'Укажите площадь или метры борта'; return; }
        if (!phoneValid(this.phone)) { this.error = 'Укажите телефон — менеджер перезвонит с точной сметой и доставкой'; return; }
        this.status = 'sending';
        const res = await sendLead({ type: 'estimate', phone: this.phone, name: this.name, estimate: this.summary, website: this.website, ts: this.ts });
        this.status = res.ok ? 'ok' : 'error';
        if (!res.ok) this.error = res.message || 'Не удалось отправить. Позвоните: +375 (29) 852-51-51';
      },
      select(slug: string, preset?: Record<string, string>) {
        const q = products.find((x) => x.slug === slug);
        if (q?.type === 'tile') { this.model = q.model; this.tileSlug = q.slug; }
        if (q?.category === 'bort-trotuarnyj') { this.curbT.slug = q.slug; if (!this.num(this.curbT.m)) this.curbT.m = 20; }
        if (q?.category === 'bort-dorozhnyj') { this.curbD.slug = q.slug; if (!this.num(this.curbD.m)) this.curbD.m = 20; }
        if (preset?.curbD) { const d = curbsOf('bort-dorozhnyj')[0]; this.curbD.slug = d.slug; if (!this.num(this.curbD.m)) this.curbD.m = 20; }
        if (preset?.curbT) { const t = curbsOf('bort-trotuarnyj')[0]; this.curbT.slug = t.slug; if (!this.num(this.curbT.m)) this.curbT.m = 20; }
      },
      init() {
        const qs = new URLSearchParams(location.search);
        const pre = qs.get('product');
        if (pre) this.select(pre);
        if (qs.get('pay') === 'halva') this.pay = 'halva';
        const m = Number(qs.get('months'));
        if (m >= terms.halvaMin && m <= terms.halvaMax) this.months = m;
        const town = qs.get('town');
        if (town && areas.some((a) => a.slug === town)) this.town = town;
        window.addEventListener('calc:select', (e: Event) => {
          const d = (e as CustomEvent).detail;
          typeof d === 'string' ? this.select(d) : this.select(d.slug, d);
        });
      },
    };
  });

  /* ---------- «В корзину» на странице товара ---------- */
  Alpine.data('addToCart', (p: { slug: string; sqmPerRow: number | null }) => ({
    slug: p.slug,
    value: (p.sqmPerRow ? 20 : 10) as number | string,
    added: false,
    /** Ряды для плитки, штуки для борта */
    get n() {
      const v = parseFloat(String(this.value).replace(',', '.'));
      if (!(v > 0)) return 0;
      return Math.ceil(v / (p.sqmPerRow || 1) - 1e-9);
    },
    get hint() {
      if (!this.n) return 'Укажите количество';
      return p.sqmPerRow
        ? `${this.n} ${plural(this.n, 'полный ряд', 'полных ряда', 'полных рядов')} = ${fmt(r2(this.n * p.sqmPerRow))} м²`
        : `${this.n} шт. (пог. м)`;
    },
    init() { this.$watch('value', () => { this.added = false; }); },
    add() {
      if (!this.n) return;
      (Alpine.store('cart') as any).set(p.slug, this.n);
      this.added = true;
    },
  }));

  /* ---------- Корзина и оформление заказа ---------- */
  type Payment = { id: string; label: string; hint: string; customers: string[] };
  Alpine.data('cartPage', (products: ClientProduct[], methods: Method[], terms: Terms, payments: Payment[]) => ({
    methods, terms,
    customer: 'person' as 'person' | 'company',
    org: '', unp: '', lastName: '', firstName: '', middleName: '', phone: '', comment: '',
    consent: false, website: '', ts: Date.now(),
    status: 'idle' as 'idle' | 'sending' | 'ok' | 'error', error: '', order: '',
    fmt, money, pl: plural,
    get cart() { return Alpine.store('cart') as any; },
    init() {
      // Товары, снятые с сайта после добавления в корзину, убираем
      this.cart.items = (this.cart.items as CartItem[]).filter((i) => products.some((p) => p.slug === i.slug));
      if (!methods.some((m) => m.id === this.cart.method)) this.cart.method = methods[0].id;
      if (this.cart.months < terms.halvaMin || this.cart.months > terms.halvaMax) this.cart.months = terms.halvaDefault;
      this.$watch('customer', () => this.fixPayment());
      this.$watch('hasSecond', () => this.fixPayment());
      this.fixPayment();
    },
    /** На некондицию рассрочка «Халва» не действует */
    get hasSecond(): boolean { return this.lines.some((l: Line) => l.p.second); },
    get payments() { return payments.filter((x) => x.customers.includes(this.customer) && !(x.id === 'halva' && this.hasSecond)); },
    fixPayment() { if (!this.payments.some((x) => x.id === this.cart.payment)) this.cart.payment = this.payments[0].id; },
    get halva() { return this.cart.payment === 'halva'; },
    get monthsList() { const a: number[] = []; for (let m = terms.halvaMin; m <= terms.halvaMax; m++) a.push(m); return a; },
    get lines(): Line[] {
      return (this.cart.items as CartItem[]).flatMap((i) => {
        const p = products.find((x) => x.slug === i.slug);
        return p ? [makeLine(p, i.n, this.halva)] : [];
      });
    },
    get total() { return r2(this.lines.reduce((s, l) => s + l.sum, 0)); },
    get saving() { return this.halva ? 0 : r2(this.lines.reduce((s, l) => s + (l.old ? l.old - l.sum : 0), 0)); },
    get pallets() { return this.lines.reduce((s, l) => s + l.pallets, 0); },
    get deposit() { return this.pallets * terms.palletDeposit; },
    get tons() { return this.lines.reduce((s, l) => s + l.kg, 0) / 1000; },
    get methodObj() { return methods.find((m) => m.id === this.cart.method) || methods[0]; },
    get truck() { return truckFor(this.methodObj, this.tons); },
    get halvaMonthly() { return this.cart.months ? r2(this.total / this.cart.months) : 0; },
    onPhone(e: Event) { this.phone = maskPhone((e.target as HTMLInputElement).value); },
    get summary() {
      const pay = payments.find((x) => x.id === this.cart.payment)!;
      return [
        ...this.lines.map(lineText),
        ...(this.cart.custom as string[]).map((t) => `• ПОД ЗАКАЗ, цену уточнить — ${t}`),
        `Итого продукция с НДС: ${money(this.total)}${this.cart.custom.length ? ' (без цветов под заказ)' : ''}`,
        `Поддонов ${terms.palletSize}: ${this.pallets}, залог ${money(this.deposit)} (возвратный, до ${terms.palletReturnDays} дней)`,
        `Вес партии: ~${fmt(this.tons, 1)} т`,
        `Получение: ${this.methodObj.short}${this.truck ? ' — ' + this.truck : ''}`,
        this.cart.method !== 'pickup' ? `Населённый пункт: ${this.cart.town.trim()}` : '',
        this.cart.method !== 'pickup' ? 'Доставка в сумму не входит — рассчитать.' : '',
        `Оплата: ${pay.label}`,
        this.halva ? `Платёж по «Халве»: ~${money(this.halvaMonthly)}/мес. × ${this.cart.months} мес. (цены без скидки)` : '',
        this.cart.attached && this.cart.note ? this.cart.note : '',
        this.cart.attached ? `Проект участка: ${this.cart.attached}` : '',
        this.hasSecond ? 'В заказе есть некондиция: без гарантии, «Халва» и акции не действуют.' : '',
      ].filter(Boolean).join('\n');
    },
    validate() {
      if (!this.lines.length && !this.cart.custom.length) return 'Корзина пуста';
      if (this.cart.method !== 'pickup' && !this.cart.town.trim()) return 'Укажите населённый пункт доставки';
      if (this.customer === 'company' && !this.org.trim()) return 'Укажите название организации или ИП';
      if (this.customer === 'company' && !/^\d{9}$/.test(this.unp.trim())) return 'УНП — это 9 цифр';
      if (!this.lastName.trim() || !this.firstName.trim()) return 'Укажите фамилию и имя';
      if (!phoneValid(this.phone)) return 'Укажите номер телефона, чтобы мы могли перезвонить';
      if (!this.consent) return 'Отметьте согласие на обработку персональных данных';
      return '';
    },
    async submit() {
      this.error = this.validate();
      if (this.error) return;
      this.status = 'sending';
      const company = this.customer === 'company';
      const res = await sendLead({
        type: 'cart', estimate: this.summary, phone: this.phone, comment: this.comment.trim(),
        lastName: this.lastName.trim(), firstName: this.firstName.trim(), middleName: this.middleName.trim(),
        org: company ? this.org.trim() : '', unp: company ? this.unp.trim() : '',
        consent: this.consent, website: this.website, ts: this.ts,
      });
      if (!res.ok) {
        this.status = 'error';
        this.error = res.message || 'Не удалось отправить. Позвоните: +375 (29) 852-51-51';
        return;
      }
      this.order = res.order || '';
      this.status = 'ok';
      this.cart.clear();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
  }));

  /* ---------- Фильтры каталога ---------- */
  Alpine.data('catalog', (initialCat = 'all') => ({
    cat: initialCat,
    color: '',
    thick: '',
    init() {
      // ссылка /catalog/?tab=nekondiciya открывает нужную вкладку
      const tab = new URLSearchParams(location.search).get('tab');
      if (tab === 'nekondiciya' && (this.$root as HTMLElement).querySelector('[data-group="nekondiciya"]')) this.cat = tab;
    },
    setCat(c: string) { this.cat = c; this.thick = ''; },
    match(d: DOMStringMap) {
      // некондиция видна только на своей вкладке, фильтры цвета и толщины на ней не действуют
      if (this.cat === 'nekondiciya' || d.group === 'nekondiciya') return this.cat === d.group;
      if (this.cat !== 'all' && this.cat !== d.group) return false;
      if (this.color && d.color !== this.color) return false;
      if (this.thick && d.thick !== this.thick) return false;
      return true;
    },
    get count() {
      return [...(this.$root as HTMLElement).querySelectorAll<HTMLElement>('[data-group]')].filter((el) => this.match(el.dataset)).length;
    },
  }));

  /* ---------- Лайтбокс «Наши работы» ---------- */
  Alpine.data('lightbox', (count: number) => ({
    open: false, i: 0, count, x0: 0,
    show(n: number) { this.i = n; this.open = true; document.documentElement.style.overflow = 'hidden'; },
    close() { this.open = false; document.documentElement.style.overflow = ''; },
    next() { this.i = (this.i + 1) % count; },
    prev() { this.i = (this.i - 1 + count) % count; },
    key(e: KeyboardEvent) { if (!this.open) return; if (e.key === 'Escape') this.close(); if (e.key === 'ArrowRight') this.next(); if (e.key === 'ArrowLeft') this.prev(); },
    touchStart(e: TouchEvent) { this.x0 = e.touches[0].clientX; },
    touchEnd(e: TouchEvent) { const dx = e.changedTouches[0].clientX - this.x0; if (Math.abs(dx) > 50) (dx < 0 ? this.next() : this.prev()); },
  }));

  /* ---------- Галерея товара ---------- */
  Alpine.data('gallery', (count: number) => ({
    i: 0, count,
    go(n: number) {
      this.i = (n + count) % count;
      const track = this.$refs.track as HTMLElement | undefined;
      track?.scrollTo({ left: track.clientWidth * this.i, behavior: 'smooth' });
    },
    onScroll(e: Event) {
      const t = e.target as HTMLElement;
      this.i = Math.round(t.scrollLeft / t.clientWidth);
    },
  }));
});

(window as any).Alpine = Alpine;
Alpine.start();
