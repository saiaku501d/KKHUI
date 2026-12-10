import test from 'node:test';
import assert from 'node:assert/strict';
import { imageKey, onRequestGet, onRequestHead } from '../functions/images/[[path]].js';
import { coverUrl, coversBase, siteAvatarUrl } from '../src/lib/covers.ts';

/** A tiny stand-in for an R2 bucket binding. */
function bucket(objects) {
  const asked = [];
  return {
    asked,
    async get(key, { onlyIf } = {}) {
      asked.push(key);
      const item = objects[key];
      if (!item) return null;
      const meta = { writeHttpMetadata: headers => headers.set('content-type', item.type), httpEtag: `"${item.etag}"` };
      // R2 returns the object without a body when the browser's copy is current.
      if (onlyIf?.get?.('if-none-match') === `"${item.etag}"`) return meta;
      return { ...meta, body: new Blob([item.body]).stream() };
    },
  };
}
const request = (headers = {}) => new Request('https://catalog.pages.dev/images/x', { headers });

test('функція зображень: лише covers/ та avatars/, без обходу шляху', () => {
  assert.equal(imageKey(['avatars', 'milk-poison-1a.png']), 'avatars/milk-poison-1a.png');
  assert.equal(imageKey(['covers', 'Noble Seed.png']), 'covers/Noble Seed.png');
  assert.equal(imageKey(['covers', 'steam', 'a.jpg']), 'covers/steam/a.jpg');
  for (const bad of [['secret.txt'], ['avatars'], ['other', 'a.png'], ['avatars', '..', 'x'], ['avatars', ''], 'avatars']) assert.equal(imageKey(bad), null, String(bad));
});

test('функція зображень: файл з бакета з типом, ETag і кешем; 304, 404, без прив\'язки — 500', async () => {
  const IMAGES = bucket({ 'avatars/a.png': { type: 'image/png', etag: 'abc', body: 'PNG' } });
  const ok = await onRequestGet({ request: request(), params: { path: ['avatars', 'a.png'] }, env: { IMAGES } });
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('content-type'), 'image/png');
  assert.equal(ok.headers.get('etag'), '"abc"');
  assert.equal(ok.headers.get('cache-control'), 'public, max-age=86400');
  assert.equal(await ok.text(), 'PNG');
  const again = await onRequestGet({ request: request({ 'if-none-match': '"abc"' }), params: { path: ['avatars', 'a.png'] }, env: { IMAGES } });
  assert.equal(again.status, 304);
  const head = await onRequestHead({ request: request(), params: { path: ['avatars', 'a.png'] }, env: { IMAGES } });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  assert.equal((await onRequestGet({ request: request(), params: { path: ['avatars', 'gone.png'] }, env: { IMAGES } })).status, 404);
  assert.equal((await onRequestGet({ request: request(), params: { path: ['other', 'a.png'] }, env: { IMAGES } })).status, 404);
  assert.deepEqual(IMAGES.asked, ['avatars/a.png', 'avatars/a.png', 'avatars/a.png', 'avatars/gone.png'], 'чужі шляхи до бакета не доходять');
  assert.equal((await onRequestGet({ request: request(), params: { path: ['avatars', 'a.png'] }, env: {} })).status, 500);
});

test('PUBLIC_COVERS_BASE=/images: обкладинки й аватари — за адресою сайту', () => {
  assert.equal(coversBase('/images/'), '/images');
  assert.equal(coverUrl('/covers/Noble Seed.png', '/images'), '/images/covers/Noble%20Seed.png');
  assert.equal(siteAvatarUrl('/avatars/a-1.png', '/images', true), '/images/avatars/a-1.png');
  assert.throws(() => coversBase('/images?x=1'), /шляхом сайту|як шлях сайту/);
  assert.throws(() => coversBase('http://images.example.com'), /https/);
});
