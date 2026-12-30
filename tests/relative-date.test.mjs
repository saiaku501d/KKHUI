import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { relativeDay, relativeDaysLimit } from '../src/lib/relative-date.ts';

// Noon of 30.12.2026 on the visitor's clock.
const now = new Date(2026, 11, 30, 12, 0);

test('недавня дата словами — до місяця; давніша й майбутня — датою', () => {
  const said = date => relativeDay(date, now);
  assert.equal(relativeDaysLimit, 30);
  assert.deepEqual([
    '2026-12-31', '2026-12-30', '2026-12-29', '2026-12-28', '2026-12-26', '2026-12-25', '2026-12-24',
    '2026-12-23', '2026-12-17', '2026-12-16', '2026-12-09', '2026-12-02', '2026-11-30', '2026-11-29', '2027-01-02', 'вчора',
  ].map(said), [
    'сьогодні', 'сьогодні', 'вчора', '2 дні тому', '4 дні тому', '5 днів тому', '6 днів тому',
    'тиждень тому', 'тиждень тому', '2 тижні тому', '3 тижні тому', '4 тижні тому', '4 тижні тому', null, null, null,
  ]);
  // Midnight on the visitor's side: the calendar day counts, not 24 hours.
  assert.equal(relativeDay('2026-12-29', new Date(2026, 11, 30, 0, 5)), 'вчора');
  assert.equal(relativeDay('2026-12-29', new Date(2026, 11, 29, 23, 55)), 'сьогодні');
});

test('головна: дата оновлення гри — словами в браузері, сама дата — при наведенні й без JavaScript', () => {
  const home = readFileSync(new URL('../src/pages/index.astro', import.meta.url), 'utf8');
  assert.match(home, /<time datetime=\{news\.date\} data-relative-date>\{news\.date\}<\/time>/);
  assert.match(home, /showRelativeDates\(document\.querySelector\('\.updates'\) \?\? document\);/);
  const lib = readFileSync(new URL('../src/lib/relative-date.ts', import.meta.url), 'utf8');
  assert.match(lib, /time\.title = time\.textContent\?\.trim\(\) \|\| time\.dateTime;/);
});
