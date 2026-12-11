/**
 * Whether the catalog shows each game's balance of points (the badge on its card and the «За балансом балів» sort).
 * Off: the points were for checking the statements, readers would only be distracted. They still order the default
 * view («Спочатку без застережень»). Set to true to bring them back.
 */
export const showBalancePoints = false;

const catalogSortKeys = ['warning', 'balance', 'rating', 'updated', 'title', 'year'] as const;
type CatalogSort = typeof catalogSortKeys[number];
export const defaultCatalogSort: CatalogSort = 'warning';

type SortableCard = {
  name: string;
  updated: string;
  year: number;
  /** Negative points: games without them come first in the default view. */
  negative: number;
  balance: number;
  /** Place by rating (ratingRank); -1 when there is none or too few reviews for it to mean much. */
  ratingRank?: number;
  /** How many reviews and ratings the overall figure counts. */
  ratingCount?: number;
};

/**
 * A rating for ordering: the lower bound of the Wilson interval (95 %) of the share of positive ratings, 0–100.
 * 97 % of 157 reviews comes before 100 % of 6: the more ratings, the surer the figure.
 */
export function ratingRank(percent: number, count: number) {
  if (count <= 0) return -1;
  const p = percent / 100;
  const z = 1.96;
  const z2 = z * z;
  const bound = (p + z2 / (2 * count) - z * Math.sqrt((p * (1 - p) + z2 / (4 * count)) / count)) / (1 + z2 / count);
  return Math.round(bound * 10000) / 100;
}

export function getCatalogSort(value: string | null): CatalogSort {
  return catalogSortKeys.find(key => key === value) ?? defaultCatalogSort;
}

export function compareCatalogCards(a: SortableCard, b: SortableCard, sort: CatalogSort) {
  const titleOrder = () => a.name.localeCompare(b.name, 'uk');
  if (sort === 'title') return titleOrder();
  // Rated games first, best first by ratingRank; those with few ratings next (more ratings first), then the rest by title.
  if (sort === 'rating') return (b.ratingRank ?? -1) - (a.ratingRank ?? -1) || (b.ratingCount ?? 0) - (a.ratingCount ?? 0) || titleOrder();
  if (sort === 'updated') return b.updated.localeCompare(a.updated) || titleOrder();
  const yearOrder = () => b.year - a.year || titleOrder();
  if (sort === 'balance') return b.balance - a.balance || yearOrder();
  if (sort === 'warning') return Number(a.negative > 0) - Number(b.negative > 0) || b.balance - a.balance || yearOrder();
  return yearOrder();
}
