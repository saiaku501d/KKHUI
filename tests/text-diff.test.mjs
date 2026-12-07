import test from 'node:test';
import assert from 'node:assert/strict';
import { textDiff } from '../scripts/text-diff.mjs';

test('різниця текстів за словами: що прибрано й що додано', () => {
  const parts = textDiff('Raw text with a [broken] line.', 'Raw text with a fixed line.');
  assert.deepEqual(parts.filter(part => part.type !== 'same'), [{type: 'removed', text: '[broken]'}, {type: 'added', text: 'fixed'}]);
  assert.equal(parts.filter(part => part.type !== 'added').map(part => part.text).join(''), 'Raw text with a [broken] line.');
  assert.equal(parts.filter(part => part.type !== 'removed').map(part => part.text).join(''), 'Raw text with a fixed line.');
});

test('довгі тексти порівнюються рядками', () => {
  const before = Array.from({length: 400}, (_, i) => `line ${i} with several words here`).join('\n');
  const after = before.replace('line 200 with', 'line 200 without');
  const parts = textDiff(before, after, 100);
  assert.deepEqual(parts.filter(part => part.type !== 'same').map(part => part.type), ['removed', 'added']);
  assert.match(parts.find(part => part.type === 'added').text, /^line 200 without/);
});
