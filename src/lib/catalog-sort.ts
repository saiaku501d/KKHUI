const catalogSortKeys = ['warning', 'balance', 'updated', 'title', 'year'] as const;
type CatalogSort = typeof catalogSortKeys[number];
export const defaultCatalogSort: CatalogSort = 'warning';

type SortableCard = {
  name: string;
  updated: string;
  year: number;
  /** Negative points: games without them come first in the default view. */
  negative: number;
  balance: number;
};

export function getCatalogSort(value: string | null): CatalogSort {
  return catalogSortKeys.find(key => key === value) ?? defaultCatalogSort;
}

export function compareCatalogCards(a: SortableCard, b: SortableCard, sort: CatalogSort) {
  const titleOrder = () => a.name.localeCompare(b.name, 'uk');
  if (sort === 'title') return titleOrder();
  if (sort === 'updated') return b.updated.localeCompare(a.updated) || titleOrder();
  const yearOrder = () => b.year - a.year || titleOrder();
  if (sort === 'balance') return b.balance - a.balance || yearOrder();
  if (sort === 'warning') return Number(a.negative > 0) - Number(b.negative > 0) || b.balance - a.balance || yearOrder();
  return yearOrder();
}
