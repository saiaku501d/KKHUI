import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderParticipationEditor } from '../scripts/participation-editor.mjs';

test('/participation: членства згруповано за командами, внески — за іграми, групи згортаються', async () => {
  const html = await renderParticipationEditor('token');
  const data = JSON.parse(readFileSync(new URL('../src/data/participation.json', import.meta.url), 'utf8'));
  const teams = new Set(data.memberships.map(item => item.organizationId));
  const games = new Set(data.credits.map(item => item.gameId));
  assert.match(html, /Членства за командами \(\d+\)/);
  assert.match(html, /Внески за іграми \(\d+\)/);
  assert.equal(html.match(/<details class="group">/g)?.length ?? 0, teams.size + games.size);
  // Each group says how many it holds.
  assert.match(html, /<summary><strong>[^<]+<\/strong> <span>\(\d+\)<\/span><\/summary>/);
});

test('черга: рішення щодо правки — у бічній колонці, що лишається на місці під час прокрутки', () => {
  const panel = readFileSync(new URL('../scripts/editor-panel.mjs', import.meta.url), 'utf8');
  assert.match(panel, /<form class="actions decision-layout"[^>]*><div class="proposal-values">\$\{values\}<\/div>[\s\S]*?<aside class="decision-panel"[\s\S]*?value="accept"[\s\S]*?<\/aside>/);
  assert.match(panel, /\.decision-panel\{position:sticky;top:14px;/);
});
