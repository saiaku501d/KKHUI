// News of the catalog itself (src/data/catalog-news.json, written in the local panel): published items, newest first.
import news from '../data/catalog-news.json' with { type: 'json' };
import { catalogNewsSchema } from '../../scripts/catalog-news-core.mjs';
import { newsExcerpt, renderNewsMarkup } from '../../scripts/news-markup.js';

export type CatalogNews = { id: string; slug: string; title: string; date: string; body: string; createdAt: string; updatedAt?: string };

/** Published news (drafts left out), newest first; on the same day the one written later comes first. */
export const catalogNews: CatalogNews[] = catalogNewsSchema.parse(news)
  .filter(item => !item.draft)
  .toSorted((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));

/** «10 грудня 2026». */
export const newsDate = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString('uk-UA', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).replace(/\s*р\.$/, '');

export { newsExcerpt, renderNewsMarkup };
