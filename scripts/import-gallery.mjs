#!/usr/bin/env node
/**
 * Импорт фото «Наши работы» в галерею сайта.
 *
 *   npm run import-gallery -- "/Users/.../Фото объектов"          — добавить новые фото
 *   npm run import-gallery -- "/Users/.../Фото объектов" --replace — заменить всю галерею
 *
 * Для каждого фото: поворот по EXIF, удаление метаданных (в т.ч. GPS),
 * public/images/gallery/work-NN.jpg (до 1600 px) + -480.webp + -1000.webp,
 * запись в src/data/gallery.json (подписи, уже вписанные вручную, сохраняются).
 */
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'public/images/gallery');
const JSON_PATH = path.join(ROOT, 'src/data/gallery.json');
const EXT = /\.(jpe?g|png|webp|heic|heif|tiff?)$/i;

const args = process.argv.slice(2);
const replace = args.includes('--replace');
const dir = args.find((a) => !a.startsWith('--'));
if (!dir || !existsSync(dir)) {
  console.error('Укажите папку с фото: npm run import-gallery -- "/путь/к/папке"');
  process.exit(1);
}

const walk = async (d) => (await fs.readdir(d, { withFileTypes: true })).flatMap((e) => e.name.startsWith('.') ? [] : e.isDirectory() ? [] : [path.join(d, e.name)]);
const files = (await walk(dir)).filter((f) => EXT.test(f)).sort((a, b) => a.localeCompare(b, 'ru', { numeric: true }));
if (!files.length) { console.error('В папке нет фото (jpg, png, webp, heic).'); process.exit(1); }

await fs.mkdir(OUT, { recursive: true });
const data = JSON.parse(await fs.readFile(JSON_PATH, 'utf8'));
if (replace) {
  for (const f of await fs.readdir(OUT)) if (f.startsWith('work-')) await fs.unlink(path.join(OUT, f));
  data.items = [];
}
const known = new Set(data.items.map((i) => i.source));
let n = data.items.reduce((m, i) => Math.max(m, Number(i.id.replace('work-', '')) || 0), 0);
let added = 0, skipped = 0, failed = 0;

for (const file of files) {
  const stat = await fs.stat(file);
  const source = `${path.basename(file)}:${stat.size}`;
  if (known.has(source)) { skipped++; continue; }
  try {
    const img = sharp(file, { failOn: 'none' }).rotate();
    const meta = await img.clone().metadata();
    if (!meta.width || meta.width < 300) { console.log(`  пропуск (слишком маленькое): ${path.basename(file)}`); skipped++; continue; }
    const id = `work-${String(++n).padStart(2, '0')}`;
    const base = path.join(OUT, id);
    const full = await img.clone().resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 80, mozjpeg: true }).toFile(`${base}.jpg`);
    for (const w of [480, 1000]) await img.clone().resize({ width: w, height: w, fit: 'inside', withoutEnlargement: true }).webp({ quality: 74 }).toFile(`${base}-${w}.webp`);
    data.items.push({ id, src: `/images/gallery/${id}.jpg`, width: full.width, height: full.height, alt: `Укладка тротуарной плитки Grait-Bet — объект ${n}`, caption: '', source });
    added++;
    console.log(`  ✓ ${path.basename(file)} → ${id}.jpg (${full.width}×${full.height})`);
  } catch (e) {
    failed++;
    console.log(`  ✗ не удалось обработать ${path.basename(file)}: ${e.message}`);
  }
}
await fs.writeFile(JSON_PATH, JSON.stringify(data, null, 2) + '\n');
console.log(`\nГотово: добавлено ${added}, пропущено ${skipped}, ошибок ${failed}. Всего в галерее: ${data.items.length}.`);
if (failed) console.log('Подсказка: HEIC с iPhone может не читаться — экспортируйте такие фото в JPG.');
