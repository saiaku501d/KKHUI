import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

// The site's voice (AGENTS.md, «Texts on the site»): visitors are «ви», the catalog speaks of itself impersonally or in the
// third person — no «ти», no «ми». The check looks at the text of the site's pages, components, content and the Worker's
// messages; code comments are left out. It catches the usual forms, not every one: a reader still has the last word.
const root = new URL('../', import.meta.url).pathname;
const sources = dir => readdirSync(join(root, dir)).flatMap(name => {
  const path = join(dir, name);
  return statSync(join(root, path)).isDirectory() ? sources(path) : /\.(astro|ts|md|js|mjs)$/.test(name) ? [path] : [];
});
const files = [...['src/pages', 'src/components', 'src/content', 'src/layouts', 'src/lib', 'worker'].flatMap(sources),
  'scripts/link-policy.mjs', 'src/data/warning-standards.json'];

const ti = /(?<![\p{L}'’])(ти|тобі|тебе|твій|твоя|твоє|твої|твого|твоєї|знаєш|бачиш|отримаєш|можеш|хочеш|знайдеш|напиши|обери|вкажи|додай|відкрий|поясни|опиши|запропонуй|спробуй|зачекай|онови|познач|прибери|залиш|розгорни|зітри|почни|шукай|перекладай|пиши|дивись|копіюй)(?![\p{L}'’])/iu;
const mi = /(?<![\p{L}'’])(ми|нас|нам|нами|наш\p{L}*|\p{L}+(?:аємо|уємо|юємо)|дякуємо|надсилаємо)(?![\p{L}'’])/iu;
// Words that only look like the forms: nouns and the like.
const allowed = /(?<![\p{L}])(зміни|назви)(?![\p{L}])/iu;

test('голос сайту: до відвідувачів — «ви», про себе каталог — без «ми»', () => {
  const found = [];
  for (const path of files) {
    readFileSync(join(root, path), 'utf8').split('\n').forEach((line, index) => {
      const text = line.trim();
      if (/^(\/\/|\*|\/\*|\{\/\*|#)/.test(text) || !/[А-Яа-яІіЇїЄєҐґ]/.test(text)) return;
      for (const pattern of [ti, mi]) {
        const match = pattern.exec(text);
        if (match && !allowed.test(match[0])) found.push(`${path}:${index + 1}: «${match[0]}» — ${text.slice(0, 120)}`);
      }
    });
  }
  assert.deepEqual(found, []);
});
