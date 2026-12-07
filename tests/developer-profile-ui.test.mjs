import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
const get = path => readFile(new URL(path, import.meta.url), 'utf8');
test('page uses confirmed credit IDs, not studio membership, for the game list', async () => {
  const page = await get('../src/pages/developers/[slug].astro');
  assert.match(page, /participation\.credits\.filter\(credit => credit\.personId === developer\.id\)/);
  assert.match(page, /relatedGameIds = new Set/);
  assert.doesNotMatch(page, /organizationId\).*developerIds/);
  assert.match(page, /<PageToolbar kind="developer" id=\{developer\.id\}/);
});
test('side links, profile tabs and warnings are isolated components', async () => {
  const [page, sidebar] = await Promise.all([
    get('../src/pages/developers/[slug].astro'),
    get('../src/components/PageSidebar.astro'),
  ]);
  assert.match(page, /<PageSidebar\b[\s\S]*?links=\{visibleLinks\}\s+linksTitle="Ресурси розробника"/);
  assert.match(sidebar, /links\.filter\(item => item\.public !== false\)/);
  assert.match(sidebar, /<LinksList links=\{visibleLinks\} title=\{linksTitle\}/);
  assert.match(page, /<DescriptionTabs subject="developer" catalog=\{profile\?\.about\} sources=\{publicSourceDescriptions\(developer, 'developer'\)\} \/>/);
  assert.doesNotMatch(page, /DeveloperTextTabs|profile\?\.history/);
  assert.doesNotMatch(page, /WarningStatements mode="summary"/);
  assert.match(page, /WarningStatements mode="details" rating=\{rating\}/);
  assert.match(page, /data-collapsible-grid/);
  assert.doesNotMatch(page, /breadcrumbs/);
  assert.doesNotMatch(page, /DeveloperWarnings|profile\?\.warnings/);
});
test('developer card has no nested hyperlinks and no edit button (editing is in the edit history panel)', async () => {
  const card = await get('../src/components/DeveloperCard.astro');
  assert.match(card, /<div class="developer-card">/);
  assert.doesNotMatch(card, /edit-mini|developer-editor/);
});
