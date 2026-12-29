import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  mergeRejected, publishedValue, rejectedEntry, rejectedFromQueue, safeByDefault,
} from '../scripts/rejected-edits.mjs';

const file = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const edit = {
  id: 'community:7K2MXQ4P', kind: 'game', recordId: 'g', origin: 'community', ref: '7K2MXQ4P', observedAt: '2026-12-29T10:00:00.000Z',
  changes: [
    { field: 'releaseStatus', before: 'in_development', after: 'released' },
    { field: 'title', before: 'Назва', after: 'Спам https://mega.nz/x' },
    { field: 'links', before: [], after: [{ id: 'l', platform: 'itch', url: 'https://dev.itch.io/game', public: true }] },
  ],
};

test('відхилена пропозиція: довідникові значення публікуються самі, вільний текст — лише з позначкою', () => {
  assert.equal(safeByDefault('releaseStatus', 'released'), true);
  assert.equal(safeByDefault('localization.ru', 'available'), true);
  assert.equal(safeByDefault('developerIds', ['a']), true);
  assert.equal(safeByDefault('engine', 'unity3d'), true, 'рушій з реєстру');
  assert.equal(safeByDefault('engine', 'Мій рушій'), false);
  assert.equal(safeByDefault('title', 'Будь-що'), false);
  assert.equal(safeByDefault('links', []), false);
  assert.equal(safeByDefault('title', undefined), true, 'прибрати значення — нічого публікувати');

  const record = rejectedEntry(edit, { decidedAt: '2026-12-29T12:00:00.000Z', explanation: 'Не підтверджено.' });
  assert.match(record.id, /^rejected-[0-9a-f-]{36}$/);
  assert.deepEqual({ ...record, id: undefined }, {
    id: undefined, proposalId: edit.id, subject: { kind: 'game', id: 'g' }, decidedAt: '2026-12-29T12:00:00.000Z',
    submittedAt: '2026-12-29T10:00:00.000Z', origin: 'community', action: 'updated', ref: '7K2MXQ4P', explanation: 'Не підтверджено.',
    changes: [
      { field: 'releaseStatus', before: 'in_development', proposed: 'released' },
      { field: 'title', before: 'Назва', hidden: true },
      { field: 'links', before: [], hidden: true },
    ],
  });
});

test('опубліковане значення: адреси — лише сайтом, заборонену правилами не публікує; почищене позначене', () => {
  assert.deepEqual(publishedValue('Див. https://www.example.com/a?b=1, і http://dev.itch.io.'), { value: 'Див. example.com, і dev.itch.io.', issues: [] });
  assert.equal(publishedValue('https://mega.nz/file/x').issues.length, 1);
  assert.equal(publishedValue('https://site.ru/').issues.length, 1);
  assert.deepEqual(publishedValue([{ url: 'https://dev.itch.io/game' }]).value, [{ url: 'dev.itch.io' }]);

  const cleaned = [edit.changes[0], { ...edit.changes[1], after: 'Спам' }, edit.changes[2]];
  const record = rejectedEntry(edit, { proposed: cleaned, publish: new Set([1, 2]), decidedAt: '2026-12-29T12:00:00.000Z' });
  assert.deepEqual(record.changes, [
    { field: 'releaseStatus', before: 'in_development', hidden: true },
    { field: 'title', before: 'Назва', proposed: 'Спам', edited: true },
    { field: 'links', before: [], proposed: [{ id: 'l', platform: 'itch', url: 'dev.itch.io', public: true }] },
  ]);
  // The moderator ticked a value with a forbidden address: the panel says so; read back from the queue it is just hidden.
  assert.throws(() => rejectedEntry(edit, { publish: new Set([1]), decidedAt: '2026-12-29T12:00:00.000Z' }), /не можна публікувати/);
  assert.deepEqual(rejectedEntry(edit, { publish: new Set([1]), decidedAt: '2026-12-29T12:00:00.000Z', strict: false }).changes[1],
    { field: 'title', before: 'Назва', hidden: true });
});

test('записи відхилених: один на пропозицію; давні з черги — лише безпечно, без власних редактора', () => {
  const first = rejectedEntry(edit, { decidedAt: '2026-12-29T12:00:00.000Z' });
  const again = rejectedEntry(edit, { decidedAt: '2026-12-29T13:00:00.000Z', explanation: 'Інакше.' });
  assert.deepEqual(mergeRejected([first], [again]), [first], 'імпорт не чіпає наявний запис');
  const replaced = mergeRejected([first], [again], { replace: true });
  assert.equal(replaced.length, 1);
  assert.equal(replaced[0].id, first.id, 'повторне відхилення лишає сторінку');
  assert.equal(replaced[0].explanation, 'Інакше.');

  const store = { entries: {
    a: { edit, decision: { verdict: 'rejected', decidedAt: '2026-12-29T12:00:00.000Z' } },
    b: { edit: { ...edit, id: 'community:B' }, decision: { verdict: 'rejected', decidedAt: '2026-12-29T12:00:00.000Z', mine: true } },
    c: { edit: { ...edit, id: 'catalog:c', origin: 'editor' }, decision: { verdict: 'rejected', decidedAt: '2026-12-29T12:00:00.000Z' } },
    d: { edit: { ...edit, id: 'community:D' }, decision: { verdict: 'accepted', decidedAt: '2026-12-29T12:00:00.000Z' } },
  } };
  const records = rejectedFromQueue(store);
  assert.deepEqual(records.map(record => record.proposalId), [edit.id]);
  assert.deepEqual(records[0].changes.map(change => change.hidden ?? false), [false, true, true]);
});

test('сайт: відхилені — в історії «Долучитися», на своїй сторінці й у бічній панелі; перевірка даних не пропускає повних адрес', () => {
  const edits = file('src/pages/edits/index.astro');
  assert.match(edits, /\.\.\.allRejected\(\)\.map\(entry => \(\{ entry, rejected: true as const \}\)\)/);
  assert.match(edits, /rejected: allRejected\(\)\.flatMap\(entry => entry\.ref \? \[entry\.ref\] : \[\]\)/, 'рядок з Worker не повторюється');
  const page = file('src/pages/edits/[id].astro');
  assert.match(page, /\.\.\.allRejected\(\)\.map\(rejected => \(\{ params: \{ id: rejected\.id \}, props: \{ rejected \} \}\)\)/);
  assert.match(page, /\{change\.hidden \? 'Значення не публікується' : formatHistoryValue\(change\.field, change\.proposed, context\)\}/);
  assert.match(page, /<span>Запропоновано\{change\.edited && <em class="edited">відредаговано редактором<\/em>\}<\/span>/);
  assert.match(file('src/lib/edit-history.ts'), /const turnedDown = queue\.length \? \[\] : allRejected\(\)/);
  assert.match(file('scripts/validate-data.mjs'), /повна адреса; публікується лише сайт/);
  assert.match(file('scripts/catalog-edits.mjs'), /const record = publishedOrigins\.has\(edit\.origin\) && !mine/);
});

test('npm run history:import додає записи відхилених лише на прохання: --rejected=<номер> чи --rejected=all', async t => {
  const { mkdtemp, cp, mkdir, writeFile, readFile: read, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { execFileSync } = await import('node:child_process');
  const root = await mkdtemp(join(tmpdir(), 'kkhui-rejected-import-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await cp(new URL('../scripts', import.meta.url), join(root, 'scripts'), { recursive: true });
  await cp(new URL('../src/lib', import.meta.url), join(root, 'src/lib'), { recursive: true });
  await mkdir(join(root, 'src/data'), { recursive: true });
  await mkdir(join(root, 'data/review'), { recursive: true });
  await writeFile(join(root, 'src/data/edit-history.json'), '[]\n');
  await writeFile(join(root, 'src/data/rejected-edits.json'), '[]\n');
  const rejectedOf = (id, ref) => ({ edit: { ...edit, id, ref }, decision: { verdict: 'rejected', decidedAt: '2026-12-29T12:00:00.000Z', explanation: 'Ні.' } });
  await writeFile(join(root, 'data/review/catalog-edits.json'), JSON.stringify({ entries: {
    'community:AN7SSVCM': rejectedOf('community:AN7SSVCM', 'AN7SSVCM'), 'community:BZFZRSTQ': rejectedOf('community:BZFZRSTQ', 'BZFZRSTQ'),
  } }));
  const run = (...args) => execFileSync(process.execPath, [join(root, 'scripts/import-edit-history.mjs'), ...args], { encoding: 'utf8' });
  const records = async () => JSON.parse(await read(join(root, 'src/data/rejected-edits.json'), 'utf8'));
  assert.match(run(), /Ще без запису: 2/);
  assert.deepEqual(await records(), [], 'без прохання — нічого');
  assert.match(run('--rejected=an7ssvcm'), /додано записів 1/);
  assert.deepEqual((await records()).map(record => [record.ref, record.explanation]), [['AN7SSVCM', 'Ні.']]);
  assert.match(run('--rejected=AN7SSVCM'), /додано записів 0/, 'повторно — не дублює');
  assert.match(run('--rejected=all'), /додано записів 1, усього 2/);
});
