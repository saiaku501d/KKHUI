// Ratings of a game from Steam and itch.io (npm run sync:ratings → data/external/game-ratings.json).
import snapshot from '../../data/external/game-ratings.json' with { type: 'json' };
import { overallRating, ratingsSnapshotSchema, steamScoreLabels } from '../../scripts/game-ratings-core.mjs';

const ratings = ratingsSnapshotSchema.parse(snapshot);

/** Below this many reviews and ratings together the overall figure says little: it is shown as «мало оцінок». */
export const ratingMinimum = 5;

export type GameRating = {
  overall: { percent: number; count: number } | null;
  sources: { source: 'steam' | 'itch'; text: string; count: number; url?: string }[];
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
    const total = entry.steam.positive + entry.steam.negative;
    const label = entry.steam.score ? (steamScoreLabels as Record<number, string>)[entry.steam.score] : null;
    sources.push({ source: 'steam', count: total,
      ...(steamAppId != null ? { url: `https://store.steampowered.com/app/${steamAppId}/#app_reviews_hash` } : {}),
      text: `${Math.round(entry.steam.positive / total * 100)}% позитивних${label ? ` (${label.toLocaleLowerCase('uk')})` : ''} · ${number(total)} ${plural(total, ['відгук', 'відгуки', 'відгуків'])}` });
  }
  if (entry.itch) {
    sources.push({ source: 'itch', count: entry.itch.count, url: entry.itch.url,
      text: `★ ${entry.itch.average.toFixed(1).replace('.', ',')} з 5 · ${number(entry.itch.count)} ${plural(entry.itch.count, ['оцінка', 'оцінки', 'оцінок'])}` });
  }
  return { overall: overallRating(entry), sources };
}
