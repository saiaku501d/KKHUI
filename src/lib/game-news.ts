// News of a game from its developers (Steam announcements, itch.io devlogs), read by npm run sync:game-news.
import { z } from 'zod';
import snapshot from '../../data/external/game-news.json' with { type: 'json' };

const item = z.strictObject({
  title: z.string().nullable(),
  version: z.string().nullable(),
  date: z.iso.date(),
  url: z.httpUrl(),
  excerpt: z.string().nullable(),
  /** Steam marks it adult-only: no title or text is kept. */
  adult: z.literal(true).optional(),
});
const source = z.strictObject({ checkedAt: z.iso.datetime(), items: z.array(item) });
const schema = z.strictObject({
  schemaVersion: z.literal(1),
  entries: z.record(z.string(), z.strictObject({ steam: source.optional(), itch: source.optional() })),
});

export type NewsItem = z.infer<typeof item> & { source: 'steam' | 'itch' };
const news = schema.parse(snapshot);

/** The latest news of a game from all its sources, newest first. */
export function newsOfGame(gameId: string, count = 3): NewsItem[] {
  const entry = Object.hasOwn(news.entries, gameId) ? news.entries[gameId] : undefined;
  return [
    ...(entry?.steam?.items ?? []).map(news => ({ ...news, source: 'steam' as const })),
    ...(entry?.itch?.items ?? []).map(news => ({ ...news, source: 'itch' as const })),
  ].sort((a, b) => b.date.localeCompare(a.date)).slice(0, count);
}
