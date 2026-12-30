// What an edit does, at a glance: a sign in its own colour beside each row of the history (src/components/EditIcon.astro
// on the pages, the same paths in the browser for visitors' suggestions). The kind comes from the edit itself: adding a
// record; one kind of field only (covers, links, descriptions, state and dates, languages, ratings, the avatar); any
// other mix — a plain edit. A visitor's message (a claim, a dispute, a material, a news item) has a sign of its own.
// The signs are icons of the site (src/lib/icons.ts): the same pencil, image or link as elsewhere.
import type { IconName } from './icons.ts';

export type EditKind = 'proposed' | 'added' | 'edit' | 'cover' | 'links' | 'description' | 'dates' | 'language' | 'ratings' | 'avatar'
  | 'claim' | 'dispute' | 'material' | 'news' | 'message';

/** The sign of each kind (an icon of the site) and its name for a reader. */
export const editKinds: Record<EditKind, { label: string; icon: IconName }> = {
  proposed: { label: 'Запропоновано до каталогу', icon: 'inbox-in' },
  added: { label: 'Додавання до каталогу', icon: 'plus' },
  edit: { label: 'Правка', icon: 'pencil' },
  cover: { label: 'Обкладинка', icon: 'image' },
  avatar: { label: 'Аватар', icon: 'user' },
  links: { label: 'Посилання', icon: 'link' },
  description: { label: 'Опис', icon: 'text' },
  dates: { label: 'Стан і дати', icon: 'calendar' },
  language: { label: 'Мови й доступність', icon: 'globe' },
  ratings: { label: 'Оцінки', icon: 'chart' },
  claim: { label: 'Твердження', icon: 'shield' },
  dispute: { label: 'Оскарження твердження', icon: 'shield-alert' },
  material: { label: 'Матеріал', icon: 'file' },
  news: { label: 'Новина', icon: 'megaphone' },
  message: { label: 'Повідомлення', icon: 'message' },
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
