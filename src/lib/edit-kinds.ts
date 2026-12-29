// What an edit does, at a glance: a sign in its own colour beside each row of the history (src/components/EditIcon.astro
// on the pages, the same paths in the browser for visitors' suggestions). The kind comes from the edit itself: adding a
// record; one kind of field only (covers, links, descriptions, state and dates, languages, ratings, the avatar); any
// other mix — a plain edit. A visitor's message (a claim, a dispute, a material, a news item) has a sign of its own.

export type EditKind = 'added' | 'edit' | 'cover' | 'links' | 'description' | 'dates' | 'language' | 'ratings' | 'avatar'
  | 'claim' | 'dispute' | 'material' | 'news' | 'message';

/** The sign of each kind (paths on a 24×24 grid, drawn with a line) and its name for a reader. */
export const editKinds: Record<EditKind, { label: string; path: string }> = {
  added: { label: 'Додавання до каталогу', path: 'M12 5v14M5 12h14' },
  edit: { label: 'Правка', path: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4' },
  cover: { label: 'Обкладинка', path: 'M3 5h18v14H3zM21 16l-5-5-8 8M8 9.5h.01' },
  avatar: { label: 'Аватар', path: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4.4 3.6-7 8-7s8 2.6 8 7' },
  links: { label: 'Посилання', path: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1' },
  description: { label: 'Опис', path: 'M4 6h16M4 10h16M4 14h11M4 18h7' },
  dates: { label: 'Стан і дати', path: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4' },
  language: { label: 'Мови й доступність', path: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c2.4 2.5 3.6 5.5 3.6 9s-1.2 6.5-3.6 9M12 3c-2.4 2.5-3.6 5.5-3.6 9s1.2 6.5 3.6 9' },
  ratings: { label: 'Оцінки', path: 'M6 20v-6M12 20V8M18 20V4' },
  claim: { label: 'Твердження', path: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z' },
  dispute: { label: 'Оскарження твердження', path: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM12 8v5M12 16v.5' },
  material: { label: 'Матеріал', path: 'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6' },
  news: { label: 'Новина', path: 'M4 10v4h3l6 4V6l-6 4zM16.5 9a4 4 0 0 1 0 6' },
  message: { label: 'Повідомлення', path: 'M4 5h16v11H9l-5 4z' },
};

/** Fields (as the history names them) by the kind of edit they make, when an edit changes them alone. */
const fieldKinds: Record<string, EditKind> = {
  covers: 'cover', cover: 'cover', avatar: 'avatar', links: 'links',
  catalogDescription: 'description', steamDescription: 'description', sourceDescriptions: 'description', profile: 'description',
  releaseStatus: 'dates', year: 'dates', dates: 'dates', 'dates.firstKnown': 'dates', 'dates.lastActivity': 'dates', 'dates.releaseMilestone': 'dates',
  localization: 'language', 'localization.uk': 'language', 'localization.ru': 'language', regionalAvailability: 'language',
  ratings: 'ratings',
};

/** The kind of an edit: adding, a message, one kind of field, or a plain edit. */
export function editKindOf(action: string, fields: string[]): EditKind {
  if (action === 'created') return 'added';
  if (action === 'message') return 'message';
  const kinds = new Set(fields.map(field => fieldKinds[field] ?? 'edit'));
  return kinds.size === 1 ? [...kinds][0] : 'edit';
}
