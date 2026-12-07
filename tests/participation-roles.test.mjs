import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseCustomRoles, roleLabel, rolesText, typicalRoles } from '../scripts/participation-roles.mjs';
import { validateParticipation } from '../scripts/participation-validation.mjs';

test('типові ролі покривають список команди SteamUP', () => {
  // Game designer, Project Manager, 3D Animations, Programmer, English Translation, Writer, 2D Artist,
  // Scene Writer, Artist (character), Pixel Artist, Battle module animations, UI/HUD Designer.
  for (const key of ['game_design', 'project_management', 'animation3d', 'programming', 'translation', 'writing', 'art',
    'character_design', 'pixel_art', 'animation2d', 'ui_design']) assert.ok(typicalRoles[key], key);
});

test('ролі: назви з довідника, свої ролі, примітка й колишній учасник', () => {
  assert.equal(roleLabel('art'), '2D-арт');
  assert.equal(roleLabel('Режисура катсцен'), 'Режисура катсцен');
  assert.equal(rolesText({roles: ['art', 'character_design'], note: 'дизайн Аделіни', former: true}),
    '2D-арт, Дизайн персонажів (дизайн Аделіни) · колишній учасник');
  assert.equal(rolesText({roles: ['writing'], former: true}, {former: false}), 'Сценарій');
  // A typical role typed by hand becomes its key; others stay as written.
  assert.deepEqual(parseCustomRoles(' піксель-арт , Режисура   катсцен,,'), ['pixel_art', 'Режисура катсцен']);
});

test('перевірка даних: щонайменше одна роль, без повторів; старе поле role більше не приймається', () => {
  const developers = [{id: 'studio', type: 'studio'}, {id: 'p', type: 'person'}];
  const membership = over => ({id: 'mbr-00000000-0000-4000-8000-000000000001', personId: 'p', organizationId: 'studio',
    roles: ['art'], sourceUrl: null, ...over});
  const run = item => validateParticipation({memberships: [item], credits: []}, developers, []);
  assert.deepEqual(run(membership({former: true, note: 'сцени'})), []);
  assert.notDeepEqual(run(membership({roles: []})), []);
  assert.notDeepEqual(run(membership({roles: ['art', 'art']})), []);
  assert.notDeepEqual(run({...membership(), roles: undefined, role: 'Арт'}), []);
  const stored = JSON.parse(readFileSync(new URL('../src/data/participation.json', import.meta.url), 'utf8'));
  assert.ok([...stored.memberships, ...stored.credits].every(item => Array.isArray(item.roles) && !('role' in item)));
});
