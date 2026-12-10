import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { avatarPath, downloadAvatars, imageTypeOf, isRemoteAvatar } from '../scripts/avatars-core.mjs';
import { localAvatarKeys, uploadCovers } from '../scripts/r2-core.mjs';
import { siteAvatarUrl } from '../src/lib/covers.ts';
import { isAllowedDeveloperAvatar } from '../scripts/avatar-url.mjs';

const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const jpg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70]);
const webp = new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 ');

test('формат зображення — за першими байтами файлу', () => {
  assert.equal(imageTypeOf(png), 'png');
  assert.equal(imageTypeOf(jpg), 'jpg');
  assert.equal(imageTypeOf(webp), 'webp');
  assert.equal(imageTypeOf(new TextEncoder().encode('GIF89a......')), 'gif');
  assert.equal(imageTypeOf(new TextEncoder().encode('<html>not an image</html>')), null);
});

test('адреса локального аватара: slug і відбиток вмісту — новий файл, нова адреса', () => {
  const path = avatarPath('milk-poison', png, 'png');
  assert.match(path, /^\/avatars\/milk-poison-[0-9a-f]{10}\.png$/);
  assert.notEqual(avatarPath('milk-poison', jpg, 'png'), path);
  assert.ok(isAllowedDeveloperAvatar(path), 'перевірка даних приймає такий шлях');
  assert.ok(isRemoteAvatar('https://i.postimg.cc/abcd/x.png') && !isRemoteAvatar(path));
});

test('завантаження: файли в public/avatars, адреси переписано; невдалий аватар лишається як був', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'kkhui-avatars-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const developers = [
    { id: 'a', slug: 'studio-a', name: 'Studio A', avatar: 'https://i.postimg.cc/aaaa/a.png' },
    { id: 'b', slug: 'studio-b', name: 'Studio B', avatar: 'https://i.postimg.cc/bbbb/b.jpg' },
    { id: 'c', slug: 'studio-c', name: 'Studio C', avatar: 'https://i.postimg.cc/cccc/c.png' },
    { id: 'd', slug: 'studio-d', name: 'Studio D' },
  ];
  const answers = { a: () => new Response(png), b: () => new Response('<html>Not found</html>'), c: () => new Response('', { status: 404 }) };
  const fetcher = async url => answers[url.split('/')[3][0]]();
  const result = await downloadAvatars({ developers, publicDir: root, fetcher });
  assert.equal(result.downloaded.length, 1);
  assert.deepEqual(result.failed.map(item => [item.developer, item.error]), [['Studio B', 'це не зображення JPG, PNG, WebP чи GIF'], ['Studio C', 'HTTP 404']]);
  const [a, b, c, d] = result.developers;
  assert.match(a.avatar, /^\/avatars\/studio-a-[0-9a-f]{10}\.png$/);
  assert.deepEqual([b.avatar, c.avatar, d.avatar], [developers[1].avatar, developers[2].avatar, undefined]);
  assert.deepEqual(await readFile(join(root, a.avatar)), Buffer.from(png));
  // A second run writes nothing new: the file is already there.
  const again = await downloadAvatars({ developers: [developers[0]], publicDir: root, fetcher });
  assert.equal(again.kept.length, 1);
  assert.deepEqual(await readdir(join(root, 'avatars')), [a.avatar.split('/').pop()]);
});

test('R2: аватари викладаються разом з обкладинками', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'kkhui-avatars-r2-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const developers = [{ avatar: '/avatars/a-1.png' }, { avatar: '/avatars/a-1.png' }, { avatar: 'https://i.postimg.cc/x/y.png' }, {}];
  assert.deepEqual(localAvatarKeys(developers), ['avatars/a-1.png']);
  const { mkdir, writeFile } = await import('node:fs/promises');
  await mkdir(join(root, 'avatars'), { recursive: true });
  await writeFile(join(root, 'avatars/a-1.png'), png);
  const put = [];
  const client = { etag: async () => null, put: async (key, body, type) => put.push([key, type]) };
  const result = await uploadCovers({ games: [], developers, publicDir: root, client });
  assert.deepEqual(put, [['avatars/a-1.png', 'image/png']]);
  assert.deepEqual(result.uploaded, ['avatars/a-1.png']);
});

test('сайт: локальний аватар — з бакета; без бакета на Cloudflare — літера; при помилці завантаження — теж літера', () => {
  const base = 'https://images.example.com';
  assert.equal(siteAvatarUrl('/avatars/milk poison-1.png', base, true), 'https://images.example.com/avatars/milk%20poison-1.png');
  assert.equal(siteAvatarUrl('/avatars/a.png', '', true), '/avatars/a.png');
  assert.equal(siteAvatarUrl('/avatars/a.png', '', false), null);
  assert.equal(siteAvatarUrl('https://i.postimg.cc/x/y.png', base, false), 'https://i.postimg.cc/x/y.png');
  assert.equal(siteAvatarUrl(null, base, true), null);
  const component = readFileSync(new URL('../src/components/DeveloperAvatar.astro', import.meta.url), 'utf8');
  assert.match(component, /const src = siteAvatarUrl\(developer\.avatar\)/);
  assert.match(component, /onerror=\{fallback\}/);
  assert.match(component, /<span class="fallback" aria-hidden="true" hidden=\{Boolean\(src\)\}>/);
  assert.match(readFileSync(new URL('../.gitignore', import.meta.url), 'utf8'), /^public\/avatars\/$/m);
  assert.match(readFileSync(new URL('../scripts/developer-editor.mjs', import.meta.url), 'utf8'), /id="dev-avatar" name="avatar" type="text"/);
});
