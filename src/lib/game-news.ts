// News of a game from its developers (Steam events, itch.io devlogs), read by npm run sync:game-news.
import { z } from 'zod';
import snapshot from '../../data/external/game-news.json' with { type: 'json' };
import manualNews from '../data/game-news-manual.json' with { type: 'json' };
import { excerpt, versionOf } from '../../scripts/game-news-core.mjs';
import { manualNewsSchema } from '../../scripts/telegram-news.mjs';

const item = z.strictObject({
  title: z.string().nullable(),
  version: z.string().nullable(),
  date: z.iso.date(),
  url: z.httpUrl(),
  excerpt: z.string().nullable(),
  /** Steam's kind of the event: a small, regular or major update, or a DLC; plain news have none. */
  kind: z.enum(['patch', 'update', 'major', 'dlc']).optional(),
  /** Language of the text when known: Steam gives the Ukrainian version where the developer wrote one. */
  language: z.enum(['uk', 'en']).optional(),
  /** Steam marks it adult-only: no title or text is kept. */
  adult: z.literal(true).optional(),
});
const source = z.strictObject({ checkedAt: z.iso.datetime(), items: z.array(item) });
const schema = z.strictObject({
  schemaVersion: z.literal(1),
  entries: z.record(z.string(), z.strictObject({ steam: source.optional(), itch: source.optional() })),
});

export type NewsItem = Omit<z.infer<typeof item>, 'kind'> & {
  source: 'steam' | 'itch' | 'telegram' | 'catalog';
  kind?: z.infer<typeof item>['kind'] | 'release';
};
export const newsKindLabels: Record<NonNullable<NewsItem['kind']>, string> = {
  major: 'Велике оновлення', update: 'Оновлення', patch: 'Невелике оновлення', dlc: 'DLC', release: 'Реліз',
};
const news = schema.parse(snapshot);
// Hand-picked posts from developers' Telegram channels (local panel, «Новини з Telegram»).
const manual = (manualNewsSchema.parse(manualNews) as { gameId: string; url: string; date: string; title: string; text: string;
  kind?: string; language: string }[]);

type GameWithRelease = { id: string; dates?: { releaseMilestone?: { date: string; kind: string; sourceUrl?: string | null } | null } | null };

/**
 * The latest news of a game from all its sources, newest first. When there are fewer than `count`, the game's
 * release (from its dates) joins them, so that later news do not read as if out of nowhere.
 */
export function newsOfGame(game: GameWithRelease, count = 3): NewsItem[] {
  const entry = Object.hasOwn(news.entries, game.id) ? news.entries[game.id] : undefined;
  const items: NewsItem[] = [
    ...(entry?.steam?.items ?? []).map(news => ({ ...news, source: 'steam' as const })),
    ...(entry?.itch?.items ?? []).map(news => ({ ...news, source: 'itch' as const })),
    ...manual.filter(news => news.gameId === game.id).map(news => ({
      source: 'telegram' as const, title: news.title, version: versionOf(news.title), date: news.date, url: news.url,
      excerpt: excerpt(news.text) || null, ...(news.kind ? { kind: news.kind as NewsItem['kind'] } : {}),
      ...(news.language === 'uk' || news.language === 'en' ? { language: news.language as 'uk' | 'en' } : {}),
    })),
  ].sort((a, b) => b.date.localeCompare(a.date)).slice(0, count);
  const release = game.dates?.releaseMilestone;
  if (items.length < count && release && /^\d{4}-\d{2}-\d{2}$/.test(release.date) && release.sourceUrl
      && !items.some(item => item.date === release.date && item.kind === 'release')) {
    items.push({
      source: 'catalog', kind: 'release', date: release.date, url: release.sourceUrl, version: null, excerpt: null,
      title: release.kind === 'full_release' ? 'Гра вийшла' : release.kind === 'version_1_0' ? 'Вийшла версія 1.0' : 'Реліз гри',
    });
    items.sort((a, b) => b.date.localeCompare(a.date));
  }
  return items;
}

/**
 * The home page's «Оновлення ігор»: the latest developer news of each game (Steam, itch.io, Telegram; not the
 * catalog's own release notes), one per game so that one busy developer does not fill the list, newest first.
 */
export function latestNewsOfGames<Game extends GameWithRelease>(games: Game[], count = 8): { game: Game; news: NewsItem }[] {
  return games
    .flatMap(game => newsOfGame(game, 1).filter(item => item.source !== 'catalog').map(news => ({ game, news })))
    .sort((a, b) => b.news.date.localeCompare(a.news.date))
    .slice(0, count);
}
