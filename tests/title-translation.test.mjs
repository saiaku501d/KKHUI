import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getGameTitles } from '../src/lib/game-titles.ts';
import { editableFields } from '../scripts/edit-fields.mjs';

const file = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('переклад назви — лише коли української назви немає й він відрізняється від назви', () => {
  assert.deepEqual(getGameTitles({ title: '', originalTitle: 'Be The Girl', titleTranslation: ' Стань дівчиною ' }),
    { primary: 'Be The Girl', secondary: null, translation: 'Стань дівчиною' });
  assert.equal(getGameTitles({ title: 'Краща угода', originalTitle: 'The Better Deal', titleTranslation: 'Краща угода' }).translation, null);
  assert.equal(getGameTitles({ title: '', originalTitle: 'Cradle', titleTranslation: 'cradle' }).translation, null);
  assert.equal(getGameTitles({ title: '', originalTitle: 'Cradle' }).translation, null);
});

test('сторінка гри: переклад продовжує заголовок дрібним курсивом; пошук каталогу знаходить за ним', () => {
  const page = file('src/pages/games/[slug]/index.astro');
  assert.match(page, /\{titles\.translation && <span class="title-translation" lang="uk"[^>]*> \{titles\.translation\}<\/span>\}\s*<\/h1>/);
  assert.match(page, /\.title-translation\{[^}]*font-style:italic/);
  assert.match(file('src/lib/search-texts.ts'), /names: \[game\.title, game\.originalTitle, game\.titleTranslation \?\? '', \.\.\.\(game\.synonyms \?\? \[\]\)\]/);
});

test('редактор і дані: поле «Переклад назви» в правках, у формах і в схемі', async () => {
  assert.equal(editableFields.game.titleTranslation, 'Переклад назви');
  assert.match(file('scripts/validate-data.mjs'), /titleTranslation: z\.string\(\)\.trim\(\)\.min\(1\)\.max\(300\)\.optional\(\)/);
  const { renderGameEditor, renderNewGame } = await import('../scripts/game-editor.mjs');
  const [game] = JSON.parse(file('src/data/games.json'));
  for (const html of [await renderGameEditor(game.id, 'token'), await renderNewGame('token')])
    assert.match(html, /<label for="titleTranslation">Переклад назви \(необов'язково\)<\/label><input id="titleTranslation" name="titleTranslation"/);
  const editor = file('scripts/game-editor.mjs');
  assert.match(editor, /if \(!nextGame\.titleTranslation\) delete nextGame\.titleTranslation;/);
  assert.match(editor, /\.\.\.\(titleTranslation \? \{ titleTranslation \} : \{\}\)/);
});
