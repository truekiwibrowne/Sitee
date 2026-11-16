// /sitemap.xml for the Astro site, built from the pages that are ready. (The live Coming soon
// page has its own hand-written sitemap in apps/site/coming-soon.)
import type { APIRoute } from 'astro';
import { PAGES } from '../site.config';

export const GET: APIRoute = ({ site }) => {
  const today = new Date().toISOString().slice(0, 10);
  const urls = PAGES.filter((p) => p.ready)
    .map((p) => `  <url><loc>${new URL(p.href, site).href}</loc><lastmod>${today}</lastmod></url>`)
    .join('\n');
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`, {
    headers: { 'Content-Type': 'application/xml' },
  });
};
