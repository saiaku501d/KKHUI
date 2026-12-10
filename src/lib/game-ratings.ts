// Ratings of a game from Steam and itch.io (npm run sync:ratings → data/external/game-ratings.json).
import snapshot from '../../data/external/game-ratings.json' with { type: 'json' };
import { itchPercent, overallRating, ratingsSnapshotSchema, steamScoreLabels } from '../../scripts/game-ratings-core.mjs';

const ratings = ratingsSnapshotSchema.parse(snapshot);

/** Below this many reviews and ratings together the overall figure says little: it is shown as «мало оцінок». */
export const ratingMinimum = 5;

export type GameRating = {
  overall: { percent: number; count: number } | null;
  /** text: «97% · 157 відгуків»; hint: the source's own figure and words, shown on hover («Дуже позитивні: 97% позитивних», «★ 4,6 з 5»). */
  sources: { source: 'steam' | 'itch'; text: string; hint: string; count: number; url?: string }[];
};

const plural = (count: number, [one, few, many]: [string, string, string]) => {
  const tens = count % 100;
  const units = count % 10;
  return tens >= 11 && tens <= 14 ? many : units === 1 ? one : units >= 2 && units <= 4 ? few : many;
};
const number = (value: number) => value.toLocaleString('uk-UA');

/** A game's rating: the overall figure and what each source says; null when no source has one. */
export function ratingOfGame(gameId: string, steamAppId?: string | number | null): GameRating | null {
  const entry = Object.hasOwn(ratings.entries, gameId) ? ratings.entries[gameId] : undefined;
  if (!entry) return null;
  const sources: GameRating['sources'] = [];
  if (entry.steam) {
    const { count, percent } = entry.steam;
    const label = entry.steam.score ? (steamScoreLabels as Record<number, string>)[entry.steam.score] : null;
    const reviews = `${number(count)} ${plural(count, ['відгук', 'відгуки', 'відгуків'])}`;
    sources.push({ source: 'steam', count,
      ...(steamAppId != null ? { url: `https://store.steampowered.com/app/${steamAppId}/#app_reviews_hash` } : {}),
      text: `${percent}% · ${reviews}`,
      hint: `${label ? `${label}: ` : ''}${percent}% позитивних` });
  }
  if (entry.itch) {
    const { average, count } = entry.itch;
    const ratings = `${number(count)} ${plural(count, ['оцінка', 'оцінки', 'оцінок'])}`;
    sources.push({ source: 'itch', count, url: entry.itch.url,
      text: `${itchPercent(average)}% · ${ratings}`,
      hint: `★ ${average.toFixed(1).replace('.', ',')} з 5` });
  }
  return { overall: overallRating(entry), sources };
}

/** Where a game's overall figure falls: the badge colour on its page and the catalog's rating filter. */
export const ratingGroups = {
  good: 'Позитивні (від 70%)',
  mixed: 'Змішані (40–69%)',
  poor: 'Негативні (нижче 40%)',
  few: 'Мало оцінок',
  none: 'Без оцінок',
} as const;
export type RatingGroup = keyof typeof ratingGroups;

export function ratingGroupOf(rating: GameRating | null): RatingGroup {
  if (!rating?.overall) return 'none';
  if (rating.overall.count < ratingMinimum) return 'few';
  return rating.overall.percent >= 70 ? 'good' : rating.overall.percent >= 40 ? 'mixed' : 'poor';
}
