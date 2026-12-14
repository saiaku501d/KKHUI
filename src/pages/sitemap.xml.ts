// sitemap.xml without a package: the main pages, every game and developer, with when their record last changed.
// Built only when the site knows its address (SITE_URL); otherwise it is an empty list.
import type { APIRoute } from 'astro';
import { systemPages } from '../lib/system-pages.ts';
import games from '../data/games.json' with { type: 'json' };
import developers from '../data/developers.json' with { type: 'json' };
import news from '../data/catalog-news.json' with { type: 'json' };

const escape = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;');

export const GET: APIRoute = ({ site }) => {
  const pages: { path: string; lastmod?: string }[] = [
    { path: '/' }, { path: '/games/' }, { path: '/developers/' }, { path: '/news/' }, { path: '/about/' }, { path: '/warnings/' }, { path: '/rights-holders/' }, { path: '/export/' }, ...systemPages.map(name => ({ path: `/${name}/` })),
    ...(news as { slug: string; date: string; updatedAt?: string; draft?: boolean }[]).filter(item => !item.draft)
      .map(item => ({ path: `/news/${item.slug}/`, lastmod: item.updatedAt?.slice(0, 10) ?? item.date })),
    ...(games as { slug: string; updatedAt?: string; createdAt?: string }[]).map(game => ({ path: `/games/${game.slug}/`, lastmod: game.updatedAt ?? game.createdAt })),
    ...(developers as { slug: string; updatedAt?: string; createdAt?: string }[]).map(developer => ({ path: `/developers/${developer.slug}/`, lastmod: developer.updatedAt ?? developer.createdAt })),
  ];
  const urls = site ? pages.map(page => `  <url><loc>${escape(new URL(page.path, site).href)}</loc>${page.lastmod ? `<lastmod>${page.lastmod}</lastmod>` : ''}</url>`) : [];
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}${urls.length ? '\n' : ''}</urlset>\n`,
    { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
};
