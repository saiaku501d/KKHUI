// Reviews of the Steam curator «Кривавий GameDev» for catalog games (npm run sync:steam-curator →
// data/external/steam-curator.json): the statements of a game, the catalog's filter and the data export read them here.
import snapshot from '../../data/external/steam-curator.json' with { type: 'json' };
import { curator, curatorSnapshotSchema } from '../../scripts/steam-curator-core.mjs';
import type { CuratorReview } from './warning-scores';

export const curatorReviews = curatorSnapshotSchema.parse(snapshot) as { checkedAt: string | null; entries: Record<string, CuratorReview> };
export const curatorName: string = curator.name;
export const curatorUrl: string = curator.url;

export const curatorRatingLabels: Record<CuratorReview['rating'] | 'none', string> = {
  recommended: 'Рекомендує',
  informational: 'Інформаційний відгук',
  not_recommended: 'Не рекомендує',
  none: 'Без відгуку',
};

/** The curator's review of a game, while it is about the game's current Steam app (as for its statements). */
export function curatorReviewOf(game: { id: string; steam?: { appId?: string | number | null } | null }): CuratorReview | null {
  const review = Object.hasOwn(curatorReviews.entries, game.id) ? curatorReviews.entries[game.id] : undefined;
  return review && game.steam?.appId != null && review.appId === String(game.steam.appId) ? review : null;
}

/** The filter value of a game: the review's kind, or «none». */
export const curatorFilterValue = (game: Parameters<typeof curatorReviewOf>[0]) => curatorReviewOf(game)?.rating ?? 'none';
