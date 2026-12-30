import companyJson from '../data/company.json';
import productsJson from '../data/products.json';
import reviewsJson from '../data/reviews.json';
import deliveryJson from '../data/delivery-areas.json';
import galleryJson from '../data/gallery.json';
import { formatNumber } from './format';

export type Spec = { label: string; value: string };
export type Product = {
  id: number; slug: string; category: string; model: string; name: string;
  color: string; colorSlug: string; colorHex: string; thickness?: number;
  unit: string; price: number; oldPrice: number | null; inStock: boolean;
  sqmPerRow?: number; rowsPerPallet?: number; pcsPerPallet?: number;
  weightPerSqm?: number; weightPerM?: number;
  note?: string; specs: Spec[]; images: string[]; description: string[] | string;
  /** некондиция: лежит в seconds, не участвует в калькуляторе, конструкторе и «ценах от» */
  second?: boolean;
  source?: { match: string; url: string };
};
export type Category = {
  id: string; slug: string; type: 'tile' | 'curb'; name: string; shortName: string;
  h1: string; title: string; description: string; intro: string; deal?: string;
};

export const products = productsJson.products as Product[];

/** {minPrice} в текстах из JSON → актуальная минимальная цена «25,80» (чтобы не устаревала после правки прайса). */
const withMinPrice = (text: string, list: Product[]) => text.replaceAll('{minPrice}', formatNumber(Math.min(...list.map((p) => p.price))));
export const categories = (productsJson.categories as Category[]).map((c) => {
  const list = products.filter((p) => p.category === c.id);
  return { ...c, title: withMinPrice(c.title, list), description: withMinPrice(c.description, list), intro: withMinPrice(c.intro, list) };
});
export const company = {
  ...companyJson,
  seo: { ...companyJson.seo, defaultDescription: withMinPrice(companyJson.seo.defaultDescription, products.filter((p) => p.unit === 'м²')) },
};
export const customColor = productsJson.customColor;
export const seconds = (productsJson.seconds ?? []) as Product[];
export const secondsInfo = productsJson.secondsInfo;
export const reviews = reviewsJson.reviews;
export const delivery = deliveryJson;
export type GalleryItem = { id: string; src: string; width: number; height: number; alt: string; caption: string };
export const gallery = galleryJson.items as GalleryItem[];

export const categoryById = (id: string) => categories.find((c) => c.id === id)!;
export const productsIn = (id: string) => products.filter((p) => p.category === id);
export const minPrice = (list: Product[]) => Math.min(...list.map((p) => p.price));
export const siblings = (p: Product) => products.filter((x) => x.category === p.category);
export const descriptionParas = (p: Product) =>
  Array.isArray(p.description) ? p.description : p.description ? [p.description] : [];

/** м² (плитка) или шт./пог. м (борт) на одном поддоне 120×80 */
export const perPallet = (p: Product) =>
  p.sqmPerRow && p.rowsPerPallet ? Math.round(p.sqmPerRow * p.rowsPerPallet * 100) / 100 : p.pcsPerPallet ?? null;
/** Цена в рассрочку «Халва» — полная, без акционной скидки */
export const halvaPrice = (p: Product) => p.oldPrice ?? p.price;
/** Пример для блоков рассрочки: 100 м² самой доступной плитки по полной цене */
export const halvaExample = () => {
  const tile = products.filter((p) => p.unit === 'м²').reduce((a, b) => (b.price < a.price ? b : a));
  const total = Math.round(100 * halvaPrice(tile) * 100) / 100;
  const per = (m: number) => Math.round((total / m) * 100) / 100;
  return { tile, total, min: company.halvaMinMonths, max: company.halvaMaxMonths, perMin: per(company.halvaMinMonths), perMax: per(company.halvaMaxMonths) };
};
export const isTile = (p: Product) => categoryById(p.category).type === 'tile';

/** Данные для калькулятора и каталога на клиенте (без длинных описаний). */
export const clientProducts = (list: Product[] = products) =>
  list.map((p) => ({
    second: Boolean(p.second),
    slug: p.slug, category: p.category, model: p.model, name: p.name, color: p.color, colorSlug: p.colorSlug, colorHex: p.colorHex,
    thickness: p.thickness ?? null, unit: p.unit, price: p.price, oldPrice: p.oldPrice,
    sqmPerRow: p.sqmPerRow ?? null, rowsPerPallet: p.rowsPerPallet ?? null, pcsPerPallet: p.pcsPerPallet ?? null,
    weight: p.weightPerSqm ?? p.weightPerM ?? null,
    type: categoryById(p.category).type,
    image: p.images[0]?.replace(/\.jpg$/, '-480.webp') ?? '',
  }));

/** Константы завода для клиента (калькулятор). */
export const clientTerms = () => ({
  palletDeposit: company.palletDepositByn, palletSize: company.palletSize,
  palletReturnDays: company.palletReturnDays,
  halvaMin: company.halvaMinMonths, halvaMax: company.halvaMaxMonths, halvaDefault: company.halvaDefaultMonths,
});

/** Способы оплаты в корзине (company.json → order.payments). */
export type OrderPayment = { id: string; label: string; hint: string; customers: string[] };
export const orderPayments = company.order.payments as OrderPayment[];

/** Ссылки на отзывы: если владелец не вписал прямую ссылку — поиск по картам. */
export const reviewLinks = {
  yandex: company.reviewLinks.yandex || 'https://yandex.by/maps/?text=' + encodeURIComponent('Грайт-Бет тротуарная плитка Комсомолец'),
  google: company.reviewLinks.google || 'https://www.google.com/maps/search/' + encodeURIComponent('Грайт-Бет тротуарная плитка'),
  deal: company.reviewLinks.deal,
};

export const absUrl = (path: string) => new URL(path, company.siteUrl).href;
export const phoneLink = `tel:${company.phone.tel}`;
