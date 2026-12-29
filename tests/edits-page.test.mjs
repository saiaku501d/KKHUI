import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { formatHistoryDate } from '../src/lib/edit-history.ts';

const file = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const page = file('src/pages/edits/index.astro');

test('«Долучитися»: три колонки — опис і віхи ліворуч, правки посередині, кнопки праворуч; права «плаває» до кінця сторінки', () => {
  assert.match(page, /grid-template-columns:200px minmax\(0,1fr\) 250px;grid-template-rows:auto auto 1fr;\s*grid-template-areas:'intro title right' 'intro center right' 'milestones center right'/);
  // The left column scrolls with the page; the intro (two sentences and the time of the check) is in it.
  assert.match(page, /<aside class="intro" aria-labelledby="intro-title">\s*<h2 id="intro-title" class="side-title">Як це працює<\/h2>\s*<p class="lead">Кожна пропозиція проходить перевірку\. Свою шукай за номером, отриманим після надсилання\. Якщо редактор щось уточнить, правку буде позначено «Застосовано зі змінами»\.<\/p>/);
  // «Оновлення»: the check of the sources (from the Worker), the latest edit of the editor and of a visitor.
  assert.match(page, /<div class="sync-status" data-sync-status data-checked-at=\{builtCheckedAt\}>\s*<dt>Перевірка джерел<\/dt>/);
  assert.match(page, /\{ origin: 'editor', label: 'Правка редактора' \}, \{ origin: 'community', label: 'Правка відвідувача' \}/);
  // The newest milestone first.
  assert.match(page, /\}\)\.toSorted\(\(a, b\) => b\.at\.localeCompare\(a\.at\)\);/);
  assert.match(page, /<aside class="milestones" aria-labelledby="milestones-title">/);
  assert.match(page, /<h1 class="title">Долучитися<\/h1>/);
  assert.match(page, /\.side\{position:sticky;top:calc\(var\(--header-height\) \+ 18px\)/);
  assert.match(page, /<aside class="side right" aria-labelledby="actions-title">\s*<h2 id="actions-title" class="side-title">Як допомогти<\/h2>/);
  // The side columns start on the line of the page's title.
  assert.match(page, /\.intro\{grid-area:intro\}/);
  assert.match(page, /<h2 id="milestones-title" class="side-title">Віхи<\/h2>/);
  // On a phone the ways to help come first.
  assert.match(page, /grid-template-areas:'right' 'title' 'intro' 'center' 'milestones'/);
  // Hidden rows stay hidden whatever display they have.
  assert.match(page, /\.edits-page \[hidden\]\{display:none !important\}/);
  assert.equal(formatHistoryDate('2026-12-11T23:32:54.164Z'), '12.12.2026');
});

test('кнопки без описів, у групах: запропонувати гру й розробника · виправити · посібник · експорт · Telegram окремо', () => {
  const actions = page.slice(page.indexOf('<nav class="actions">'), page.indexOf('</nav>', page.indexOf('<nav class="actions">')));
  const groups = actions.split('<div class="group">').slice(1).map(group => [...group.matchAll(/href="([^"]+)"/g)].map(match => match[1]));
  assert.deepEqual(groups, [['/suggest-game/', '/suggest-developer/'], ['/games/'], ['/guide/', '/data-sources/'], ['/export/']]);
  assert.doesNotMatch(actions.slice(0, actions.indexOf('action contact')), /<span>/, 'без описів під кнопками');
  assert.match(actions, /<a class="action contact" href=\{feedbackHref\} target="_blank" rel="noopener noreferrer">\s*<ActionIcon name="telegram" \/>/);
  // An icon on each: plus, a person with a plus, a pencil, a book, a question mark, a download; Telegram's own logo.
  assert.deepEqual([...actions.matchAll(/<ActionIcon name="([a-z-]+)" \/>/g)].map(match => match[1]),
    ['plus', 'user-plus', 'pencil', 'book', 'question', 'download', 'telegram']);
  // Telegram's logo inline (read from the footer's icon at build), not a CSS mask: it shows in every browser.
  assert.match(file('src/components/ActionIcon.astro'), /import telegramSvg from '\.\.\/\.\.\/public\/platform-icons\/telegram\.svg\?raw';/);
  assert.match(file('src/components/ActionIcon.astro'), /<svg class="action-icon brand" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="currentColor"><path d=\{telegramPath\} \/><\/svg>/);
});

test('історія — усі правки: фільтри «хто» (Steam та itch.io за замовчуванням ✕), «що», «рішення»; сторінки по 35; адреса', () => {
  assert.match(page, /const pageSize = 35;/);
  assert.doesNotMatch(page, /const pageSize = 50;/);
  // The filters stand in the right column, under the buttons; on a phone the script puts them over the list.
  assert.match(page, /<div class="filters-slot" data-filters-slot="side">\s*<h2 id="filters-title" class="side-title">Фільтри історії<\/h2>\s*<form class="filters"/);
  assert.match(page, /<div class="filters-slot" data-filters-slot="main"><\/div>/);
  assert.match(page, /const phone = matchMedia\('\(max-width: 820px\)'\);/);
  // The pages' bar: in the middle, without «1–50 з N».
  assert.match(page, /\.pages\{position:sticky;bottom:12px;z-index:3;display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:6px;\s*width:fit-content;/);
  // Five page numbers in a row around the current one (three on a phone), leaning inward at the ends; «…» for two or more.
  assert.match(page, /const span = Math\.min\(narrow\.matches \? 3 : 5, total\);/);
  assert.match(page, /return gap === 2 \? \[number - 1, number\] : gap > 2 \? \[null, number\] : \[number\];/);
  assert.doesNotMatch(page, /className: 'range'/);
  // The bar of pages floats at the bottom of the window while the list goes on.
  assert.match(page, /\.pages\{position:sticky;bottom:12px;/);
  assert.match(page, /\{ value: 'steam', label: 'Синхронізація Steam', default: 'exclude' \}/);
  assert.match(page, /\{ value: 'itch', label: 'Синхронізація itch\.io', default: 'exclude' \}/);
  assert.match(page, /\{ value: 'created', label: 'Додавання запису' \}, \{ value: 'updated', label: 'Редагування' \}/);
  assert.match(page, /\{ value: 'accepted', label: 'Прийнято', count: applied\.filter\(entry => !entry\.adjusted\)\.length \},\s*\{ value: 'adjusted', label: 'Прийнято зі змінами'[^}]*\},\s*\{ value: 'rejected', label: 'Відхилено', count: allRejected\(\)\.length \}/);
  assert.match(page, /data-origin=\{entry\.origin\} data-action=\{entry\.action\}\s+data-decision=\{decision\} hidden=\{!defaultPage\.has\(index\)\}/);
  // Built with the default view: without Steam's syncs, the first page.
  assert.match(page, /const shownByDefault = decided\.flatMap\(\(\{ entry \}, index\) => leftOut\.has\(entry\.origin\) \? \[\] : \[index\]\);/);
  // Three states by clicking, as in the catalog; the address keeps them («f» — differs from the default view).
  assert.match(page, /const cycle: FilterState\[\] = \['', 'include', 'exclude'\];/);
  assert.match(page, /url\.searchParams\.set\('f', '1'\)/);
  assert.match(page, /if \(page > 1\) url\.searchParams\.set\('page', String\(page\)\);/);
  // The suggestion a visitor came for (?ref=) shows even on another page or filtered out.
  assert.match(page, /if \(row\.closest\('\[data-history-list\]'\)\) reveal\(row\);/);
});

test('ліва колонка й фільтри приглушені до наведення чи фокуса; змінені фільтри — яскраві; лише де є наведення', () => {
  assert.match(page, /@media \(hover: hover\)\{\s*\.intro,\.milestones,\.filters-slot\[data-filters-slot='side'\]\{opacity:\.72;transition:opacity \.25s ease\}/);
  assert.match(page, /\.intro:hover,\.intro:focus-within,\.milestones:hover,\.milestones:focus-within,/);
  assert.match(page, /\.filters-slot:has\(\.filters\[data-changed\]\)\{opacity:1\}/);
  assert.match(page, /filters\.toggleAttribute\('data-changed', changed\);/);
  assert.match(page, /@media \(prefers-reduced-motion: reduce\)/);
});

test('змінені поля — бейджами посередині рядка: чотири, далі «+N»; на телефоні — під назвою', () => {
  assert.match(page, /const chipsShown = 4;/);
  assert.match(page, /\{shown\.map\(label => <span class="chip">\{label\}<\/span>\)\}/);
  assert.match(page, /\{rest\.length > 0 && <span class="chip more" title=\{rest\.join\(', '\)\}>\+\{rest\.length\}<\/span>\}/);
  assert.match(page, /\.rows li\{display:grid;grid-template-columns:auto minmax\(0,1fr\) minmax\(0,1\.15fr\) auto;align-items:center;/);
  assert.match(page, /\.fields\{grid-column:3;grid-row:1 \/ span 2;display:flex;flex-wrap:wrap;/);
  assert.match(page, /@media \(max-width:640px\)\{[\s\S]*?\.rows \.fields\{grid-column:2;grid-row:3\}/);
  // The rows the browser adds (from the Worker) have the badges too.
  assert.match(page, /fields\.append\(\.\.\.chips\.slice\(0, 4\)\.map\(label => make\('span', \{ className: 'chip', textContent: label \}\)\)\);/);
});

test('«Долучитися» — за датою подання; рядок історії — одна кнопка (назва запису — своє посилання над нею)', () => {
  assert.match(page, /const madeAt = \(entry: \{ submittedAt\?: string; appliedAt\?: string; decidedAt\?: string \}\) => entry\.submittedAt \?\? entry\.appliedAt \?\? entry\.decidedAt \?\? '';/);
  assert.match(page, /const applied = allHistory\(\)\.toSorted\(\(a, b\) => madeAt\(b\)\.localeCompare\(madeAt\(a\)\)\);/);
  assert.match(page, /<time datetime=\{madeAt\(entry\)\}>\{formatHistoryTime\(madeAt\(entry\)\)\}<\/time>/);
  assert.match(page, /<a class="row-link" href=\{editPagePath\(entry\)\}/);
  assert.match(page, /\.row-link\{position:absolute;inset:0;z-index:0;/);
  assert.match(page, /\.rows li:has\(> \.row-link\) :is\(\.subject a,\.chip\.more\)\{position:relative;z-index:1\}/);
});

test('сторінка правки: три колонки — пояснення ліворуч, зміни посередині, відомості й ресурси запису праворуч; обидві дати', () => {
  const edit = file('src/pages/edits/[id].astro');
  assert.match(edit, /grid-template-areas:'left title right' 'left center right'/);
  assert.match(edit, /<aside class="side right" aria-labelledby="facts-title">/);
  assert.match(edit, /<h2 id="facts-title" class="side-title">Про правку<\/h2>/);
  // The record the edit changed: a card on top of the right column, the whole card a link to its page.
  assert.match(edit, /<a class="record" href=\{subjectPath\} data-kind=\{item\.subject\.kind\}>/);
  assert.ok(edit.indexOf('class="record"') < edit.indexOf('id="facts-title"'), 'картка — над «Про правку»');
  // An early edit: the names of its fields as badges, and why there are no values.
  assert.match(edit, /<ul class="field-names">\{entry\.changes\.map\(change => <li>\{fieldLabel\(change\.field\)\}<\/li>\)\}<\/ul>/);
  assert.match(edit, /\{item\.submittedAt && <div><dt>Подано<\/dt>/);
  assert.match(edit, /<dt>\{entry\.submittedAt \? 'Прийнято' : 'Час'\}<\/dt>/);
  assert.match(edit, /<LinksList links=\{resources\} showTitle=\{false\} \/>/);
  assert.match(edit, /<aside class="side left" aria-labelledby="explanation-title">/);
});

test('ресурси гри — як на її сторінці: свої посилання й сторінки розробника там, де гри немає (Patreon тощо)', async () => {
  const { developerLinksForGame } = await import('../src/lib/game-resources.ts');
  const developers = [{ id: 'd', name: 'Студія', links: [
    { id: 'p', platform: 'patreon', label: '', url: 'https://patreon.com/s', public: true },
    { id: 'x', platform: 'x', label: '', url: 'https://x.com/s', public: true },
    { id: 'b', platform: 'boosty', label: '', url: 'https://boosty.to/s', public: true, inactive: { since: '2026' } },
  ] }];
  const game = { links: [{ id: 'g', platform: 'steam', label: 'Steam', url: 'https://store.steampowered.com/app/1/', public: true }], developerIds: ['d'] };
  assert.deepEqual(developerLinksForGame(game, developers).map(link => [link.id, link.label]), [['developer-d-p', 'Patreon · Студія']]);
  // A game with its own working Patreon page: the developer's is not offered.
  const own = { ...game, links: [...game.links, { id: 'gp', platform: 'patreon', label: '', url: 'https://patreon.com/g', public: true }] };
  assert.deepEqual(developerLinksForGame(own, developers), []);
  // The same rule on the game's page, the edit's page and in the panel.
  assert.match(file('src/pages/games/[slug]/index.astro'), /const developerLinks = developerLinksForGame\(/);
  assert.match(file('src/pages/edits/[id].astro'), /\.\.\.developerLinksForGame\(\{ links: game\.links, developerIds: game\.developerIds as string\[\] \}, developers\)/);
  assert.match(file('scripts/editor-panel.mjs'), /const developerLinks = kind === "game" && record \? developerLinksForGame\(record, developers\) : \[\];/);
});

test('частини однієї форми: група правок редактора, номер пропозиції відвідувача; сторінка правки показує решту', async () => {
  const { makeCatalogEdit } = await import('../scripts/catalog-edits.mjs');
  const { historyEntry } = await import('../scripts/edit-history.mjs');
  const { publicPendingEdits } = await import('../scripts/pending-edits.mjs');
  const group = 'form-12345678-1234-1234-1234-123456789abc';
  const edit = makeCatalogEdit({ kind: 'game', recordId: 'g', before: { id: 'g', title: 'A' }, after: { id: 'g', title: 'B' }, group });
  assert.equal(edit.group, group);
  assert.equal(historyEntry(edit, { changes: edit.changes, appliedAt: '2026-12-29T10:00:00.000Z' }).group, group);
  const [pending] = publicPendingEdits([{ id: edit.id, origin: 'catalog_editor', status: 'needs_review', edit, observedAt: '2026-12-29T09:00:00.000Z' }]);
  assert.equal(pending.group, group);
  assert.equal(makeCatalogEdit({ kind: 'game', recordId: 'g', before: { id: 'g', title: 'A' }, after: { id: 'g', title: 'B' } }).group, undefined);
  // The game's fields and its description of one form: one group.
  assert.match(file('scripts/game-editor.mjs'), /const group = `form-\$\{randomUUID\(\)\}`;\s*const gameOutcome = await submitCatalogEdit\("game", original, nextGame, \{ group \}\);/);
  const editPage = file('src/pages/edits/[id].astro');
  assert.match(editPage, /const sameForm = \(other: \{ ref\?: string; group\?: string \}\) => Boolean\(\(item\.ref && other\.ref === item\.ref\) \|\| \(item\.group && other\.group === item\.group\)\);/);
  assert.match(editPage, /<h2 id="parts-title" class="side-title">Інші частини цієї форми<\/h2>/);
});
