import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = path => readFileSync(join(root,path),'utf8');
const page = read('src/pages/games/[slug]/index.astro');
const sidebar = read('src/components/PageSidebar.astro');
const info = read('src/components/GameInfoSidebar.astro');
const tags = read('src/components/GameTagChips.astro');

test('technical row keeps the record date and edit action without breadcrumbs', () => {
  const toolbar = read('src/components/PageToolbar.astro');
  assert.match(page, /<PageToolbar kind="game" id=\{game\.id\}/);
  assert.match(toolbar, /<CatalogUpdated\b/);
  assert.match(toolbar, /data-history-open/);
  assert.doesNotMatch(page, /breadcrumbs|poster-actions|record-date|hero-developers/);
  assert.doesNotMatch(info, /ukPoints|б\./);
});
test('all developer cards in main column, no cards in sidebar', () => {
  const main = page.split('<article class="main-column">')[1].split('</article>')[0];
  assert.match(main, /<DeveloperCard developer=/);
  assert.match(main, /<GameContributorCards/);
  const aside = page.split('<PageSidebar')[1].split('</PageSidebar>')[0];
  assert.doesNotMatch(aside, /DeveloperCard|gameDevelopers\.map/);
});
test('localization and chronology shown on sidebar without RU/region sections', () => {
  assert.match(page, /<GameInfoSidebar/);
  assert.match(sidebar, /<slot name="before"\s*\/>/);
  assert.match(info, /ukStatus/);
  assert.match(info, /lastActivity/);
  assert.doesNotMatch(page, /localization\.ru|Регіональна доступність|Російська локалізація/);
});
test('head year limited to full release or legacy released year', () => {
  assert.match(page, /fullMilestone\?\.kind === 'full_release'/);
  assert.match(page, /game\.releaseStatus === 'released'/);
  assert.match(page, /release-year/);
});
test('tags row, ratings slot, summary and detail warnings retained', () => {
  assert.match(page, /<GameTagChips gameId=\{game\.id\} genres=\{game\.genres\}/);
  assert.match(tags, /tags\.filter\(tag => !normalizedGenres\.has/);
  assert.match(tags, /genres\.map\(genre => \(\s*<a[^>]*href=\{genreFilterHref\(genre\)\}/);
  assert.match(tags, /visibleTags\.map\(tag => \(\s*<a[^>]*href=\{tagFilterHref\(tag\.id\)\}/);
  // Ratings live in «Відомості»; the old placeholder next to the title is gone.
  assert.doesNotMatch(page, /rating-placeholder/);
  assert.doesNotMatch(page, /mode="summary"/);
  assert.match(page, /mode="details"/);
  assert.match(page, /EvidenceList/);
});
test('the tag row has a collapsed overflow control under the game title', () => {
  assert.match(page, /<\/h1>[\s\S]*?<GameTagChips[\s\S]*?<DescriptionTabs subject="game"/);
  assert.match(tags, /\.chip-row\[data-enhanced\]\{flex-wrap:nowrap\}/);
  assert.match(tags, /<button[^>]*data-chip-toggle hidden\s+aria-expanded="false"\s+aria-controls=/);
  assert.match(tags, /data-chip-overflow hidden/);
});
test('гра без описів має текстову заглушку, а прапори мають підписи мов', () => {
  const descriptions = read('src/components/DescriptionTabs.astro');
  assert.match(descriptions, /tabs\.length > 0 \? \([\s\S]*\) : <p class="description-empty">\{names\.empty\}<\/p>/);
  assert.match(descriptions, /game: \{label: 'Описи гри', empty: 'Опису гри поки немає\.'\}/);
  assert.match(descriptions, /developer: \{label: 'Описи розробника', empty: 'Опису розробника поки немає\.'\}/);
  assert.match(descriptions, /uk: \{country: 'ua', name: 'Українською'\}/);
  assert.match(descriptions, /en: \{country: 'gb', name: 'Англійською'\}/);
  assert.match(descriptions, /<img class="tab-language-flag"[^>]*alt=\{languageFlags\[tab\.steam\.language\]\.name\}/);
  for (const country of ['ua', 'gb']) {
    assert.match(read(`public/description-flags/${country}.svg`), /^<svg\b/);
  }
});
test('layout includes explicit min-widths and responsive breakpoints', () => {
  assert.match(page, /grid-template-columns:minmax\(0,1fr\) 320px/);
  assert.match(page, /@media\(max-width:930px\)/);
  assert.match(page, /box-sizing:border-box/);
});
test('edit history: toolbar button opens a compact side panel; each applied edit has its own page', () => {
  const toolbar = read('src/components/PageToolbar.astro');
  const drawer = read('src/components/EditHistory.astro');
  const developerPage = read('src/pages/developers/[slug].astro');
  const editPage = read('src/pages/edits/[id].astro');
  const queue = read('src/lib/local-review-queue.mjs');
  // One button, always shown: it opens the history, where the local editors are (dev server only).
  assert.match(toolbar, /<button[^>]*data-history-open aria-controls="edit-history"/);
  assert.doesNotMatch(toolbar, /LocalEditLink|historyCount > 0 &&\s*\(/);
  assert.match(drawer, /import\.meta\.env\.DEV && \([\s\S]*Створити правку[\s\S]*Додати твердження/);
  assert.doesNotMatch(read('src/components/GameCard.astro') + read('src/components/DeveloperCard.astro'), /edit-mini|4311/);
  assert.match(drawer, /<dialog class="history-drawer" id="edit-history"/);
  assert.match(drawer, /showModal\(\)/);
  assert.match(drawer, /location\.hash === '#edit-history'/);
  assert.doesNotMatch(drawer, /formatHistoryValue|<details/);
  for (const [source, kind] of [[page, 'game'], [developerPage, 'developer']]) {
    assert.match(source, new RegExp(`historyRows\\('${kind}', \\w+\\.id, localReviewQueue\\(\\)(?:, \\{.*createdAt: \\w+\\.createdAt \\})?\\)`));
    assert.doesNotMatch(source, /historyCount/);
    assert.match(source, new RegExp(`<EditHistory rows=\\{history\\} kind="${kind}"`));
  }
  assert.match(editPage, /allHistory\(\)\.map\(entry => \(\{ params: \{ id: entry\.id \}/);
  assert.match(editPage, /#edit-history/);
  // Unapplied edits come from the local queue on the dev server only.
  assert.match(queue, /if \(!import\.meta\.env\?\.DEV\) return \[\];/);
});

test('statements: each own statement is one collapsible line; related ones are grouped by entity', () => {
  const statements = read('src/components/WarningStatements.astro');
  assert.match(statements, /<details class="statement">\s*<summary class="row-heading">/);
  assert.match(statements, /entityGroups\.map\(group =>/);
  // Points come first in a row; the totals above name the kinds instead of group headings.
  assert.match(statements, /<summary class="row-heading"><span class="points"[^>]*>\{points\(row\)\}<\/span><strong>/);
  assert.match(statements, /<dt>Нейтральні<\/dt>/);
  assert.doesNotMatch(statements, /Джерела — на сторінках|<h3>\{group\.label\}/);
  assert.match(statements, /claimPolarities/);
});

test('long descriptions fold: by the poster on a game page, after about ten lines elsewhere', () => {
  const tabs = read('src/components/DescriptionTabs.astro');
  assert.match(page, /<div class="poster" data-description-anchor>/);
  assert.match(page, /<DescriptionTabs subject="game" limit="anchor"/);
  assert.match(tabs, /data-description-more[^>]*hidden>Розгорнути опис/);
  assert.match(tabs, /line \* 10/);
});
