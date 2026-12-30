// Data export («Експорт даних», /export/): what a field and a row are, the profiles that tick fields, filtering and
// the CSV and JSON files. Pure functions, shared by the page's script and the tests; the rows are built at build time
// in src/lib/catalog-export.ts.
import { parseSearch, type SearchTexts } from './catalog-search.ts';
import { foundBySearch } from './search-texts.ts';

/** One entry of a list value: a link («Steam: https://…») or a line of text. */
export type ExportItem = { text: string; url?: string; /** Steam's own page says the same. */ steam?: true };
export type ExportValue = string | number | boolean | null | string[] | ExportItem[];

export type ExportField = {
  /** A stable key: the JSON key and the CSV header with «ключі». */
  id: string;
  label: string;
  section: string;
  /** raw: facts from the sources (stores, the developer's pages); catalog: what the catalog itself adds or decides. */
  origin: 'raw' | 'catalog';
  /** Steam's page of the game gives the same: left out by «Не повторювати Steam» for games with a Steam page. */
  steam?: true;
  /** In the minimal profile. */
  minimal?: true;
  /** Names the record: in every profile. */
  core?: true;
  /** The value (or its items) is an address; one on this site is written as a path and gets the site's address. */
  url?: true;
  hint?: string;
};

export type ExportRow = {
  values: Record<string, ExportValue>;
  /** Values the filters look at: group id → the row's values in it. */
  facets: Record<string, string[]>;
  /** What the search looks through (src/lib/search-texts.ts), as in the catalogs. */
  search?: SearchTexts;
  /** When the record last changed (ISO date or time), for «Змінено після». */
  changed: string;
  /** The game has a Steam page: what Steam says can be left out. */
  hasSteam: boolean;
};

export type FilterOption = { value: string; label: string; count: number };
export type FilterGroup = { id: string; label: string; options: FilterOption[]; /** Many options: folded by default. */ long?: true };

export type ExportEntity = {
  key: 'games' | 'developers';
  label: string;
  fields: ExportField[];
  rows: ExportRow[];
  filters: FilterGroup[];
};

export type ExportProfileId = 'minimal' | 'raw' | 'catalog' | 'all';
export type ExportProfile = { id: ExportProfileId; label: string; description: string; skipSteam: boolean };

export const exportProfiles: ExportProfile[] = [
  { id: 'minimal', label: 'Мінімальний', skipSteam: true,
    description: 'Назва, розробники й посилання.' },
  { id: 'raw', label: 'Сирі дані', skipSteam: false,
    description: 'Факти з джерел — крамниць і сторінок розробників — без того, що додає каталог.' },
  { id: 'catalog', label: 'Каталог', skipSteam: false,
    description: 'Те, що додає каталог: сторінки, теги, вміст, оцінки, твердження, описи й матеріали.' },
  { id: 'all', label: 'Усе', skipSteam: false, description: 'Усі поля.' },
];

/** The fields a profile ticks. */
export function profileFields(profile: ExportProfileId, fields: ExportField[]): string[] {
  const picked = fields.filter(field => {
    if (profile === 'all' || field.core) return true;
    if (profile === 'minimal') return Boolean(field.minimal);
    if (profile === 'raw') return field.origin === 'raw';
    return field.origin === 'catalog';
  });
  return picked.map(field => field.id);
}

/** groups: in each, any of these values (✓); exclude: none of these (✕). */
export type ExportFilter = { groups: Record<string, string[]>; exclude?: Record<string, string[]>; changedSince?: string; query?: string };

/** Rows that pass every filter group with something chosen (any of its chosen values) and the date. */
export function filterRows(rows: ExportRow[], filter: ExportFilter): ExportRow[] {
  const groups = Object.entries(filter.groups).filter(([, values]) => values.length);
  const excluded = Object.entries(filter.exclude ?? {}).filter(([, values]) => values.length);
  // Word by word, in Cyrillic or Latin letters (src/lib/catalog-search.ts): the catalog's «q» finds the same records here.
  const terms = parseSearch(filter.query ?? '');
  return rows.filter(row => groups.every(([id, values]) => (row.facets[id] ?? []).some(value => values.includes(value)))
    && excluded.every(([id, values]) => !(row.facets[id] ?? []).some(value => values.includes(value)))
    && (!filter.changedSince || row.changed.slice(0, 10) >= filter.changedSince)
    && foundBySearch(row, terms));
}

const isItems = (value: ExportValue): value is ExportItem[] =>
  Array.isArray(value) && value.some(item => typeof item === 'object' && item !== null);

/** A row's value of a field, without what Steam's page says when that is to be left out. */
export function exportValue(row: ExportRow, field: ExportField, skipSteam: boolean): ExportValue {
  const value = row.values[field.id] ?? null;
  if (!skipSteam || !row.hasSteam) return value;
  if (field.steam) return null;
  if (isItems(value)) {
    const left = value.filter(item => !item.steam);
    return left.length ? left : null;
  }
  return value;
}

/** An address on this site (a path) with the site's address; others as they are. */
export const absolute = (url: string, origin: string) => (url.startsWith('/') && !url.startsWith('//') ? `${origin}${url}` : url);

function withOrigin(value: ExportValue, field: ExportField, origin: string): ExportValue {
  if (isItems(value)) return value.map(item => (item.url ? { ...item, url: absolute(item.url, origin) } : item));
  if (!field.url) return value;
  if (typeof value === 'string') return absolute(value, origin);
  if (Array.isArray(value)) return (value as string[]).map(item => absolute(item, origin));
  return value;
}

/** A value as one cell: lists joined with «; », a link as «Назва: адреса». */
export function cellText(value: ExportValue): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'boolean') return value ? 'так' : 'ні';
  if (typeof value === 'number') return String(value);
  if (typeof value === 'string') return value;
  return (value as (string | ExportItem)[]).map(item => {
    if (typeof item === 'string') return item;
    return item.url ? (item.text ? `${item.text}: ${item.url}` : item.url) : item.text;
  }).join('; ');
}

/** A CSV cell: quoted when needed; text that a spreadsheet would run as a formula starts with an apostrophe. */
export function csvCell(value: ExportValue): string {
  let text = cellText(value);
  if (typeof value !== 'number' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n;]/.test(text) || text !== text.trim() ? `"${text.replaceAll('"', '""')}"` : text;
}

export type ExportOptions = { fields: ExportField[]; skipSteam: boolean; origin: string };

/** A row's cells as text, for the preview and the CSV. */
export const rowCells = (row: ExportRow, { fields, skipSteam, origin }: ExportOptions) =>
  fields.map(field => withOrigin(exportValue(row, field, skipSteam), field, origin));

/** CSV for spreadsheets: a BOM so that Excel reads UTF-8, a header row of labels or keys, CRLF line ends. */
export function toCsv(rows: ExportRow[], { fields, skipSteam, origin }: ExportOptions, headers: 'labels' | 'keys' = 'labels'): string {
  const lines = [fields.map(field => csvCell(headers === 'keys' ? field.id : field.label)).join(',')];
  for (const row of rows) lines.push(rowCells(row, { fields, skipSteam, origin }).map(csvCell).join(','));
  return `﻿${lines.join('\r\n')}\r\n`;
}

/** JSON: what the file is and its records, each keyed by the field keys; links stay objects. */
export function toJson(rows: ExportRow[], { fields, skipSteam, origin }: ExportOptions, meta: { source: string; entity: string; exportedAt: string }) {
  const items = rows.map(row => Object.fromEntries(fields.map(field => {
    const value = withOrigin(exportValue(row, field, skipSteam), field, origin);
    return [field.id, isItems(value) ? value.map(({ text, url }) => (url ? { text, url } : { text })) : value];
  })));
  return JSON.stringify({
    source: meta.source, url: `${origin}/export/`, entity: meta.entity, exportedAt: meta.exportedAt, count: items.length,
    ...(skipSteam ? { note: 'Для ігор зі сторінкою в Steam поля, які вона дає сама, порожні.' } : {}),
    fields: fields.map(({ id, label }) => ({ id, label })), items,
  }, null, 2);
}
