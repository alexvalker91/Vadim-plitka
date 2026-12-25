import Alpine from 'alpinejs';

type ClientProduct = {
  slug: string; category: string; model: string; name: string; color: string; colorHex: string;
  thickness: number | null; unit: string; price: number; oldPrice: number | null;
  perPallet: number | null; weight: number | null; type: 'tile' | 'curb';
};
type Area = { slug: string; name: string; distanceKm: number; priceFrom: number | null };
type Truck = { maxTons: number; name: string };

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

  /* ---------- Калькулятор сметы ---------- */
  Alpine.data('calculator', (products: ClientProduct[], areas: Area[], trucks: Truck[]) => {
    const tiles = products.filter((p) => p.type === 'tile');
    const models = [...new Set(tiles.map((p) => p.model))];
    const curbsOf = (cat: string) => products.filter((p) => p.category === cat);
    return {
      models,
      model: models[0],
      tileSlug: tiles[0]?.slug,
      area: 50 as number | string,
      reserve: true,
      curbT: { slug: curbsOf('bort-trotuarnyj')[0]?.slug, m: 0 as number | string },
      curbD: { slug: curbsOf('bort-dorozhnyj')[0]?.slug, m: 0 as number | string },
      town: areas[0]?.slug || '',
      areas,
      phone: '', name: '', website: '', ts: Date.now(),
      status: 'idle' as 'idle' | 'sending' | 'ok' | 'error', error: '',

      get colors() { return tiles.filter((p) => p.model === this.model); },
      get tile() { return products.find((p) => p.slug === this.tileSlug) || this.colors[0]; },
      curbsT: curbsOf('bort-trotuarnyj'),
      curbsD: curbsOf('bort-dorozhnyj'),
      pickModel(m: string) {
        const cur = this.tile?.color;
        this.model = m;
        this.tileSlug = (this.colors.find((p) => p.color === cur) || this.colors[0]).slug;
      },
      num(v: number | string) { const n = parseFloat(String(v).replace(',', '.')); return isFinite(n) && n > 0 ? n : 0; },
      get qty() { return Math.round(this.num(this.area) * (this.reserve ? 1.05 : 1) * 100) / 100; },
      line(p: ClientProduct | undefined, q: number) {
        if (!p || !q) return null;
        return {
          p, q,
          sum: Math.round(p.price * q * 100) / 100,
          old: p.oldPrice ? Math.round(p.oldPrice * q * 100) / 100 : 0,
          pallets: p.perPallet ? Math.ceil(q / p.perPallet) : 0,
          kg: p.weight ? p.weight * q : 0,
        };
      },
      get lines() {
        return [
          this.line(this.tile, this.qty),
          this.line(products.find((p) => p.slug === this.curbT.slug), this.num(this.curbT.m)),
          this.line(products.find((p) => p.slug === this.curbD.slug), this.num(this.curbD.m)),
        ].filter(Boolean) as { p: ClientProduct; q: number; sum: number; old: number; pallets: number; kg: number }[];
      },
      get total() { return this.lines.reduce((s, l) => s + l.sum, 0); },
      get saving() { return this.lines.reduce((s, l) => s + (l.old ? l.old - l.sum : 0), 0); },
      get pallets() { return this.lines.reduce((s, l) => s + l.pallets, 0); },
      get tons() { return this.lines.reduce((s, l) => s + l.kg, 0) / 1000; },
      get truck() {
        const t = this.tons;
        if (!t) return '';
        const fit = trucks.find((x) => t <= x.maxTons);
        if (fit) return fit.name;
        const max = trucks[trucks.length - 1];
        const n = Math.ceil(t / max.maxTons);
        const w = n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 'рейса' : 'рейсов';
        return `${n} ${w}: ${max.name.toLowerCase()}`;
      },
      get townObj() { return areas.find((a) => a.slug === this.town); },
      get deliveryText() {
        if (this.town === 'pickup') return 'Самовывоз с завода — бесплатно';
        const a = this.townObj;
        if (a?.priceFrom) return `Доставка ${a.name}: от ${money(a.priceFrom)}`;
        return 'Стоимость доставки манипулятором рассчитает менеджер';
      },
      fmt, money,
      get summary() {
        const rows = this.lines.map((l) => `• ${l.p.name}: ${fmt(l.q)} ${l.p.unit} × ${fmt(l.p.price)} = ${money(l.sum)}`);
        const place = this.town === 'pickup' ? 'Самовывоз' : this.townObj?.name || this.town;
        return [
          ...rows,
          this.reserve ? '(площадь плитки с запасом +5% на подрезку)' : '',
          `Итого материалы: ${money(this.total)}`,
          `Поддонов: ~${this.pallets}, вес: ~${fmt(this.tons, 1)} т (${this.truck})`,
          `Доставка: ${place}`,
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
      init() {
        const pre = new URLSearchParams(location.search).get('product') || location.hash.match(/calc=([\w-]+)/)?.[1];
        const p = pre && products.find((x) => x.slug === pre);
        if (p?.type === 'tile') { this.model = p.model; this.tileSlug = p.slug; }
        window.addEventListener('calc:select', (e: Event) => {
          const slug = (e as CustomEvent).detail;
          const q = products.find((x) => x.slug === slug);
          if (q?.type === 'tile') { this.model = q.model; this.tileSlug = q.slug; }
          if (q?.category === 'bort-trotuarnyj') { this.curbT.slug = q.slug; if (!this.num(this.curbT.m)) this.curbT.m = 20; }
          if (q?.category === 'bort-dorozhnyj') { this.curbD.slug = q.slug; if (!this.num(this.curbD.m)) this.curbD.m = 20; }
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
