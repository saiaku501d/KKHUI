/** Dates of editorial catalog records, NOT game development/release activity. */
export interface CatalogTimestamped { updatedAt?: string | null; createdAt?: string | null }

export function validCatalogDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function catalogDate(record: CatalogTimestamped): { date: string; kind: 'updated' | 'created' } | null {
  if (validCatalogDate(record.updatedAt)) return { date: record.updatedAt, kind: 'updated' };
  if (validCatalogDate(record.createdAt)) return { date: record.createdAt, kind: 'created' };
  return null;
}

export function formatCatalogDate(date: string): string {
  if (!validCatalogDate(date)) return '';
  return new Intl.DateTimeFormat('uk-UA', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(`${date}T00:00:00.000Z`));
}

export function sortCatalogDate(record: CatalogTimestamped): string {
  return catalogDate(record)?.date ?? '';
}
