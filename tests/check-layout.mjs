import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
const base = new URL('../', import.meta.url);
function file(path) { return readFileSync(new URL(path, base), 'utf8'); }
test('card retains catalog filtering hooks and compact fields', () => {
 const code = file('src/components/GameCard.astro');
 for (const token of ['data-game-card','data-search','data-status','data-uk','data-developers','data-genres','getCardDate','rating?.severity','text-overflow:ellipsis','getEngineBadge']) assert.ok(code.includes(token), token);
 assert.ok(!code.includes('Українська:')); // localization not displayed on the card
});
test('page retains existing resources, participation, and evidence', () => {
 const code = file('src/pages/games/[slug]/index.astro');
 const info = file('src/components/GameInfoSidebar.astro');
 const contributors = file('src/components/GameContributorCards.astro');
 const sidebar = file('src/components/PageSidebar.astro');
 assert.match(code, /<PageSidebar links=\{\[\.\.\.game\.links, \.\.\.developerLinks\]\}/);
 assert.match(sidebar, /<LinksList links=\{visibleLinks\}/);
 assert.match(code, /<GameInfoSidebar\s+slot="before"\s+dates=\{extended\.dates\}/);
 for (const slot of ['firstKnown', 'lastActivity', 'releaseMilestone']) {
  assert.ok(info.includes(`dates?.${slot}`), slot);
 }
 assert.match(code, /<GameContributorCards gameId=\{game\.id\}/);
 assert.match(contributors, /\.filter\(credit => credit\.gameId === gameId && credit\.personId\)/);
 assert.match(code, /<EvidenceList gameId=\{game\.id\}/);
 assert.match(code, /<WarningStatements mode="details" rating=\{rating\} subject=\{\{ kind: 'game', id: game\.id \}\} \/>/);
 assert.doesNotMatch(code, /GameWarnings|game\.warnings/);
 assert.match(code, /<PageToolbar kind="game" id=\{game\.id\}/);
 assert.match(code, /<DescriptionTabs subject="game" limit="anchor" catalog=\{catalogDescription\} steam=\{steamDescription\}/);
 assert.doesNotMatch(code, /Регіональна доступність/);
});
test('short and full warning modes point at the same details', () => {
 const code = file('src/components/WarningStatements.astro');
 assert.ok(code.includes('href="#statements-details"'));
 assert.ok(code.includes("id={mode === 'details' ? 'statements-details' : undefined}"));
 assert.match(file('src/pages/games/[slug]/index.astro'), /class="poster-warning"[^>]*href="#statements-details"/);
});
