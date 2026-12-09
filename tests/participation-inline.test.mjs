import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateParticipation } from '../scripts/participation-validation.mjs';
import { allInlineRows, inlineRowsOfDeveloper, inlineRowsOfGame } from '../src/lib/participation.ts';

const developers = [
  {id: 'studio', type: 'studio'}, {id: 'team', type: 'team'}, {id: 'solo', type: 'person'}, {id: 'member', type: 'person'},
];
const games = [{id: 'g1', developerIds: ['studio']}, {id: 'g2', developerIds: ['solo']}];
const id = n => `credit-00000000-0000-4000-8000-00000000000${n}`;
const inline = (n, over = {}) => ({id: id(n), gameId: 'g1', person: {name: 'Anna K.', country: 'Польща', url: 'https://example.org/anna'},
  organizationId: null, roles: ['art'], sourceUrl: null, ...over});
const doc = credits => ({memberships: [], credits});

test('внесок учасника без сторінки: ім\'я, роль, країна й посилання без запису розробника', () => {
  assert.deepEqual(validateParticipation(doc([inline(1), inline(2, {organizationId: 'studio', roles: ['music']})]), developers, games), []);
  // Exactly one of personId and person.
  assert.match(validateParticipation(doc([inline(1, {personId: 'member'})]), developers, games).join('\n'), /або розробника/);
  const {person, ...neither} = inline(1);
  assert.match(validateParticipation(doc([neither]), developers, games).join('\n'), /або розробника/);
  // The team must be a team or studio; the same person with the same role in a game is a repeat.
  assert.match(validateParticipation(doc([inline(1, {organizationId: 'solo'})]), developers, games).join('\n'), /не є team\/studio/);
  assert.match(validateParticipation(doc([inline(1), inline(2, {person: {name: 'anna k.'}})]), developers, games).join('\n'), /Дублюється/);
  assert.match(validateParticipation(doc([inline(1, {person: {name: 'Anna', url: 'ftp://x'}})]), developers, games).join('\n'), /url/);
});

test('сторінки: учасники без сторінки — у грі під картками й окремим блоком у розробника під «Учасниками»', () => {
  const page = readFileSync(new URL('../src/pages/developers/[slug].astro', import.meta.url), 'utf8');
  const lib = readFileSync(new URL('../src/lib/participation.ts', import.meta.url), 'utf8');
  const cards = readFileSync(new URL('../src/components/GameContributorCards.astro', import.meta.url), 'utf8');
  const order = ['id="affiliations"', 'id="other-contributors"', '<WarningStatements'].map(mark => page.indexOf(mark));
  assert.ok(order.every(index => index > 0) && order[0] < order[1] && order[1] < order[2], String(order));
  // A block of its own after the members' section, not inside its list.
  assert.match(page.slice(order[0], order[1]), /<\/section>\s*\)\}\s*\{otherContributors\.length > 0 && \(/);
  assert.match(page, /inlineRowsOfDeveloper\(developer\.id/);
  assert.match(cards, /<InlineContributors rows=\{inlineRows\} \/>/);
});

test('учасник без сторінки в складі команди — без гри; членство й внески однієї людини — один рядок у студії', () => {
  const member = (n, name, over = {}) => ({id: `mbr-00000000-0000-4000-8000-00000000000${n}`, person: {name}, organizationId: 'studio',
    roles: ['writing'], sourceUrl: null, ...over});
  const data = {
    memberships: [member(1, 'Alice'), member(2, 'Eollyn', {roles: ['art', 'character_design'], note: 'дизайн Аделіни', former: true})],
    credits: [inline(1, {person: {name: 'eollyn', country: 'Польща'}}), inline(2, {person: {name: 'Bob'}, gameId: 'g2', organizationId: 'studio'})],
  };
  assert.deepEqual(validateParticipation(data, developers, games), []);
  assert.match(validateParticipation({memberships: [member(1, 'Alice', {organizationId: 'solo'})], credits: []}, developers, games).join('\n'), /не є team\/studio/);
  assert.match(validateParticipation({memberships: [member(1, 'Alice'), member(2, 'alice')], credits: []}, developers, games).join('\n'), /Повторюється/);

  const rows = inlineRowsOfDeveloper('studio', games, data);
  assert.deepEqual(rows.map(row => [row.person.name, row.roles, row.gameIds]), [
    ['Bob', '2D-арт', ['g2']], ['Alice', 'Сценарій', []],
    ['Eollyn', '2D-арт, Дизайн персонажів (дизайн Аделіни)', ['g1']],
  ]);
  // «Former» is a tag of its own, not part of the roles.
  assert.deepEqual(rows.map(row => row.former), [false, false, true]);
  assert.equal(rows[2].person.country, 'Польща');
  // A game shows only credits: membership in the team does not prove work on every game.
  assert.deepEqual(inlineRowsOfGame('g1', data).map(row => row.person.name), ['eollyn']);
  assert.deepEqual(inlineRowsOfGame('g2', data).map(row => row.person.name), ['Bob']);
  // The list of all developers: one row per person, with teams and games.
  const all = allInlineRows(data);
  assert.deepEqual(all.map(row => [row.person.name, row.organizationIds, row.gameIds]),
    [['Bob', ['studio'], ['g2']], ['Alice', ['studio'], []], ['Eollyn', ['studio'], ['g1']]]);
});
