import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ageConfirmationValid, ageGateDays, ageGateKey } from '../src/lib/age-gate.ts';

const file = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('підтвердження віку діє рік з моменту вибору', () => {
  const now = Date.parse('2026-12-08T12:00:00Z');
  assert.equal(ageGateDays, 365);
  assert.equal(ageConfirmationValid('2026-12-08T11:00:00Z', now), true);
  assert.equal(ageConfirmationValid('2025-12-09T12:00:00Z', now), true);
  assert.equal(ageConfirmationValid('2025-12-08T12:00:00Z', now), false, 'рівно рік — питаємо знову');
  assert.equal(ageConfirmationValid('2027-01-01T00:00:00Z', now), false, 'дата з майбутнього не рахується');
  for (const stored of [null, undefined, '', 'yes', 'true']) assert.equal(ageConfirmationValid(stored, now), false, String(stored));
});

test('екран 18+ на кожній сторінці: спільний макет, мітки для пошуковиків і фільтрів', () => {
  const layout = file('src/layouts/BaseLayout.astro');
  assert.match(layout, /<AgeGate \/>/);
  assert.match(layout, /<meta name="rating" content="adult" \/>/);
  assert.match(layout, /RTA-5042-1996-1400-1577-RTA/);
  // The head script reads the same key and lifetime, so a returning visitor does not see the screen flash.
  assert.match(layout, /define:vars=\{\{ ageGateKey, ageGateDays \}\}/);
  assert.match(layout, /localStorage\.getItem\(ageGateKey\)/);
  assert.equal(ageGateKey, 'age-confirmed');

  const gate = file('src/components/AgeGate.astro');
  // Works without JavaScript: the button is a label of a checkbox, CSS hides the screen once it is checked.
  assert.match(gate, /<label class="age-enter" for="age-ok">/);
  assert.match(gate, /\.age-ok:checked ~ \.age-gate\{display:none\}/);
  assert.match(gate, /role="dialog" aria-modal="true"/);
  // Until confirmed, the page behind is hidden from sight, keyboard and screen readers.
  assert.match(gate, /> :not\(\.age-gate\):not\(\.age-ok\)\{visibility:hidden\}/);
  // The layout is the only page shell, so every page gets the screen.
  for (const page of ['src/pages/index.astro', 'src/pages/games/[slug]/index.astro', 'src/pages/developers/[slug].astro', 'src/pages/rights-holders.astro'])
    assert.match(file(page), /BaseLayout/, page);
});
