// robots.txt: the whole catalog may be indexed, except the pages of single edits; the sitemap is named when the site
// knows its address (SITE_URL).
import type { APIRoute } from 'astro';

export const GET: APIRoute = ({ site }) => new Response([
  'User-agent: *',
  'Allow: /',
  'Disallow: /edits/',
  ...(site ? ['', `Sitemap: ${new URL('/sitemap.xml', site).href}`] : []),
  '',
].join('\n'), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
