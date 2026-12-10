// Ratings of a game: read from Steam, itch.io, DLsite and F95zone (npm run sync:ratings → data/external/game-ratings.json)
// and added by hand in the game editor (games.json, field ratings).
import snapshot from '../../data/external/game-ratings.json' with { type: 'json' };
import { itchPercent, overallRating, ratingParts, ratingsSnapshotSchema, steamScoreLabels } from '../../scripts/game-ratings-core.mjs';

const ratings = ratingsSnapshotSchema.parse(snapshot);
export { itchPercent };

/** Below this many reviews and ratings together the overall figure says little: it is shown as «мало оцінок». */
export const ratingMinimum = 5;

export type GameRating = {
  overall: { percent: number; count: number } | null;
  /**
   * One row per source. text: «97% · 157 відгуків»; hint: the source's own figure, shown on hover
   * («Дуже позитивні: 97% позитивних», «★ 4,6 з 5»); label: the source's name when it is not a known platform.
   */
  sources: { source: string; label?: string; text: string; hint: string; count: number; url?: string }[];
};

/** What ratingOfGame needs of a game. */
export type RatedGame = { id: string; steam?: { appId?: string | number | null } | null; ratings?: unknown[] };

const plural = (count: number, [one, few, many]: [string, string, string]) => {
  const tens = count % 100;
  const units = count % 10;
  return tens >= 11 && tens <= 14 ? many : units === 1 ? one : units >= 2 && units <= 4 ? few : many;
};
const number = (value: number) => value.toLocaleString('uk-UA');
const nouns: Record<string, [string, string, string]> = {
  reviews: ['відгук', 'відгуки', 'відгуків'], ratings: ['оцінка', 'оцінки', 'оцінок'], votes: ['голос', 'голоси', 'голосів'],
};
const dayMonthYear = (date: string) => date.split('-').reverse().join('.');

/** A game's rating: the overall figure and what each source says; null when no source has one. */
export function ratingOfGame(game: RatedGame): GameRating | null {
  const entry = Object.hasOwn(ratings.entries, game.id) ? ratings.entries[game.id] : undefined;
  const manual = Array.isArray(game.ratings) ? game.ratings : [];
  const parts = ratingParts(entry, manual);
  if (!parts.length) return null;
  const appId = game.steam?.appId;
  const sources: GameRating['sources'] = parts.map(part => {
    const counted = `${number(part.count)} ${plural(part.count, nouns[part.kind])}`;
    const percent = Math.round(part.percent);
    const steamLabel = part.platform === 'steam' && part.score ? (steamScoreLabels as Record<number, string>)[part.score] : null;
    const hint = part.platform === 'steam' && !part.label
      ? `${steamLabel ? `${steamLabel}: ` : ''}${percent}% позитивних`
      : [part.own, part.observedOn ? `станом на ${dayMonthYear(part.observedOn)}` : ''].filter(Boolean).join(' · ');
    const url = part.platform === 'steam' && !part.label
      ? (appId != null ? `https://store.steampowered.com/app/${appId}/#app_reviews_hash` : undefined)
      : part.url;
    return { source: part.platform, ...(part.label ? { label: part.label } : {}), count: part.count,
      text: `${percent}% · ${counted}`, hint, ...(url ? { url } : {}) };
  });
  return { overall: overallRating(entry, manual), sources };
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
