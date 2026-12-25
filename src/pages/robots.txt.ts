import type { APIRoute } from 'astro';
import { company } from '../lib/data';

export const GET: APIRoute = () =>
  new Response(
    `User-agent: *
Allow: /
Disallow: /api/

Host: ${company.siteUrl.replace('https://', '')}
Sitemap: ${company.siteUrl}/sitemap.xml
`,
    { headers: { 'Content-Type': 'text/plain; charset=utf-8' } },
  );
