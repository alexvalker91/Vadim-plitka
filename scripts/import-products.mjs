#!/usr/bin/env node
/**
 * Загружает таблицу catalog/tovary.xlsx (и фото из catalog/photos) в src/data/products.json.
 *
 *   npm run import-products               — применить
 *   npm run import-products -- --dry-run  — только проверить и показать изменения
 *
 * Если в таблице есть хоть одна ошибка, не меняется ничего.
 * Удаление — только статусом «удалить»: пропавшая строка считается ошибкой.
 * Удалённые товары записываются в removedProducts → astro.config.mjs делает 301 на категорию.
 */
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import sharp from 'sharp';
import { paths, COLUMNS, SHEET, STATUS, GRADE, translit } from './lib/catalog.mjs';

const P = paths();
const dryRun = process.argv.includes('--dry-run');
const errors = [];
const warnings = [];
const fail = () => {
  for (const e of errors) console.error(process.env.GITHUB_ACTIONS ? `::error::${e}` : ` ✗ ${e}`);
  console.error(`\nОшибок: ${errors.length}. Ничего не изменено.`);
  process.exit(1);
};

if (!existsSync(P.xlsx)) { errors.push('Нет файла catalog/tovary.xlsx (имя должно быть именно таким)'); fail(); }
const data = JSON.parse(await fs.readFile(P.json, 'utf8'));
const wb = new ExcelJS.Workbook();
try { await wb.xlsx.readFile(P.xlsx); } catch (e) { errors.push(`Файл tovary.xlsx не читается: ${e.message}`); fail(); }
const ws = wb.getWorksheet(SHEET);
if (!ws) { errors.push(`В файле нет листа «${SHEET}»`); fail(); }

/* ---------- чтение ячеек ---------- */
const text = (cell) => {
  let v = cell?.value;
  if (v && typeof v === 'object') {
    if (v.richText) v = v.richText.map((t) => t.text).join('');
    else if ('result' in v) v = v.result;
    else if ('text' in v) v = v.text;
  }
  return v == null ? '' : String(v).replace(/\r\n?/g, '\n').trim();
};
const header = new Map();
ws.getRow(1).eachCell((c, i) => header.set(text(c).toLowerCase(), i));
for (const c of COLUMNS) if (!c.optional && !header.has(c.title.toLowerCase())) errors.push(`Нет колонки «${c.title}»`);
if (errors.length) fail();

const rows = [];
ws.eachRow((row, n) => {
  if (n === 1) return;
  const r = { n };
  for (const c of COLUMNS) r[c.key] = header.has(c.title.toLowerCase()) ? text(row.getCell(header.get(c.title.toLowerCase()))) : '';
  if (COLUMNS.some((c) => c.key !== 'status' && r[c.key])) rows.push(r);
});
if (!rows.length) { errors.push('В таблице нет ни одного товара'); fail(); }

/* ---------- проверка и сборка ---------- */
const categories = new Map(data.categories.map((c) => [c.name.toLowerCase(), c]));
const everything = [...data.products, ...(data.seconds ?? [])];
const bySlug = new Map(everything.map((p) => [p.slug, p]));
const isSecond = (r) => r.grade.toLowerCase() === GRADE.second;
const catId = (r) => categories.get(r.category.toLowerCase())?.id;
const same = (p, r) => Boolean(p.second) === isSecond(r) && p.category === catId(r) && p.model.toLowerCase() === r.model.toLowerCase()
  && String(p.thickness ?? '') === r.thickness.replace(',', '.') && p.color.toLowerCase() === r.color.toLowerCase();

// Сначала строки с кодом, затем без кода: ищем тот же товар по категории, модели, толщине и цвету
const claimed = new Set();
for (const r of rows) if (r.slug) {
  if (claimed.has(r.slug)) errors.push(`Строка ${r.n}: код «${r.slug}» уже есть выше. Для нового товара очистите колонку «Код»`);
  claimed.add(r.slug);
}
for (const r of rows) if (!r.slug) {
  const found = everything.find((p) => !claimed.has(p.slug) && same(p, r));
  if (found) { r.slug = found.slug; claimed.add(found.slug); }
}

let nextId = Math.max(0, ...everything.map((p) => p.id));
const result = [];
const removed = [];
const photoJobs = [];

for (const r of rows) {
  const at = `Строка ${r.n}${r.name ? ` («${r.name}»)` : ''}`;
  const status = (r.status || STATUS.on).toLowerCase();
  if (!Object.values(STATUS).includes(status)) { errors.push(`${at}: статус «${r.status}» — допустимо «${STATUS.on}» или «${STATUS.off}»`); continue; }
  const old = bySlug.get(r.slug);
  if (status === STATUS.off) { if (old) removed.push(old); continue; }

  if (r.grade && !Object.values(GRADE).includes(r.grade.toLowerCase())) errors.push(`${at}: сорт «${r.grade}» — допустимо «${GRADE.second}» или пусто`);
  const second = isSecond(r);
  const cat = categories.get(r.category.toLowerCase());
  if (!cat) { errors.push(`${at}: неизвестная категория «${r.category}». Есть: ${data.categories.map((c) => c.name).join('; ')}`); continue; }
  const tile = cat.type === 'tile';
  const num = (key, { required = false, int = false } = {}) => {
    const title = COLUMNS.find((c) => c.key === key).title;
    const raw = r[key].replace(/\s/g, '').replace(',', '.');
    if (!raw) { if (required) errors.push(`${at}: не заполнено «${title}»`); return null; }
    const v = Number(raw);
    if (!(v > 0) || (int && !Number.isInteger(v))) { errors.push(`${at}: «${title}» = «${r[key]}» — нужно ${int ? 'целое ' : ''}число больше нуля`); return null; }
    return Math.round(v * 1000) / 1000;
  };
  for (const key of ['model', 'name', 'color']) if (!r[key]) errors.push(`${at}: не заполнено «${COLUMNS.find((c) => c.key === key).title}»`);

  const price = num('price', { required: true });
  const oldPrice = num('oldPrice');
  if (price && oldPrice && oldPrice <= price) errors.push(`${at}: старая цена должна быть больше новой (или оставьте пустой)`);
  const thickness = num('thickness', { required: tile });
  const sqmPerRow = tile ? num('sqmPerRow', { required: true }) : null;
  const rowsPerPallet = tile ? num('rowsPerPallet', { required: true, int: true }) : null;
  const pcsPerPallet = tile ? null : num('pcsPerPallet', { required: true, int: true });
  const weight = num('weight', { required: true });

  const colorHex = r.colorHex || data.products.find((p) => p.color.toLowerCase() === r.color.toLowerCase())?.colorHex || '';
  if (r.color && !/^#[0-9a-f]{6}$/i.test(colorHex)) errors.push(`${at}: заполните «Цвет #RRGGBB», например #9A9C98`);

  // «Кирпичик 80 мм», 80, «Серый» → kirpichik-80-seryj
  const slug = r.slug || [second ? 'nekondiciya' : '', translit(r.model).replace(/-\d+-mm$/, ''), tile ? thickness : '', translit(r.color)].filter(Boolean).join('-');
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) errors.push(`${at}: код «${slug}» — только латиница, цифры и дефис`);
  if (!r.slug && (claimed.has(slug) || bySlug.has(slug))) errors.push(`${at}: получается код «${slug}», он уже занят — впишите свой в колонку «Код»`);
  if (!r.slug) claimed.add(slug);

  const specs = r.specs.split('\n').map((s) => s.trim()).filter(Boolean).map((s) => {
    const i = s.indexOf(':');
    if (i < 1) { errors.push(`${at}: характеристика «${s}» — нужно «Название: значение»`); return null; }
    return { label: s.slice(0, i).trim(), value: s.slice(i + 1).trim() };
  }).filter(Boolean);
  const sibling = data.products.find((p) => p.category === cat.id && p.model.toLowerCase() === r.model.toLowerCase())
    ?? data.products.find((p) => p.category === cat.id);

  const p = old ? structuredClone(old) : { id: ++nextId, slug };
  const set = (key, value) => { if (value === null || value === '') delete p[key]; else p[key] = value; };
  p.category = cat.id; p.model = r.model; p.name = r.name; p.color = r.color;
  set('second', second ? true : null);
  p.colorSlug = old && old.color === r.color ? old.colorSlug : translit(r.color);
  p.colorHex = colorHex;
  set('thickness', thickness);
  p.unit = tile ? 'м²' : 'пог. м';
  p.price = price && Math.round(price * 100) / 100; p.oldPrice = oldPrice && Math.round(oldPrice * 100) / 100;
  p.inStock = old?.inStock ?? true;
  set('sqmPerRow', sqmPerRow); set('rowsPerPallet', rowsPerPallet); set('pcsPerPallet', pcsPerPallet);
  set(tile ? 'weightPerSqm' : 'weightPerM', weight);
  delete p[tile ? 'weightPerM' : 'weightPerSqm'];
  set('note', r.note);
  p.specs = specs.length || old ? specs : structuredClone(sibling?.specs ?? []);
  p.images = old?.images ?? [];
  p.description = r.description.split('\n').map((s) => s.trim()).filter(Boolean);
  // некондиции без своих фото показываем фото обычного товара того же цвета (на сайте поверх — штамп)
  if (second && !old) p.images = data.products.find((x) => x.category === cat.id && x.color.toLowerCase() === r.color.toLowerCase())?.images ?? sibling?.images ?? [];

  // Фото
  const names = r.photos.split(/[,;\n]/).map((s) => s.trim()).filter(Boolean);
  if (names.length) {
    const files = names.map((name) => path.join(P.photos, path.basename(name)));
    const missing = names.filter((_, i) => !existsSync(files[i]));
    if (missing.length && old) warnings.push(`${at}: нет файлов ${missing.join(', ')} в catalog/photos — фото оставлены прежними`);
    else if (missing.length) errors.push(`${at}: нет файлов ${missing.join(', ')} в catalog/photos`);
    else {
      for (const f of files) {
        try { await sharp(f).metadata(); } catch { errors.push(`${at}: файл ${path.basename(f)} не читается как фото (сохраните в JPG)`); }
      }
      photoJobs.push({ product: p, files });
    }
  } else if (!old && !p.images.length) errors.push(`${at}: у нового товара нужно хотя бы одно фото в колонке «Фото»`);
  result.push(p);
}

const listed = new Set([...result, ...removed].map((p) => p.slug));
const gone = new Set((data.removedProducts ?? []).map((p) => p.slug));
for (const p of everything) if (!listed.has(p.slug) && !gone.has(p.slug)) errors.push(`В таблице пропал товар «${p.name}» (${p.slug}). Чтобы убрать его с сайта, верните строку и поставьте статус «${STATUS.off}»`);
for (const c of data.categories) if (!result.some((p) => !p.second && p.category === c.id)) errors.push(`В категории «${c.name}» не осталось товаров — это сломает каталог. Оставьте хотя бы один`);
if (errors.length) fail();

/* ---------- запись ---------- */
const files = [];
for (const { product, files: sources } of photoJobs) {
  const images = [];
  for (const [i, src] of sources.entries()) {
    const base = `${product.slug}-${i + 1}`;
    const img = sharp(src).rotate(); // поворот по EXIF; сами метаданные (GPS) не сохраняются
    const fit = (w) => img.clone().resize({ width: w, height: w, fit: 'inside', withoutEnlargement: true });
    files.push([`${base}.jpg`, await fit(1600).jpeg({ quality: 82, mozjpeg: true }).toBuffer()]);
    for (const w of [480, 1000]) files.push([`${base}-${w}.webp`, await fit(w).webp({ quality: 76 }).toBuffer()]);
    images.push(`/images/products/${base}.jpg`);
  }
  product.images = images;
}

const removedList = new Map((data.removedProducts ?? []).map((p) => [p.slug, p]));
// у некондиции нет своих страниц, перенаправлять нечего
for (const p of removed.filter((x) => !x.second)) removedList.set(p.slug, { slug: p.slug, category: p.category, ...(p.source?.url ? { sourceUrl: p.source.url } : {}) });
for (const p of result) removedList.delete(p.slug);

const next = { ...data, products: result.filter((p) => !p.second) };
const seconds = result.filter((p) => p.second);
if (seconds.length) next.seconds = seconds;
else delete next.seconds;
if (removedList.size) next.removedProducts = [...removedList.values()];
else delete next.removedProducts;

const added = result.filter((p) => !bySlug.has(p.slug));
const changed = result.filter((p) => bySlug.has(p.slug) && JSON.stringify(p) !== JSON.stringify(bySlug.get(p.slug)));
const photosChanged = [];
for (const [name, buf] of files) {
  const file = path.join(P.images, name);
  if (!existsSync(file) || !(await fs.readFile(file)).equals(buf)) photosChanged.push([file, buf]);
}
const dirty = JSON.stringify(next) !== JSON.stringify(data) || photosChanged.length > 0;

for (const w of warnings) console.log(process.env.GITHUB_ACTIONS ? `::warning::${w}` : ` ! ${w}`);
for (const p of added) console.log(` + новый: ${p.name} → ${p.second ? 'вкладка «Некондиция»' : `/product/${p.slug}/`}`);
for (const p of changed) console.log(` ~ изменён: ${p.name}`);
for (const p of removed) console.log(` − удалён: ${p.name}${p.second ? '' : ' (со старого адреса будет 301 на категорию)'}`);
if (!dirty) console.log('Изменений нет.');
else if (dryRun) console.log('\n--dry-run: файлы не изменены.');
else {
  next.updatedAt = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Minsk' });
  await fs.mkdir(P.images, { recursive: true });
  for (const [file, buf] of photosChanged) await fs.writeFile(file, buf);
  await fs.writeFile(P.json, JSON.stringify(next, null, 2) + '\n');
  console.log(`\nГотово: товаров на сайте ${next.products.length}, некондиция: ${seconds.length}.`);
}
