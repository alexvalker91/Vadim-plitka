import Alpine from 'alpinejs';

type ClientProduct = {
  slug: string; category: string; model: string; name: string; color: string; colorHex: string;
  thickness: number | null; unit: string; price: number; oldPrice: number | null;
  sqmPerRow: number | null; rowsPerPallet: number | null; pcsPerPallet: number | null;
  weight: number | null; type: 'tile' | 'curb';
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
const r2 = (n: number) => Math.round(n * 100) / 100;

const fmt = (n: number, d = 2) =>
  n.toLocaleString('ru-RU', { minimumFractionDigits: d, maximumFractionDigits: d }).replace(/\u00a0/g, ' ');
const money = (n: number) => `${fmt(n)} руб.`;

/* ---------- Отправка заявок ---------- */
export type LeadPayload = {
  type: 'callback' | 'order' | 'estimate' | 'question';
  name?: string; phone: string; comment?: string; product?: string; estimate?: string;
  page?: string; website?: string; ts?: number;
};

async function sendLead(payload: LeadPayload): Promise<{ ok: boolean; message?: string }> {
  const { ts, ...rest } = payload;
  const body = { ...rest, page: location.pathname, elapsed: ts ? Date.now() - ts : undefined };
  if (import.meta.env.DEV) {
    // Локальная разработка: PHP не выполняется — показываем payload в консоли
    console.groupCollapsed('%c[Grait-Bet] Заявка (dev, не отправлена)', 'color:#e0821a;font-weight:bold');
    console.log(body);
    console.groupEnd();
    await new Promise((r) => setTimeout(r, 500));
    return { ok: true };
  }
  try {
    const res = await fetch('/api/send-lead.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    return res.ok && data.ok ? { ok: true } : { ok: false, message: data.error };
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

document.addEventListener('alpine:init', () => {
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
      unit(p: ClientProduct) { return this.pay === 'halva' && p.oldPrice ? p.oldPrice : p.price; },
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
      get shippedSqm() { return this.tile?.sqmPerRow ? +(this.rows * this.tile.sqmPerRow).toFixed(2) : 0; },
      get rowsHint() {
        if (!this.rows) return '';
        return `Округлено до ${this.rows} ${plural(this.rows, 'полного ряда', 'полных рядов', 'полных рядов')} (отгрузка кратно ряду): ${fmt(this.shippedSqm)} м²`;
      },
      perimeterToCurb() { this.curbT.m = Math.ceil(this.perimeter); },
      tileLine(): Line | null {
        const p = this.tile;
        if (!p || !this.rows) return null;
        return {
          p, q: this.shippedSqm, rows: this.rows, unit: this.unit(p),
          sum: r2(this.shippedSqm * this.unit(p)), old: p.oldPrice ? r2(this.shippedSqm * p.oldPrice) : 0,
          pallets: p.rowsPerPallet ? Math.ceil(this.rows / p.rowsPerPallet) : 0,
          kg: (p.weight || 0) * this.shippedSqm,
        };
      },
      curbLine(slug: string, m: number | string): Line | null {
        const p = products.find((x) => x.slug === slug);
        const pcs = Math.ceil(this.num(m) - 1e-9);
        if (!p || !pcs) return null;
        return {
          p, q: pcs, unit: this.unit(p), sum: r2(pcs * this.unit(p)), old: p.oldPrice ? r2(pcs * p.oldPrice) : 0,
          pallets: p.pcsPerPallet ? Math.ceil(pcs / p.pcsPerPallet) : 0, kg: (p.weight || 0) * pcs,
        };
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
      get truck() {
        const t = this.tons, trucks = this.methodObj.trucks;
        if (!t || !trucks.length) return '';
        const fit = trucks.find((x) => t <= x.maxTons);
        if (fit) return fit.name;
        const max = trucks[trucks.length - 1];
        const n = Math.ceil(t / max.maxTons);
        return `${n} ${plural(n, 'рейс', 'рейса', 'рейсов')}: ${max.name}`;
      },
      get townName() { return this.areas.find((a) => a.slug === this.town)?.name || ''; },
      fmt, money, pl: plural,
      get summary() {
        const rows = this.lines.map((l) => l.rows
          ? `• ${l.p.name}: ${l.rows} ${plural(l.rows, 'ряд', 'ряда', 'рядов')} = ${fmt(l.q)} м² × ${fmt(l.unit)} = ${money(l.sum)}`
          : `• ${l.p.name}: ${l.q} шт. (пог. м) × ${fmt(l.unit)} = ${money(l.sum)}`);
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

  /* ---------- Фильтры каталога ---------- */
  Alpine.data('catalog', (initialCat = 'all') => ({
    cat: initialCat,
    color: '',
    thick: '',
    setCat(c: string) { this.cat = c; this.thick = ''; },
    match(d: DOMStringMap) {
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
