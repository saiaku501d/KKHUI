// What «Керування» (scripts/control.mjs) runs by its buttons: the sources (the steps of npm run sync:local, from
// scripts/sync-auto-core.mjs, so the list is one), the images, the checks. Each with the keys of .env it needs (by name
// only: the page never sees a value) and how long it may take. Only data here: nothing is read or run on import.
import { stepsFor } from './sync-auto-core.mjs';

/** Keys of .env a step needs: `required` — without them it cannot work; otherwise it works in part. */
const stepKeys = {
  suggestions: { keys: ['SUGGESTIONS_URL', 'SUGGESTIONS_TOKEN'], required: true, about: 'адреса сайту й ключ модератора' },
  curator: { keys: ['STEAM_LOGIN_SECURE'], about: 'без входу в Steam — лише публічний список куратора' },
  discovery: { keys: ['STEAM_LOGIN_SECURE'], about: 'без входу в Steam — без сторінок розробників у Steam' },
};

/** The sources: run together through scripts/sync-auto.mjs (time limits, the summary, the time of the check on the site). */
export const sourceTasks = stepsFor('local').map(step => ({
  // A step's note speaks of the servers; here its keys say what matters.
  id: step.id, name: step.label, minutes: step.minutes, about: stepKeys[step.id] ? '' : step.note ?? '', needs: stepKeys[step.id] ?? null, kind: 'source',
}));

/** Everything else: each its own program, one after another. `npm` — through npm (the build checks the data first). */
export const otherTasks = [
  { id: 'covers-upload', group: 'images', name: 'Зображення на R2', minutes: 30, kind: 'script', args: ['scripts/upload-covers.mjs'],
    about: 'Локальні обкладинки й аватари — у сховище, з якого їх показує сайт. Перед злиттям у main.',
    needs: { keys: ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET'], required: true, about: 'ключі Cloudflare R2' } },
  { id: 'validate', group: 'checks', name: 'Перевірка даних', minutes: 5, kind: 'script', args: ['scripts/validate-data.mjs'],
    about: 'Те саме, що перед збіркою й перед «Надіслати мої дані».' },
  { id: 'tests', group: 'checks', name: 'Тести', minutes: 15, kind: 'npm', args: ['test'], about: 'npm test' },
  { id: 'types', group: 'checks', name: 'Типи', minutes: 10, kind: 'npm', args: ['exec', '--', 'astro', 'check'], about: 'npx astro check' },
  { id: 'build', group: 'checks', name: 'Збірка сайту', minutes: 15, kind: 'npm', args: ['run', 'build'], about: 'npm run build — як на Cloudflare' },
];

export const taskGroups = [
  { id: 'sources', title: 'Джерела', about: 'Кроки npm run sync:local: кожен із лімітом часу, невдалий не зупиняє решти. Усі разом передають на сайт час перевірки.', tasks: sourceTasks },
  { id: 'images', title: 'Зображення', tasks: otherTasks.filter(task => task.group === 'images') },
  { id: 'checks', title: 'Перевірки', about: 'Перед тим як надсилати зміни коду чи просити pull request.', tasks: otherTasks.filter(task => task.group === 'checks') },
];

export const allTasks = taskGroups.flatMap(group => group.tasks);

/** Which keys of a task are missing from .env (names of keys that have a value). */
export const missingKeys = (task, present) => (task.needs?.keys ?? []).filter(key => !present.has(key));
