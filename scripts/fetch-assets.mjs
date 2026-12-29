#!/usr/bin/env node
/**
 * Скачивает реальные фото и описания товаров со старого сайта grait-bet.by (Deal.by)
 * и кладёт их локально, чтобы новый сайт не зависел от images.deal.by.
 *
 *   npm run fetch-assets            — скачать фото, дописать недостающие описания
 *   npm run fetch-assets -- --force — перезаписать и описания тоже
 *
 * Результат:
 *   public/images/products/<slug>-<n>.jpg        (пережатый оригинал, до 1600 px)
 *   public/images/products/<slug>-<n>-480.webp   (миниатюра для карточек)
 *   public/images/products/<slug>-<n>-1000.webp  (для галереи)
 *   public/images/logo.jpg / logo.webp, public/images/site/banner-<n>.*, public/images/og-default.jpg
 *   src/data/products.json — поля images, description, source.url
 * Если фото недоступно — рисуется SVG-заглушка <slug>-1.svg в фирменном стиле.
 */
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE = 'https://grait-bet.by';
const IMG_HOST = 'https://images.deal.by';
const PRODUCTS_JSON = path.join(ROOT, 'src/data/products.json');
const OUT_PRODUCTS = path.join(ROOT, 'public/images/products');
const OUT_SITE = path.join(ROOT, 'public/images/site');
const OUT_IMAGES = path.join(ROOT, 'public/images');
const FORCE = process.argv.includes('--force');
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36';

const log = (...a) => console.log('[fetch-assets]', ...a);
const norm = (s) => s.toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ');
const decode = (s) =>
  s.replace(/&nbsp;/g, ' ').replace(/&quot;|&#34;/g, '"').replace(/&#39;/g, "'").replace(/&laquo;/g, '«')
    .replace(/&raquo;/g, '»').replace(/&mdash;/g, '—').replace(/&ndash;/g, '–').replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&amp;/g, '&');
const stripTags = (s) => decode(s.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();

async function fetchWithRetry(url, { binary = false, tries = 3 } = {}) {
  for (let i = 1; i <= tries; i++) {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 30000);
      const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: ctrl.signal, redirect: 'follow' });
      clearTimeout(t);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      if (binary) {
        const type = res.headers.get('content-type') || '';
        if (!type.startsWith('image/')) throw new Error(`not an image: ${type}`);
        return Buffer.from(await res.arrayBuffer());
      }
      return await res.text();
    } catch (e) {
      if (i === tries) throw new Error(`${url}: ${e.message}`);
      await new Promise((r) => setTimeout(r, 700 * i));
    }
  }
}

/** Миниатюра Deal.by -> список кандидатов на полноразмерный оригинал (по убыванию качества). */
function fullSizeCandidates(id, sampleUrl) {
  const list = [];
  if (sampleUrl) list.push(sampleUrl.replace(/_w\d+_h\d+_/, '_'));
  list.push(`${IMG_HOST}/${id}_${id}.jpg`);
  if (sampleUrl) list.push(sampleUrl.replace(/_w\d+_h\d+_/, '_w640_h640_'));
  return [...new Set(list)];
}

async function downloadImage(id, sampleUrl) {
  for (const url of fullSizeCandidates(id, sampleUrl)) {
    try {
      const buf = await fetchWithRetry(url, { binary: true });
      const meta = await sharp(buf).metadata();
      if (meta.width && meta.width >= 150) return { buf, url, width: meta.width };
    } catch (e) {
      log('  ! ', e.message);
    }
  }
  return null;
}

async function writeVariants(buf, base, { widths = [480, 1000], maxJpg = 1600 } = {}) {
  const img = sharp(buf).rotate();
  await img.clone().resize({ width: maxJpg, withoutEnlargement: true }).jpeg({ quality: 80, mozjpeg: true }).toFile(`${base}.jpg`);
  for (const w of widths) {
    await img.clone().resize({ width: w, withoutEnlargement: true }).webp({ quality: 74 }).toFile(`${base}-${w}.webp`);
  }
}

function placeholderSvg(title, subtitle) {
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  let tiles = '';
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    const o = (x + y) % 2 ? 0.06 : 0.1;
    tiles += `<rect x="${x * 100 + (y % 2) * 50 - 50}" y="${y * 100}" width="96" height="96" rx="6" fill="#fff" opacity="${o}"/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 800" width="800" height="800" role="img" aria-label="${esc(title)}">
<rect width="800" height="800" fill="#1E2226"/>${tiles}
<rect x="0" y="560" width="800" height="240" fill="#1E2226" opacity="0.85"/>
<rect x="60" y="600" width="64" height="8" rx="4" fill="#F29A2E"/>
<text x="60" y="665" font-family="Arial, sans-serif" font-size="40" font-weight="700" fill="#fff">${esc(title)}</text>
<text x="60" y="715" font-family="Arial, sans-serif" font-size="28" fill="#B8BCC0">${esc(subtitle)}</text>
</svg>`;
}

function parseProductPage(html, url) {
  const h1 = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/);
  const title = h1 ? stripTags(h1[1]) : '';
  const ids = [];
  const urlById = {};
  const og = html.match(/property="og:image" content="(https:\/\/images\.deal\.by\/(\d+)[^"]*)"/);
  if (og) { ids.push(og[2]); urlById[og[2]] = og[1]; }
  for (const m of html.matchAll(/<img[^>]+src="(https:\/\/images\.deal\.by\/(\d+)_w\d+_h\d+_[^"]+)"[^>]*data-cspgo-image-id="(\d+)"/g)) {
    ids.push(m[3]);
    urlById[m[3]] ??= m[1];
  }
  for (const m of html.matchAll(/data-cspgo-image-id="(\d+)"/g)) ids.push(m[1]);
  let description = [];
  const d = html.indexOf('data-qaid="product_description"');
  if (d > -1) {
    const start = html.indexOf('>', d) + 1;
    const end = html.indexOf('</div>', start);
    const block = html.slice(start, end);
    description = [...block.matchAll(/<(p|li)[^>]*>([\s\S]*?)<\/\1>/g)].map((m) => stripTags(m[2])).filter(Boolean);
    if (!description.length) description = [stripTags(block)].filter(Boolean);
  }
  // Маркировки по СТБ (БР 100.30.15, П 20.10.6 …) на сайте не публикуем — см. CLAUDE.md
  const noMarks = (t) => t.replace(/\s*\((?:БРТ?|БР|П)\s*\d+[\d.]*\)|\b(?:БРТ?|БР)\s*\d+\.\d+(?:\.\d+)?|\bП\s*\d+\.\d+\.\d+/g, '');
  return { url, title, imageIds: [...new Set(ids)], urlById, description: description.map(noMarks) };
}

async function main() {
  await fs.mkdir(OUT_PRODUCTS, { recursive: true });
  await fs.mkdir(OUT_SITE, { recursive: true });
  const data = JSON.parse(await fs.readFile(PRODUCTS_JSON, 'utf8'));

  // 1. Обходим главную, каталог и страницы категорий, собираем ссылки на карточки
  const seedPaths = ['/', '/product_list'];
  const pages = {};
  for (const p of seedPaths) pages[p] = await fetchWithRetry(BASE + p);
  const groupPaths = new Set();
  for (const html of Object.values(pages)) for (const m of html.matchAll(/href="(?:https:\/\/grait-bet\.by)?(\/g\d+-[^"?#]+)"/g)) groupPaths.add(m[1]);
  for (const g of groupPaths) {
    try { pages[g] = await fetchWithRetry(BASE + g); } catch (e) { log('! категория', e.message); }
  }
  const productPaths = new Set();
  for (const html of Object.values(pages)) for (const m of html.matchAll(/href="(?:https:\/\/grait-bet\.by)?(\/p\d+-[^"?#]+\.html)"/g)) productPaths.add(m[1]);
  log(`страниц обойдено: ${Object.keys(pages).length}, карточек товаров найдено: ${productPaths.size}`);

  // 2. Парсим карточки
  const parsed = [];
  for (const p of productPaths) {
    try { parsed.push(parseProductPage(await fetchWithRetry(BASE + p), BASE + p)); } catch (e) { log('! карточка', e.message); }
  }

  // 3. Сопоставляем с products.json и качаем фото
  let ok = 0, placeholders = 0;
  for (const product of data.products) {
    if (!product.source) continue; // товар заведён через Excel, на старом сайте его не было
    const parts = product.source.match.split('|').map(norm);
    const src = parsed.find((x) => parts.every((part) => norm(x.title).includes(part)));
    const images = [];
    if (src) {
      product.source.url = src.url;
      if (src.description.length && (FORCE || !product.description || !product.description.length)) product.description = src.description;
      let n = 0;
      for (const id of src.imageIds) {
        const got = await downloadImage(id, src.urlById[id]);
        if (!got) continue;
        n++;
        const base = path.join(OUT_PRODUCTS, `${product.slug}-${n}`);
        await writeVariants(got.buf, base);
        images.push(`/images/products/${product.slug}-${n}.jpg`);
      }
      log(`✓ ${product.slug}: ${images.length} фото  ← ${src.title}`);
    } else {
      log(`✗ ${product.slug}: карточка на старом сайте не найдена`);
    }
    if (!images.length) {
      const file = `${product.slug}-1.svg`;
      await fs.writeFile(path.join(OUT_PRODUCTS, file), placeholderSvg(product.model, product.color));
      images.push(`/images/products/${file}`);
      placeholders++;
    } else ok++;
    product.images = images;
  }

  // 4. Логотип, баннеры слайдера, OG-картинка
  const home = pages['/'];
  const logo = home.match(/https:\/\/images\.deal\.by\/(\d+)_w\d+_h\d+_ooo-grajt-bet\.jpg/);
  if (logo) {
    const got = await downloadImage(logo[1], logo[0]);
    if (got) {
      await sharp(got.buf).resize({ width: 400, withoutEnlargement: true }).jpeg({ quality: 88, mozjpeg: true }).toFile(path.join(OUT_IMAGES, 'logo.jpg'));
      await sharp(got.buf).resize({ width: 400, withoutEnlargement: true }).webp({ quality: 85 }).toFile(path.join(OUT_IMAGES, 'logo.webp'));
      log('✓ логотип → public/images/logo.jpg');
    }
  } else log('! логотип не найден на главной');

  const banners = [...decode(home).matchAll(/"imageSrc":\s*"(https:\/\/images\.deal\.by\/(\d+)[^"]*)"/g)];
  let b = 0;
  for (const m of banners) {
    const got = await downloadImage(m[2], m[1]);
    if (!got) continue;
    b++;
    await writeVariants(got.buf, path.join(OUT_SITE, `banner-${b}`), { widths: [800, 1600], maxJpg: 1920 });
  }
  log(`✓ баннеров (способы оплаты): ${b}`);

  // 5. Кадры для оформления сайта — выбраны из реальных фото товаров (первое найденное)
  const SITE_PICKS = {
    hero: ['staryj-gorod-korichnevyj-3', 'staryj-gorod-oranzhevyj-2', 'staryj-gorod-seryj-1'],
    factory: ['staryj-gorod-belyj-2', 'bort-trotuarnyj-seryj-4'],
    yard: ['staryj-gorod-seryj-3', 'staryj-gorod-seryj-4'],
    pattern: ['staryj-gorod-oranzhevyj-3', 'staryj-gorod-chernyj-grafit-3'],
  };
  for (const [name, candidates] of Object.entries(SITE_PICKS)) {
    const src = candidates.map((c) => path.join(OUT_PRODUCTS, `${c}.jpg`)).find((f) => existsSync(f));
    if (!src) { log(`! нет фото для site/${name}`); continue; }
    await writeVariants(await fs.readFile(src), path.join(OUT_SITE, name), { widths: [800, 1600], maxJpg: 1920 });
    if (name === 'hero') await sharp(src).resize(1200, 630, { fit: 'cover' }).jpeg({ quality: 82, mozjpeg: true }).toFile(path.join(OUT_IMAGES, 'og-default.jpg'));
  }
  log('✓ оформление: site/hero, factory, yard, pattern + og-default.jpg');

  await fs.writeFile(PRODUCTS_JSON, JSON.stringify(data, null, 2) + '\n');
  log(`готово: товаров с фото ${ok}, с заглушкой ${placeholders}. products.json обновлён.`);
}

main().catch((e) => { console.error(e); process.exit(1); });
