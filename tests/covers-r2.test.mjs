import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { coverContentType, encodeKey, localCoverKeys, r2Client, r2Settings, signRequest, uploadCovers } from '../scripts/r2-core.mjs';
import { coverUrl, coversBase } from '../src/lib/covers.ts';

const credentials = { accessKeyId: 'AKIDEXAMPLE', secretAccessKey: 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY', date: new Date('2026-12-08T12:34:56Z') };
const sha256 = data => createHash('sha256').update(data).digest('hex');

// Reference signatures were produced by botocore (the AWS SDK for Python) for the same requests.
test('підпис AWS SigV4 збігається з еталонним', () => {
  const vanilla = signRequest({ ...credentials, method: 'GET', url: 'https://example.amazonaws.com/', region: 'us-east-1', service: 'service' });
  assert.equal(vanilla.authorization, 'AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20261208/us-east-1/service/aws4_request, SignedHeaders=host;x-amz-date, Signature=c9170e73683e40dc3720c048ada04093b9832565426b46450a17cdc3832a56cd');
  assert.equal(vanilla['x-amz-date'], '20261208T123456Z');
  assert.equal(vanilla.host, undefined, 'host надсилає сам fetch');

  const hash = sha256('cover-bytes');
  const put = signRequest({
    ...credentials, method: 'PUT', region: 'auto', service: 's3', payloadHash: hash,
    url: `https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com/kkhui-covers/${encodeKey('covers/Noble Seed.png')}`,
    headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=86400', 'x-amz-content-sha256': hash },
  });
  assert.equal(put.authorization, 'AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20261208/auto/s3/aws4_request, SignedHeaders=cache-control;content-type;host;x-amz-content-sha256;x-amz-date, Signature=1ce6a3fe87d2ceb74ca5ac151dd0e581bae493a84795eb207f3ada225afd3d41');
});

test('ключ об’єкта кодується по сегментах, «/» лишається', () => {
  assert.equal(encodeKey('covers/Noble Seed.png'), 'covers/Noble%20Seed.png');
  assert.equal(encodeKey("covers/steam/it's (1)!*.jpg"), 'covers/steam/it%27s%20%281%29%21%2A.jpg');
  assert.equal(encodeKey('covers/Ніч.png'), 'covers/%D0%9D%D1%96%D1%87.png');
});

test('адреса обкладинки: локальна — з бакета, якщо його задано; CDN Steam та itch.io — без змін', () => {
  const base = coversBase(' https://covers.example.com/ ');
  assert.equal(base, 'https://covers.example.com');
  assert.equal(coverUrl('/covers/Noble Seed.png', base), 'https://covers.example.com/covers/Noble%20Seed.png');
  assert.equal(coverUrl('/covers/Noble Seed.png', ''), '/covers/Noble Seed.png');
  const steam = 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1/library_600x900_2x.jpg';
  assert.equal(coverUrl(steam, base), steam);
  assert.equal(coverUrl(null, base), null);
  assert.equal(coversBase(''), '');
  for (const bad of ['http://covers.example.com', 'covers.example.com', 'https://covers.example.com/?a=1', 'https://user:pass@covers.example.com'])
    assert.throws(() => coversBase(bad), /PUBLIC_COVERS_BASE/, bad);
});

test('налаштування R2 з .env: бракує — названо, ідентифікатор акаунта перевіряється', () => {
  assert.deepEqual(r2Settings({ R2_BUCKET: 'covers' }).missing, ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY']);
  assert.deepEqual(r2Settings({ R2_ACCOUNT_ID: 'a', R2_ACCESS_KEY_ID: 'b', R2_SECRET_ACCESS_KEY: 'c', R2_BUCKET: 'd' }).missing, []);
  assert.throws(() => r2Client({ accountId: 'not-an-id', accessKeyId: 'a', secretAccessKey: 'b', bucket: 'c' }), /R2_ACCOUNT_ID/);
  assert.equal(coverContentType('covers/a.JPG'), 'image/jpeg');
  assert.equal(coverContentType('covers/a.bmp'), null);
});

test('викладання: лише локальні обкладинки каталогу, незмінені пропускаються, відсутні файли названо', async t => {
  const root = await mkdtemp(join(tmpdir(), 'covers-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'covers', 'steam'), { recursive: true });
  await writeFile(join(root, 'covers', 'Noble Seed.png'), 'new');
  await writeFile(join(root, 'covers', 'steam', 'same.jpg'), 'same');
  const games = [
    { covers: { local: '/covers/Noble Seed.png' } }, { covers: { local: '/covers/Noble Seed.png', steam: 'https://shared.akamai.steamstatic.com/x.jpg' } },
    { covers: { local: '/covers/steam/same.jpg' } }, { covers: { local: '/covers/gone.png' } }, { covers: { itch: 'https://img.itch.zone/a.png' } }, {},
  ];
  assert.deepEqual(localCoverKeys(games), ['covers/Noble Seed.png', 'covers/gone.png', 'covers/steam/same.jpg']);

  const requests = [];
  const md5 = data => createHash('md5').update(data).digest('hex');
  const fetcher = async (url, init) => {
    requests.push([init.method, new URL(url).pathname]);
    assert.match(init.headers.authorization, /^AWS4-HMAC-SHA256 Credential=key\/\d{8}\/auto\/s3\/aws4_request/);
    if (init.method === 'HEAD') return url.endsWith('same.jpg') ? new Response(null, { headers: { etag: `"${md5('same')}"` } }) : new Response(null, { status: 404 });
    assert.equal(init.headers['content-type'], 'image/png');
    assert.equal(init.headers['x-amz-content-sha256'], sha256('new'));
    return new Response(null, { status: 200 });
  };
  const client = r2Client({ accountId: '0123456789abcdef0123456789abcdef', accessKeyId: 'key', secretAccessKey: 'secret', bucket: 'kkhui-covers' }, { fetcher });

  const dry = await uploadCovers({ games, publicDir: root, client, dryRun: true });
  assert.deepEqual(dry, { uploaded: ['covers/Noble Seed.png'], unchanged: ['covers/steam/same.jpg'], missing: ['covers/gone.png'], unsupported: [] });
  assert.ok(requests.every(([method]) => method === 'HEAD'), 'перевірка нічого не викладає');

  requests.length = 0;
  await uploadCovers({ games, publicDir: root, client });
  assert.deepEqual(requests, [
    ['HEAD', '/kkhui-covers/covers/Noble%20Seed.png'], ['PUT', '/kkhui-covers/covers/Noble%20Seed.png'],
    ['HEAD', '/kkhui-covers/covers/steam/same.jpg'],
  ]);

  const denied = r2Client({ accountId: '0123456789abcdef0123456789abcdef', accessKeyId: 'key', secretAccessKey: 'secret', bucket: 'b' },
    { fetcher: async () => new Response('AccessDenied', { status: 403 }) });
  await assert.rejects(denied.etag('covers/a.png'), /HTTP 403: перевір ключі R2/);
});

test('без R2 (COVERS_WITHOUT_R2=1): локальна обкладинка не показується, гра бере інше джерело або заглушку', async () => {
  const { siteCoverCandidates } = await import('../src/lib/covers.ts');
  const steam = 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1/library_600x900_2x.jpg';
  assert.deepEqual(siteCoverCandidates({ local: '/covers/a.png', steam, use: 'local' }, '', false).map(item => item.source), ['steam']);
  assert.deepEqual(siteCoverCandidates({ local: '/covers/a.png' }, '', false), []);
  assert.deepEqual(siteCoverCandidates({ local: '/covers/a.png' }, '', true).map(item => item.url), ['/covers/a.png']);
});

test('збірка на Cloudflare без PUBLIC_COVERS_BASE бере /images (бакет через Worker, і в гілках); COVERS_WITHOUT_R2=1 — без локальних; Node — з .node-version', async () => {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(new URL('../src/lib/covers.ts', import.meta.url), 'utf8');
  assert.match(source, /import\.meta\.env\?\.PUBLIC_COVERS_BASE\s*\|\| \(onCloudflare && buildEnv\.COVERS_WITHOUT_R2 !== '1' \? defaultCloudflareBase : ''\)/);
  assert.doesNotMatch(source, /throw new Error\('Збірка на Cloudflare/);
  // The bucket is bound for branch builds too, so /images works there.
  assert.match(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8'), /"previews": \{\s*"r2_buckets": \[\{ "binding": "IMAGES"/);
  const pinned = readFileSync(new URL('../.node-version', import.meta.url), 'utf8').trim();
  const engines = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).engines.node.replace('>=', '');
  const value = version => version.split('.').map(Number).reduce((sum, part) => sum * 1000 + part, 0);
  assert.ok(value(pinned) >= value(engines), `${pinned} >= ${engines}`);
});
