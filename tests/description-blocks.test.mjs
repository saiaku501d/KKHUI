import test from 'node:test';
import assert from 'node:assert/strict';
import { descriptionBlocks } from '../src/lib/description-blocks.ts';

test('різні маркери стають одним списком; абзаци лишаються абзацами', () => {
  assert.deepEqual(descriptionBlocks('Intro line.\n\nFeatures:\n- One\n* Two\n• Three\n\nOutro.'), [
    {type: 'p', text: 'Intro line.'}, {type: 'p', text: 'Features:'},
    {type: 'ul', items: ['One', 'Two', 'Three']}, {type: 'p', text: 'Outro.'},
  ]);
  // Items separated by blank lines and markers without a space are one list too.
  assert.deepEqual(descriptionBlocks('-Expansive ecosystem\n\n-Explore at day\n\n-Hide at night'),
    [{type: 'ul', items: ['Expansive ecosystem', 'Explore at day', 'Hide at night']}]);
  assert.deepEqual(descriptionBlocks('1. First\n2) Second'), [{type: 'ol', items: ['First', 'Second']}]);
});

test('пряма мова, поодинокий маркер і від\'ємні числа не стають списком', () => {
  assert.deepEqual(descriptionBlocks('— Привіт, — сказала вона.\n— Привіт.'), [{type: 'p', text: '— Привіт, — сказала вона.\n— Привіт.'}]);
  assert.deepEqual(descriptionBlocks('- only one item\nand text'), [{type: 'p', text: '- only one item\nand text'}]);
  assert.deepEqual(descriptionBlocks('-5 degrees\n-10 degrees'), [{type: 'p', text: '-5 degrees\n-10 degrees'}]);
});
