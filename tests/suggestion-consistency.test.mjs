// The visitors' form and the moderator's editor are two windows on the same catalog: the fields a visitor may
// suggest, their names and the values they take must be the editor's and the data check's own.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { developerSuggestionFields, suggestionFields, checkSuggestion } from '../worker/suggestions.js';
import { suggestionToQueue } from '../scripts/suggestions-sync.mjs';
import { editableFields } from '../scripts/edit-fields.mjs';
import { DATE_TYPES } from '../scripts/game-dates.mjs';
import { adultContentLabels, availabilityLabels, developerTypeLabels, releaseLabels } from '../src/lib/labels.ts';

const file = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const games = JSON.parse(file('src/data/games.json'));
const developers = JSON.parse(file('src/data/developers.json'));
// What the data check accepts for each field a visitor chooses from a list.
const allowed = {
  releaseStatus: Object.keys(releaseLabels), 'localization.uk': Object.keys(availabilityLabels),
  'localization.ru': Object.keys(availabilityLabels), adultContent: Object.keys(adultContentLabels),
  ...Object.fromEntries(Object.entries(DATE_TYPES).map(([slot, kinds]) => [`dates.${slot}`, Object.keys(kinds)])),
};

test('кожне поле пропозиції — поле, яке змінює редактор, з тією самою назвою', () => {
  for (const [key, spec] of Object.entries(suggestionFields)) {
    const fields = editableFields[spec.edit ?? 'game'];
    assert.ok(fields && Object.hasOwn(fields, spec.field), `${key}: «${spec.field}» немає серед полів редактора`);
    assert.equal(spec.label, fields[spec.field], `${key}: назва поля — як у редакторі й історії змін`);
  }
});

test('кожне поле правки розробника — поле редактора розробника з тією самою назвою; типи — ті, що приймає перевірка даних', () => {
  for (const [key, spec] of Object.entries(developerSuggestionFields)) {
    assert.ok(Object.hasOwn(editableFields.developer, spec.field), `${key}: «${spec.field}» немає серед полів редактора розробника`);
    assert.equal(spec.label, editableFields.developer[spec.field], key);
  }
  for (const type of developerSuggestionFields.type.options) assert.ok(Object.hasOwn(developerTypeLabels, type), type);
  assert.match(file('scripts/validate-data.mjs'), /type: z\.enum\(Object\.keys\(developerTypeLabels\)\)/, 'перевірка даних — з того самого довідника');
  assert.match(file('scripts/developer-editor.mjs'), /const developerTypes = developerTypeLabels;/, 'редактор бере ті самі назви типів');
});

test('кожне значення зі списку у формі проходить перевірку даних', () => {
  for (const [key, spec] of Object.entries(suggestionFields)) {
    if (!spec.options) continue;
    assert.ok(allowed[spec.field], `${key}: невідомо, які значення приймає перевірка даних`);
    for (const option of spec.options) assert.ok(allowed[spec.field].includes(option), `${key}: «${option}» не пройде перевірку даних`);
  }
  // The data check takes its lists from the same places.
  const check = file('scripts/validate-data.mjs');
  assert.match(check, /const releaseStatus = z\.enum\(Object\.keys\(releaseLabels\)\)/);
  assert.match(check, /const availability = z\.enum\(Object\.keys\(availabilityLabels\)\)/);
  assert.match(check, /level: z\.enum\(Object\.keys\(adultContentLabels\)\)/);
  assert.match(check, /Object\.entries\(DATE_TYPES\)\.map\(\(\[slot, kinds\]\) =>\s*\[slot, gameDateSlotSchema\(Object\.keys\(kinds\)\)/);
  assert.doesNotMatch(file('scripts/game-editor.mjs'), /const releaseLabels = \{/, 'редактор не тримає власного списку статусів');
});

test('пропозиція з кожним значенням кожного поля стає правкою, яку приймає редактор', () => {
  // A game with every kind of field to try, a link with a description of its own among them.
  const game = games.find(item => item.developerIds.length && item.dates && item.links.some(link => link.public && !['itch', 'steam'].includes(link.platform)));
  const source = 'https://store.example/game';
  const values = key => {
    const spec = suggestionFields[key];
    if (spec.kind === 'text') return ['Нове значення'];
    if (spec.kind === 'developers') return [[developers[0].id]];
    if (spec.kind === 'date') return spec.options.map(kind => ({ date: '2024-05', kind, sourceUrl: source }));
    if (spec.kind === 'description') return ['Науково-фантастичний квест про механічну дівчину й покинутий парк розваг.'];
    if (spec.kind === 'descriptions') return [game.links.filter(link => link.public && link.platform !== 'itch' && link.platform !== 'steam').slice(0, 1)
      .map(link => ({ linkId: link.id, text: 'A science fiction quest about a mechanical girl.' }))].filter(list => list.length);
    if (spec.kind === 'links') return [{ added: [{ url: 'https://new-dev.itch.io/game', distribution: true }, { url: 'https://example.org/dev' }],
      marked: game.links.filter(link => link.public).slice(0, 1).map(link => ({ id: link.id, inactive: { since: '2026-11' } })) }];
    return spec.options;
  };
  for (const key of Object.keys(suggestionFields)) {
    for (const value of values(key)) {
      const checked = checkSuggestion({ gameId: game.id, changes: { [key]: value } });
      assert.equal(checked.error, undefined, `${key}: ${JSON.stringify(value)} — ${checked.error}`);
      const item = suggestionToQueue({ id: '7K2MXQ4P', createdAt: '2026-12-12T10:00:00.000Z', ...checked.suggestion }, games, developers);
      if (!item.edit) continue; // the catalog already has this value
      for (const edit of item.edits) for (const change of edit.changes)
        assert.ok(Object.hasOwn(editableFields[edit.kind], change.field), `${key}: правка змінює «${change.field}», якого немає в редакторі`);
      const after = Object.fromEntries(item.edit.changes.map(change => [change.field, change.after]));
      if (allowed[suggestionFields[key].field]) {
        const stored = suggestionFields[key].field === 'adultContent' ? after.adultContent?.level
          : suggestionFields[key].kind === 'date' ? after[suggestionFields[key].field]?.kind : after[suggestionFields[key].field];
        assert.ok(allowed[suggestionFields[key].field].includes(stored), `${key}: у даних опиниться «${stored}»`);
      }
    }
  }
});

test('кожна гра й кожен розробник каталогу проходять перевірку ID у Worker\'і', () => {
  for (const game of games) assert.equal(checkSuggestion({ gameId: game.id, changes: { engine: 'Ren\'Py' } }).error, undefined, game.id);
  for (const developer of developers)
    assert.equal(checkSuggestion({ gameId: games[0].id, changes: { developerIds: [developer.id] } }).error, undefined, developer.id);
  assert.ok(checkSuggestion({ gameId: '../x', changes: { engine: 'x' } }).error);
});
