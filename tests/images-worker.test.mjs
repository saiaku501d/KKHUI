import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker, { imageKey } from '../worker/index.js';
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
const site = 'https://khtyva-ihroteka.example.workers.dev';
const get = (path, init) => new Request(site + path, init);

test('Worker: шлях зображення — лише covers/ та avatars/, без обходу шляху', () => {
  assert.equal(imageKey('avatars/milk-poison-1a.png'), 'avatars/milk-poison-1a.png');
  assert.equal(imageKey('covers/Noble%20Seed.png'), 'covers/Noble Seed.png');
  assert.equal(imageKey('covers/steam/a.jpg'), 'covers/steam/a.jpg');
  for (const bad of ['secret.txt', 'avatars', 'avatars/', 'other/a.png', 'avatars/../x', 'avatars/%2e%2e/x', 'avatars/a%2Fb.png', 'avatars/%E0%A4%A.png'])
    assert.equal(imageKey(bad), null, bad);
});

test('Worker: файл з бакета з типом, ETag і кешем; 304, 404, 405; без прив\'язки — 500', async () => {
  const IMAGES = bucket({ 'avatars/a.png': { type: 'image/png', etag: 'abc', body: 'PNG' }, 'covers/Noble Seed.png': { type: 'image/png', etag: 'n', body: 'N' } });
  const env = { IMAGES, ASSETS: { fetch: async () => new Response('page') } };
  const ok = await worker.fetch(get('/images/avatars/a.png'), env);
  assert.deepEqual([ok.status, ok.headers.get('content-type'), ok.headers.get('etag'), ok.headers.get('cache-control')], [200, 'image/png', '"abc"', 'public, max-age=86400']);
  assert.equal(await ok.text(), 'PNG');
  assert.equal((await worker.fetch(get('/images/covers/Noble%20Seed.png'), env)).status, 200);
  assert.equal((await worker.fetch(get('/images/avatars/a.png', { headers: { 'if-none-match': '"abc"' } }), env)).status, 304);
  const head = await worker.fetch(get('/images/avatars/a.png', { method: 'HEAD' }), env);
  assert.equal(head.status, 200);
  assert.equal((await worker.fetch(get('/images/avatars/gone.png'), env)).status, 404);
  assert.equal((await worker.fetch(get('/images/other/a.png'), env)).status, 404);
  assert.equal((await worker.fetch(get('/images/avatars/a.png', { method: 'POST' }), env)).status, 405);
  assert.equal((await worker.fetch(get('/images/avatars/a.png'), { ASSETS: env.ASSETS })).status, 500);
  // Anything else is a page of the site.
  assert.equal(await (await worker.fetch(get('/games/'), env)).text(), 'page');
});

test('wrangler.jsonc: сайт з dist, Worker лише для /images/*, бакет як IMAGES', () => {
  const config = JSON.parse(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, ''));
  assert.equal(config.main, 'worker/index.js');
  assert.equal(config.assets.directory, './dist');
  assert.deepEqual(config.assets.run_worker_first, ['/images/*', '/api/*']);
  assert.equal(config.assets.not_found_handling, '404-page');
  assert.equal(config.r2_buckets[0].binding, 'IMAGES');
});

test('PUBLIC_COVERS_BASE=/images: обкладинки й аватари — за адресою сайту', () => {
  assert.equal(coversBase('/images/'), '/images');
  assert.equal(coverUrl('/covers/Noble Seed.png', '/images'), '/images/covers/Noble%20Seed.png');
  assert.equal(siteAvatarUrl('/avatars/a-1.png', '/images', true), '/images/avatars/a-1.png');
  assert.throws(() => coversBase('/images?x=1'), /шлях сайту/);
  assert.throws(() => coversBase('http://images.example.com'), /https/);
});
