// @ts-check
import { defineConfig } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const products = JSON.parse(fs.readFileSync(new URL('./src/data/products.json', import.meta.url), 'utf8'));

/** 301-редиректы со старых адресов Deal.by → новые страницы (сохраняем позиции в поиске). */
function dealRedirects() {
  return {
    name: 'grait-deal-redirects',
    hooks: {
      'astro:build:done': ({ dir }) => {
        const out = fileURLToPath(dir);
        const file = path.join(out, '.htaccess');
        const rules = [
          '# --- 301 со старого сайта на Deal.by (генерируется при сборке, astro.config.mjs) ---',
          'RewriteEngine On',
          'RewriteRule ^product_list/?$ /catalog/ [R=301,L]',
          'RewriteRule ^price_lists/?$ /price/ [R=301,L]',
          'RewriteRule ^about_us/?$ /about/ [R=301,L]',
          'RewriteRule ^testimonials/?$ /#reviews [R=301,NE,L]',
          'RewriteRule ^shopping_cart.*$ /catalog/ [R=301,L]',
        ];
        for (const c of products.categories) if (c.deal) rules.push(`RewriteRule ^${c.deal.slice(1)}.*$ /catalog/${c.slug}/ [R=301,L]`);
        for (const p of products.products) {
          const m = p.source?.url?.match(/\/(p\d+)-/);
          if (m) rules.push(`RewriteRule ^${m[1]}-.*\\.html$ /product/${p.slug}/ [R=301,L]`);
        }
        const base = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
        fs.writeFileSync(file, base.replace('# @@DEAL_REDIRECTS@@', rules.join('\n')));
      },
    },
  };
}

export default defineConfig({
  site: 'https://grait-bet.by',
  trailingSlash: 'ignore',
  build: { format: 'directory', inlineStylesheets: 'auto' },
  compressHTML: true,
  prefetch: { prefetchAll: false, defaultStrategy: 'hover' },
  integrations: [dealRedirects()],
  vite: { plugins: [tailwindcss()] },
});
