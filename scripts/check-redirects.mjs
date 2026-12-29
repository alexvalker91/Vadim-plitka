#!/usr/bin/env node
// Проверка переезда: каждый адрес старого сайта (scripts/old-urls.txt) должен либо
// существовать на новом сайте, либо вести 301-редиректом из dist/.htaccess на существующую страницу.
// Правила RewriteRule применяются так же, как в Apache (.htaccess в корне, путь без ведущего «/»).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const ht = fs.readFileSync(path.join(DIST, '.htaccess'), 'utf8');
const rules = [...ht.matchAll(/^RewriteRule\s+(\S+)\s+(\S+)\s+\[([^\]]+)\]/gm)]
  .map(([, re, to, flags]) => ({ re: new RegExp(re), to, flags }))
  .filter((r) => /R=301/.test(r.flags) && r.re.source !== '^');
const exists = (p) => {
  const clean = p.split('#')[0];
  const f = path.join(DIST, clean);
  return (fs.existsSync(f) && fs.statSync(f).isFile()) || fs.existsSync(path.join(f, 'index.html'));
};
const urls = fs.readFileSync(path.join(ROOT, 'scripts/old-urls.txt'), 'utf8').split('\n').filter((l) => l && !l.startsWith('#'));
// Товары, удалённые через Excel, тоже не должны отдавать 404
const { removedProducts = [] } = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/products.json'), 'utf8'));
urls.push(...removedProducts.map((p) => `https://grait-bet.by/product/${p.slug}/`));
let bad = 0;
for (const u of urls) {
  const p = new URL(u).pathname;
  const rule = rules.find((r) => r.re.test(p.slice(1)));
  let status;
  if (rule) {
    const target = p.slice(1).replace(rule.re, rule.to);
    status = exists(target) ? `301 → ${target}` : `✗ 301 → ${target} (страницы нет!)`;
  } else status = exists(p) ? '200 (есть на новом сайте)' : '✗ 404 — нет ни страницы, ни редиректа';
  if (status.startsWith('✗')) bad++;
  console.log(`${status.startsWith('✗') ? '✗' : '✓'} ${p.padEnd(52)} ${status.replace(/^✗ /, '')}`);
}
console.log(bad ? `\nПроблем: ${bad}` : `\n✓ Все ${urls.length} адресов старого сайта сохранены`);
process.exit(bad ? 1 : 0);
