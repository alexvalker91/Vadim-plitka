#!/usr/bin/env node
// Проверка собранного сайта: битые внутренние ссылки, отсутствующие картинки/скрипты, внешние зависимости от deal.by.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
if (!fs.existsSync(DIST)) { console.error('Нет dist/ — сначала npm run build'); process.exit(1); }
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const files = walk(DIST);
const html = files.filter((f) => f.endsWith('.html'));
const exists = (url) => {
  const clean = decodeURIComponent(url.split('#')[0].split('?')[0]);
  if (!clean || clean === '/') return true;
  const p = path.join(DIST, clean);
  return fs.existsSync(p) && fs.statSync(p).isFile() ? true : fs.existsSync(path.join(p, 'index.html'));
};
const problems = [];
let checked = 0;
for (const f of html) {
  const src = fs.readFileSync(f, 'utf8');
  const page = '/' + path.relative(DIST, f).replace(/index\.html$/, '');
  // ссылка на отзывы Deal.by допустима; запрещены картинки/скрипты с deal.by и ссылки на старый сайт
  if (/images\.deal\.by|my\.deal\.by|src="https?:\/\/[^"]*deal\.by/.test(src)) problems.push(`${page}: зависимость от deal.by`);
  const refs = [...src.matchAll(/(?:href|src)="([^"]+)"/g), ...src.matchAll(/srcset="([^"]+)"/g)].flatMap((m) =>
    m[0].startsWith('srcset') ? m[1].split(',').map((s) => s.trim().split(' ')[0]) : [m[1]]);
  for (const r of refs) {
    if (!r.startsWith('/') || r.startsWith('//') || r.startsWith('/api/')) continue;
    checked++;
    if (!exists(r)) problems.push(`${page}: битая ссылка ${r}`);
  }
  if ((src.match(/<h1[\s>]/g) || []).length !== 1) problems.push(`${page}: H1 должно быть ровно одно`);
  if (!/<link rel="canonical"/.test(src)) problems.push(`${page}: нет canonical`);
}
const titles = new Map();
for (const f of html) {
  const t = fs.readFileSync(f, 'utf8').match(/<title>([^<]*)<\/title>/)?.[1];
  if (titles.has(t)) problems.push(`дубль title: ${t}`); else titles.set(t, f);
}
console.log(`HTML-страниц: ${html.length}, проверено ссылок: ${checked}`);
if (problems.length) { console.log(`Проблем: ${problems.length}`); problems.forEach((p) => console.log(' ✗ ' + p)); process.exit(1); }
console.log('✓ Битых ссылок, отсутствующих картинок и зависимостей от deal.by нет');
