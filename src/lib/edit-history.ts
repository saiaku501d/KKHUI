// Edit history of a game or developer for its public page: entries newest first and readable field values.
import history from '../data/edit-history.json' with { type: 'json' };
import { historyFieldLabels } from '../../scripts/edit-fields.mjs';
import { availabilityLabels, regionalStatusLabels, releaseLabels } from './labels.ts';
import { dateKindLabels } from './game-dates.ts';
import { platformName } from './platforms.ts';

type Change = { field: string; before?: unknown; after?: unknown };
export type HistoryEntry = {
  id: string;
  proposalId: string | null;
  subject: { kind: 'game' | 'developer'; id: string };
  appliedAt: string;
  origin: string;
  action: 'created' | 'updated';
  sourceUrl?: string;
  fieldsOnly?: true;
  changes: Change[];
};

type Link = { id: string; label?: string; platform?: string; url?: string; public?: boolean };
/** Names the values refer to: developers by ID and the record's links by ID. */
export type HistoryContext = { developers: Map<string, string>; links: Link[] };

const originLabels: Record<string, string> = {
  editor: 'Редактор', steam: 'Синхронізація Steam', itch: 'Синхронізація itch.io', excel: 'Імпорт з Excel',
};
const languageNames: Record<string, string> = { uk: 'українська', en: 'англійська', ru: 'російська', other: 'інша мова' };

export function historyFor(kind: 'game' | 'developer', id: string): HistoryEntry[] {
  return (history as HistoryEntry[]).filter(entry => entry.subject.kind === kind && entry.subject.id === id)
    .sort((a, b) => b.appliedAt.localeCompare(a.appliedAt));
}

export const originLabel = (origin: string) => originLabels[origin] ?? origin;
export const fieldLabel = (field: string) => (historyFieldLabels as Record<string, string>)[field] ?? field;

const linkName = (link: Link | undefined, id: string) => link ? (link.label || platformName(link.platform)) : id;
const isObject = (value: unknown): value is Record<string, any> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** A readable, possibly multi-line text for a field value; «—» for nothing. */
export function formatHistoryValue(field: string, value: unknown, context: HistoryContext): string {
  if (value === undefined || value === null || value === '' || (Array.isArray(value) && !value.length)) return '—';
  if (field.startsWith('localization.')) return availabilityLabels[String(value)] ?? String(value);
  if (field === 'releaseStatus') return releaseLabels[String(value)] ?? String(value);
  if (field === 'developerIds' && Array.isArray(value)) return value.map(id => context.developers.get(id) ?? id).join(', ');
  if ((field === 'genres') && Array.isArray(value)) return value.join(', ');
  if (field === 'aliases' && Array.isArray(value)) return value.map(alias => alias?.name ?? '').filter(Boolean).join(', ');
  if (field === 'links' && Array.isArray(value)) {
    return value.map((link: Link) => `${linkName(link, link.id)}: ${link.url ?? ''}${link.public === false ? ' (приховане)' : ''}`).join('\n');
  }
  if (field.startsWith('dates.') && isObject(value)) {
    return [value.date, dateKindLabels[value.kind] ?? value.kind, value.sourceUrl].filter(Boolean).join(' · ');
  }
  if (field === 'regionalAvailability' && Array.isArray(value)) {
    return value.map(entry => {
      const link = context.links.find(item => item.id === entry?.linkId);
      const ru = entry?.regions?.ru ?? {};
      return `${linkName(link, entry?.linkId)}, Росія: доступ — ${regionalStatusLabels[ru.access] ?? ru.access}, придбання — ${regionalStatusLabels[ru.purchase] ?? ru.purchase}`;
    }).join('\n');
  }
  if (field === 'sourceDescriptions' && Array.isArray(value)) {
    return value.map(entry => `${linkName(context.links.find(item => item.id === entry?.linkId), entry?.linkId)} (${languageNames[entry?.language] ?? entry?.language}): ${entry?.text ?? ''}`).join('\n\n');
  }
  if (field === 'steam' && isObject(value)) return value.appId ? `AppID ${value.appId}` : '—';
  if (field === 'profile' && isObject(value)) return value.about || '—';
  if (field === 'steamDescription' && isObject(value)) return value.shortDescription ?? '—';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value, null, 2);
}

/** Field list for the collapsed entry, e.g. «Посилання, Опис каталогу». */
export function changedFieldsSummary(entry: HistoryEntry) {
  return entry.changes.map(change => fieldLabel(change.field)).join(', ');
}
