// Edit history of a game or developer for its public page: entries newest first and readable field values.
import history from '../data/edit-history.json' with { type: 'json' };
import pending from '../data/pending-edits.json' with { type: 'json' };
import rejected from '../data/rejected-edits.json' with { type: 'json' };
import { historyFieldLabels, historyFieldName, historySubject } from '../../scripts/edit-fields.mjs';
import { manualRatingOwnFigure } from '../../scripts/game-ratings-core.mjs';
import { adultContentLabels, adultUnconfirmedLabel, availabilityLabels, developerTypeLabels, regionalStatusLabels, releaseLabels, warStatusLabels } from './labels.ts';
import { dateKindLabels } from './game-dates.ts';
import { platformName } from './platforms.ts';
import { inactiveSinceText } from '../../scripts/link-status.mjs';
import { milestoneFor, milestoneOf } from './edit-milestones.ts';
import type { Milestone } from './edit-milestones.ts';
import { editKindOf, editKinds } from './edit-kinds.ts';
import type { EditKind } from './edit-kinds.ts';

type Change = { field: string; before?: unknown; after?: unknown };
export type HistoryEntry = {
  id: string;
  proposalId: string | null;
  subject: { kind: 'game' | 'developer'; id: string };
  appliedAt: string;
  /** When the edit was made (saved, sent, seen by a sync), when it differs from `appliedAt`. */
  submittedAt?: string;
  origin: string;
  action: 'created' | 'updated';
  sourceUrl?: string;
  /** A visitor's signature, for an applied suggestion. */
  author?: string;
  /** The public number of a visitor's suggestion. */
  ref?: string;
  /** The moderator's public explanation of the decision: why the edit was changed, say. */
  explanation?: string;
  fieldsOnly?: true;
  /** The edits of one form of the editor (a visitor's suggestion is grouped by `ref`). */
  group?: string;
  /** Accepted with changes: the moderator changed the proposed values before applying them. */
  adjusted?: true;
  /** An early edit whose «after» comes from a later copy of the file: it may include later changes. */
  valuesApproximate?: true;
  changes: Change[];
};

/**
 * A rejected visitor's suggestion as it is published (scripts/rejected-edits.mjs): the proposed value of a field only
 * where the moderator published it (`hidden` otherwise), `edited` where they cleaned it first. Addresses in it are only
 * their sites.
 */
export type RejectedChange = { field: string; before?: unknown; proposed?: unknown; hidden?: true; edited?: true };
export type RejectedEntry = {
  id: string;
  proposalId: string;
  subject: { kind: 'game' | 'developer'; id: string };
  decidedAt: string;
  submittedAt?: string;
  origin: string;
  action: 'created' | 'updated';
  ref?: string;
  explanation?: string;
  group?: string;
  changes: RejectedChange[];
};

type Link = { id: string; label?: string; platform?: string; url?: string; public?: boolean; inactive?: { since: string; note?: string } };
/** Names the values refer to: developers by ID and the record's links by ID. */
export type HistoryContext = { developers: Map<string, string>; links: Link[] };

const originLabels: Record<string, string> = {
  editor: 'Редактор', steam: 'Синхронізація Steam', itch: 'Синхронізація itch.io', excel: 'Імпорт з Excel',
  community: 'Пропозиція відвідувача',
};
const languageNames: Record<string, string> = { uk: 'українська', en: 'англійська', ru: 'російська', other: 'інша мова' };

/** Every applied edit, for the pages of single edits. */
export const allHistory = () => history as HistoryEntry[];

/** Every rejected visitor's suggestion with its public record. */
export const allRejected = () => rejected as RejectedEntry[];

export function historyFor(kind: 'game' | 'developer', id: string): HistoryEntry[] {
  return (history as HistoryEntry[]).filter(entry => entry.subject.kind === kind && entry.subject.id === id)
    .sort((a, b) => b.appliedAt.localeCompare(a.appliedAt));
}

export const originLabel = (origin: string) => originLabels[origin] ?? origin;
export const fieldLabel = (field: string) => (historyFieldLabels as Record<string, string>)[field] ?? field;
/** The names of the changed fields, each once (two fields may share a name: «Локалізація»). */
export const fieldLabels = (fields: string[]) => [...new Set(fields.map(fieldLabel))];

const linkName = (link: Link | undefined, id: string) => link ? (link.label || platformName(link.platform)) : id;
const isObject = (value: unknown): value is Record<string, any> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** A readable, possibly multi-line text for a field value; «—» for nothing. */
export function formatHistoryValue(field: string, value: unknown, context: HistoryContext): string {
  if (value === undefined || value === null || value === '' || (Array.isArray(value) && !value.length)) return '—';
  if (field.startsWith('localization.')) return availabilityLabels[String(value)] ?? String(value);
  // Early edits changed both languages, or all the dates, as one field.
  if (field === 'localization' && isObject(value)) {
    return [['uk', 'Українська'], ['ru', 'Російська']].filter(([key]) => value[key] !== undefined)
      .map(([key, name]) => `${name}: ${availabilityLabels[String(value[key])] ?? String(value[key])}`).join('\n') || '—';
  }
  if (field === 'dates' && isObject(value)) {
    return Object.entries(value).map(([slot, item]) => `${fieldLabel(`dates.${slot}`)}: ${formatHistoryValue(`dates.${slot}`, item, context)}`).join('\n') || '—';
  }
  if (field === 'releaseStatus') return releaseLabels[String(value)] ?? String(value);
  if (field === 'type' && typeof value === 'string') return developerTypeLabels[value] ?? value;
  // A developer no longer in the catalog (a test record of the first weeks, say) is named as such.
  if (field === 'developerIds' && Array.isArray(value)) return value.map(id => context.developers.get(id) ?? `${id} (вилучено з каталогу)`).join(', ');
  if ((field === 'genres' || field === 'synonyms') && Array.isArray(value)) return value.join(', ');
  if (field === 'aliases' && Array.isArray(value)) return value.map(alias => alias?.name ?? '').filter(Boolean).join(', ');
  if (field === 'links' && Array.isArray(value)) {
    return value.map((link: Link) => `${linkName(link, link.id)}: ${link.url ?? ''}${link.public === false ? ' (приховане)' : ''}`
      + (link.inactive ? ` (не працює ${[inactiveSinceText(link.inactive.since), link.inactive.note].filter(Boolean).join(', ')})` : '')).join('\n');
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
  if (field === 'war' && isObject(value)) {
    return [warStatusLabels[value.status] ?? value.status, value.unconfirmed ? 'не підтверджено' : '', value.note, value.sourceUrl].filter(Boolean).join(' · ');
  }
  if (field === 'trash') return value === true ? 'Так' : '—';
  if (field === 'adultContent' && isObject(value)) {
    return `${adultContentLabels[value.level] ?? value.level}${value.unconfirmed ? ` (${adultUnconfirmedLabel.toLocaleLowerCase('uk')})` : ''}`;
  }
  if (field === 'covers' && isObject(value)) {
    const sources = { local: 'Локальна', steam: 'Steam', itch: 'itch.io' } as const;
    const lines = (Object.keys(sources) as (keyof typeof sources)[]).filter(source => value[source]).map(source => {
      const frame = value.frames?.[source];
      const framing = frame ? ` (кадр: ${frame.x}% × ${frame.y}%, масштаб ${frame.zoom})` : '';
      return `${sources[source]}: ${value[source]}${framing}`;
    });
    return [...lines, `Показується: ${value.use ? sources[value.use as keyof typeof sources] : 'авто'}`].join('\n');
  }
  if (field === 'ratings' && Array.isArray(value)) {
    return value.map(rating => isObject(rating)
      ? `${rating.label}: ${manualRatingOwnFigure(rating)}${rating.count ? ` · ${rating.count}` : ''} · ${rating.observedOn}${rating.url ? ` · ${rating.url}` : ''}`
      : '').filter(Boolean).join('\n');
  }
  if (field === 'steam' && isObject(value)) return value.appId ? `AppID ${value.appId}` : '—';
  if (field === 'profile' && isObject(value)) return value.about || '—';
  if (field === 'steamDescription' && isObject(value)) return value.shortDescription ?? '—';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value, null, 2);
}

/** Short field list for a row of the side panel: the first few labels and how many more. */
export function fieldsSummary(fields: string[], shown = 3): string {
  const labels = [...new Set(fields.map(fieldLabel))];
  const rest = labels.length - shown;
  return labels.slice(0, shown).join(', ') + (rest > 0 ? ` +${rest}` : '');
}

/** Date and time of an edit in Kyiv time, e.g. «06.12.2026, 14:05». */
export function formatHistoryTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('uk-UA', {
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Kyiv',
  }).format(date);
}

/** The date of an edit in Kyiv time, e.g. «06.12.2026». */
export function formatHistoryDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('uk-UA', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Kyiv' }).format(date);
}

/** A short hint where the edit came from: the Steam app or the site of the source. */
export function originDetail(sourceUrl?: string): string | undefined {
  if (!sourceUrl) return undefined;
  try {
    const url = new URL(sourceUrl);
    const app = url.hostname === 'store.steampowered.com' ? url.pathname.match(/^\/app\/(\d+)/)?.[1] : undefined;
    return app ? `AppID ${app}` : url.hostname.replace(/^www\./, '');
  } catch { return undefined; }
}

/** `event`: something in the record's life that is not an edit (it was proposed to the catalog) — no status of its own. */
export type HistoryStatus = 'applied' | 'adjusted' | 'pending' | 'applying' | 'rejected' | 'event';
export const statusLabels: Record<HistoryStatus, string> = {
  applied: 'Застосовано', adjusted: 'Застосовано зі змінами', pending: 'На перевірці', applying: 'Застосовується', rejected: 'Відхилено',
  event: '',
};

/** Where a game was proposed to the catalog (games.json `proposal`, npm run sheet:proposals). */
export type Proposal = { at: string; source: 'sheet' };
const proposalSources: Record<Proposal['source'], string> = { sheet: 'Таблиця «Ігри від українців»' };

/**
 * The row of a record's adding to the catalog, from its `createdAt` (a date), for a record added before the history
 * kept it (the import of the first weeks).
 */
export function addedRow(createdAt: string): HistoryRow {
  return {
    key: `added:${createdAt}`, at: createdAt, status: 'event', origin: '', title: 'Додано до каталогу', href: '', external: false,
    kind: 'added', dateOnly: true,
  };
}

/** The row of a game's proposal to the catalog: when and where; it has no page of its own. */
export function proposalRow(proposal: Proposal): HistoryRow {
  return {
    key: `proposal:${proposal.at}`, at: proposal.at, status: 'event', origin: proposalSources[proposal.source] ?? proposal.source,
    title: editKinds.proposed.label, href: '', external: false, kind: 'proposed',
  };
}

/**
 * One row of the side panel. An applied edit opens its page; an unapplied one opens the local review panel on the
 * dev server, and nothing on the published site (href empty): only that it waits is public.
 */
export type HistoryRow = {
  key: string; at: string; status: HistoryStatus; origin: string; detail?: string;
  title: string; href: string; external: boolean;
  /** The moderator's public explanation of the decision. */
  explanation?: string;
  /** A milestone of the catalog's story (src/lib/edit-milestones.ts): a star in the side panel. */
  milestone?: Milestone;
  /** What the edit does, at a glance (src/lib/edit-kinds.ts). */
  kind: EditKind;
  /** Known to the day only (a record's `createdAt`): shown without a time. */
  dateOnly?: true;
};
const withMilestone = (ref?: string) => { const milestone = milestoneOf(ref); return milestone ? { milestone } : {}; };

/** An edit waiting for review as the published site knows it (scripts/pending-edits.mjs): no values. */
export type PendingEdit = {
  key: string; subject: { kind: 'game' | 'developer'; id: string } | null; action: 'created' | 'updated' | 'message';
  fields: string[]; origin: string; at: string | null; applying?: true;
  /** A visitor's suggestion: the number they got on sending it. */
  ref?: string;
  /** The edits of one form of the editor. */
  group?: string;
};
export const pendingEdits = () => pending as PendingEdit[];

/** What a waiting edit is about, in a few words: «Додавання до каталогу», the fields, or a visitor's message. */
export const pendingTitle = (edit: PendingEdit) => edit.action === 'created' ? 'Додавання до каталогу'
  : edit.action === 'message' ? 'Повідомлення' : edit.fields.length ? fieldsSummary(edit.fields) : 'Зміна запису';

/** Rows for the published list of waiting edits of one record. */
export function pendingRows(kind: 'game' | 'developer', id: string, edits = pendingEdits()): HistoryRow[] {
  return edits.filter(edit => edit.subject?.kind === kind && edit.subject.id === id).map(edit => ({
    key: edit.key, at: edit.at ?? '', status: edit.applying ? 'applying' : 'pending', origin: originLabel(edit.origin),
    ...(edit.ref ? { detail: `№ ${edit.ref}` } : {}), title: pendingTitle(edit), href: '', external: false, ...withMilestone(edit.ref),
    kind: editKindOf(edit.action, edit.fields),
  }));
}

export const editPagePath = (entry: Pick<HistoryEntry, 'id'>) => `/edits/${entry.id}/`;

/** What follows the origin: a visitor's signature, otherwise where the edit came from (a site or a Steam app). */
export const historyDetail = (entry: Pick<HistoryEntry, 'author' | 'sourceUrl'>) => entry.author || originDetail(entry.sourceUrl);

function appliedRow(entry: HistoryEntry): HistoryRow {
  return {
    // When the edit was made, as «Долучитися» shows it; older entries know only when they were applied.
    key: entry.id, at: entry.submittedAt ?? entry.appliedAt, status: entry.adjusted ? 'adjusted' : 'applied', origin: originLabel(entry.origin), detail: historyDetail(entry),
    title: entry.action === 'created' ? 'Додано до каталогу' : fieldsSummary(entry.changes.map(change => change.field)),
    href: editPagePath(entry), external: false, kind: editKindOf(entry.action, entry.changes.map(change => change.field)),
    ...(entry.explanation ? { explanation: entry.explanation } : {}), ...(milestoneFor(entry) ? { milestone: milestoneFor(entry) } : {}),
  };
}

function rejectedRow(entry: RejectedEntry): HistoryRow {
  const fields = entry.changes.map(change => change.field);
  return {
    key: entry.id, at: entry.submittedAt ?? entry.decidedAt, status: 'rejected', origin: originLabel(entry.origin),
    ...(entry.ref ? { detail: `№ ${entry.ref}` } : {}),
    title: entry.action === 'created' ? 'Додавання до каталогу' : fieldsSummary(fields),
    href: editPagePath(entry), external: false, kind: editKindOf(entry.action, fields),
    ...(entry.explanation ? { explanation: entry.explanation } : {}),
  };
}

type QueueItem = {
  id: string; status: string; applying?: boolean; observedAt?: string;
  edit?: { kind: string; recordId: string; origin?: string; create?: unknown; sourceUrl?: string; observedAt?: string; ref?: string; changes: { field: string }[] };
};

const queueOrigin = (origin?: string) => originLabel(origin ?? 'editor');

/** Rows for edits from the local review queue that are not applied: waiting, being applied or rejected. */
export function queueRows(items: QueueItem[], kind: 'game' | 'developer', id: string, panel = 'http://127.0.0.1:4311'): HistoryRow[] {
  return items.flatMap(item => {
    const edit = item.edit;
    if (!edit || item.status === 'accepted') return [];
    const subject = historySubject(edit.kind, edit.recordId);
    if (subject.kind !== kind || subject.id !== id) return [];
    const status: HistoryStatus = item.applying ? 'applying' : item.status === 'rejected' ? 'rejected' : 'pending';
    return [{
      key: item.id, at: edit.observedAt ?? item.observedAt ?? '', status, origin: queueOrigin(edit.origin), detail: originDetail(edit.sourceUrl),
      title: edit.create ? 'Додавання до каталогу' : fieldsSummary(edit.changes.map(change => historyFieldName(edit.kind, change.field))),
      href: `${panel}/?id=${encodeURIComponent(item.id)}`, external: true, ...withMilestone(edit.ref),
      kind: editKindOf(edit.create ? 'created' : 'updated', edit.changes.map(change => historyFieldName(edit.kind, change.field))),
    }];
  });
}

/**
 * Rows of the side panel, newest first. `queue` holds the local review queue on the dev server, with links into the
 * panel; without it (the published site) the waiting edits come from the public list, without links.
 */
export function historyRows(kind: 'game' | 'developer', id: string, queue: QueueItem[] = [],
  { proposal, createdAt }: { proposal?: Proposal; createdAt?: string } = {}): HistoryRow[] {
  const waiting = queue.length ? queueRows(queue, kind, id) : pendingRows(kind, id);
  // The rejected ones: on the published site from their public records; on the dev server the queue has them.
  const turnedDown = queue.length ? [] : allRejected().filter(entry => entry.subject.kind === kind && entry.subject.id === id).map(rejectedRow);
  // The first events: when a game was proposed in the public table, and when the record came to the catalog — from its
  // `createdAt`, unless the history has its adding.
  const applied = historyFor(kind, id);
  const proposed = proposal ? [proposalRow(proposal)] : [];
  const added = createdAt && !applied.some(entry => entry.action === 'created') ? [addedRow(createdAt)] : [];
  const rows = [...waiting, ...applied.map(appliedRow), ...turnedDown, ...added, ...proposed].sort((a, b) => b.at.localeCompare(a.at));
  // A milestone's star stands on one row: the first applied part of its suggestion, else the earliest waiting one.
  const first = new Map<Milestone, HistoryRow>();
  const order = (row: HistoryRow) => (row.status === 'applied' || row.status === 'adjusted' ? 0 : 1);
  for (const row of rows.toSorted((a, b) => order(a) - order(b) || a.at.localeCompare(b.at))) {
    if (row.milestone && !first.has(row.milestone)) first.set(row.milestone, row);
  }
  return rows.map(row => (row.milestone && first.get(row.milestone) !== row ? { ...row, milestone: undefined } : row));
}
