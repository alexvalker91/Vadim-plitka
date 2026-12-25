import companyJson from '../data/company.json';
import productsJson from '../data/products.json';
import reviewsJson from '../data/reviews.json';
import deliveryJson from '../data/delivery-areas.json';

export type Spec = { label: string; value: string };
export type Product = {
  id: number; slug: string; category: string; model: string; name: string;
  color: string; colorSlug: string; colorHex: string; thickness?: number;
  unit: string; price: number; oldPrice: number | null; inStock: boolean;
  sqmPerPallet?: number; weightPerSqm?: number; mPerPallet?: number; weightPerM?: number;
  note?: string; specs: Spec[]; images: string[]; description: string[] | string;
  source?: { match: string; url: string };
};
export type Category = {
  id: string; slug: string; type: 'tile' | 'curb'; name: string; shortName: string;
  h1: string; title: string; description: string; intro: string; deal?: string;
};

export const company = companyJson;
export const categories = productsJson.categories as Category[];
export const products = productsJson.products as Product[];
export const customColor = productsJson.customColor;
export const reviews = reviewsJson.reviews;
export const delivery = deliveryJson;

export const categoryById = (id: string) => categories.find((c) => c.id === id)!;
export const productsIn = (id: string) => products.filter((p) => p.category === id);
export const minPrice = (list: Product[]) => Math.min(...list.map((p) => p.price));
export const siblings = (p: Product) => products.filter((x) => x.category === p.category);
export const descriptionParas = (p: Product) =>
  Array.isArray(p.description) ? p.description : p.description ? [p.description] : [];

/** Данные для калькулятора и каталога на клиенте (без длинных описаний). */
export const clientProducts = () =>
  products.map((p) => ({
    slug: p.slug, category: p.category, model: p.model, name: p.name, color: p.color, colorHex: p.colorHex,
    thickness: p.thickness ?? null, unit: p.unit, price: p.price, oldPrice: p.oldPrice,
    perPallet: p.sqmPerPallet ?? p.mPerPallet ?? null, weight: p.weightPerSqm ?? p.weightPerM ?? null,
    type: categoryById(p.category).type,
  }));

export const absUrl = (path: string) => new URL(path, company.siteUrl).href;
export const phoneLink = `tel:${company.phone.tel}`;
