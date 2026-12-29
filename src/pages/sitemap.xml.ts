import type { APIRoute } from 'astro';
import { products, categories, company, delivery, gallery } from '../lib/data';
import productsJson from '../data/products.json';

export const GET: APIRoute = () => {
  const lastmod = productsJson.updatedAt;
  const urls: [string, string][] = [
    ['/', '1.0'], ['/catalog/', '0.9'], ['/price/', '0.8'], ['/delivery/', '0.8'], ['/rassrochka-i-oplata/', '0.7'],
    ['/ukladka/', '0.7'], ['/ukladka/konstruktor/', '0.7'], ['/kachestvo/', '0.6'], ['/partneram/', '0.6'], ['/about/', '0.6'], ['/contacts/', '0.6'], ['/politika/', '0.2'],
    ...(gallery.length ? [['/galereya/', '0.7'] as [string, string]] : []),
    ...delivery.areas.map((a) => [`/delivery/${a.slug}/`, '0.7'] as [string, string]),
    ...categories.map((c) => [`/catalog/${c.slug}/`, '0.9'] as [string, string]),
    ...products.map((p) => [`/product/${p.slug}/`, '0.8'] as [string, string]),
  ];
  const body = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(([u, pr]) => `  <url><loc>${company.siteUrl}${u}</loc><lastmod>${lastmod}</lastmod><priority>${pr}</priority></url>`).join('\n')}
</urlset>
`;
  return new Response(body, { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
};
