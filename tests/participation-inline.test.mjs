import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateParticipation } from '../scripts/participation-validation.mjs';

const developers = [
  {id: 'studio', type: 'studio'}, {id: 'team', type: 'team'}, {id: 'solo', type: 'person'}, {id: 'member', type: 'person'},
];
const games = [{id: 'g1', developerIds: ['studio']}, {id: 'g2', developerIds: ['solo']}];
const id = n => `credit-00000000-0000-4000-8000-00000000000${n}`;
const inline = (n, over = {}) => ({id: id(n), gameId: 'g1', person: {name: 'Anna K.', country: 'Польща', url: 'https://example.org/anna'},
  organizationId: null, role: 'Ілюстрації', sourceUrl: null, ...over});
const doc = credits => ({memberships: [], credits});

test('внесок учасника без сторінки: ім\'я, роль, країна й посилання без запису розробника', () => {
  assert.deepEqual(validateParticipation(doc([inline(1), inline(2, {organizationId: 'studio', role: 'Музика'})]), developers, games), []);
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
  assert.match(page, /inlineCreditsOfDeveloper\(developer\.id/);
  assert.match(lib, /credit\.organizationId === developerId \|\| \(credit\.organizationId === null && own\.has\(credit\.gameId\)\)/);
  assert.match(cards, /<InlineContributors credits=\{inlineCredits\} \/>/);
});
