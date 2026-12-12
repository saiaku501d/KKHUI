import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileStem, imageChecksum, pendingUploads, readUploadedManifest, rememberUploaded, saveUploadedImage, uploadedImagePath } from '../scripts/image-upload.mjs';
import { imageUploadField } from '../scripts/image-upload-field.mjs';
import { coverEditorFields } from '../scripts/cover-editor.mjs';
import { isAllowedDeveloperAvatar } from '../scripts/avatar-url.mjs';
import { validLocalCover } from '../scripts/covers-core.mjs';

const file = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 1, 2, 3]);
const webp = Buffer.from('RIFF\0\0\0\0WEBPVP8 ', 'latin1');

test('файл зображення: перевірка за вмістом, назва за записом і відбитком, записується раз', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'kkhui-upload-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  assert.equal(fileStem('Хтива Студія'), 'khtyva-studiya');
  assert.equal(fileStem('ZeGamez!'), 'zegamez');
  assert.equal(fileStem(''), 'image');
  const first = await saveUploadedImage({ kind: 'avatar', name: 'zegamez', bytes: png, publicDir: dir });
  assert.match(first.path, /^\/avatars\/zegamez-[0-9a-f]{10}\.png$/);
  assert.equal(first.existed, false);
  assert.ok(isAllowedDeveloperAvatar(first.path), 'шлях проходить перевірку аватара');
  assert.deepEqual(await readFile(join(dir, ...first.path.slice(1).split('/'))), png);
  assert.equal((await saveUploadedImage({ kind: 'avatar', name: 'zegamez', bytes: png, publicDir: dir })).existed, true, 'той самий вміст — той самий файл');
  const cover = await saveUploadedImage({ kind: 'cover', name: 'Noble Seed', bytes: webp, publicDir: dir });
  assert.match(cover.path, /^\/covers\/noble-seed-[0-9a-f]{10}\.webp$/);
  assert.ok(validLocalCover(cover.path), 'шлях проходить перевірку обкладинки');
  assert.notEqual(uploadedImagePath('avatar', 'zegamez', webp, 'webp'), uploadedImagePath('avatar', 'zegamez', png, 'webp'), 'інший вміст — інша адреса');
  await assert.rejects(saveUploadedImage({ kind: 'avatar', name: 'x', bytes: Buffer.from('<svg/>'), publicDir: dir }), /не зображення/);
  await assert.rejects(saveUploadedImage({ kind: 'avatar', name: 'x', bytes: Buffer.alloc(0), publicDir: dir }), /Порожній/);
  await assert.rejects(saveUploadedImage({ kind: 'avatar', name: 'x', bytes: Buffer.concat([png, Buffer.alloc(5 * 1024 * 1024)]), publicDir: dir }), /понад 5 МБ/);
  await assert.rejects(saveUploadedImage({ kind: 'script', name: 'x', bytes: png, publicDir: dir }), /Невідомий вид/);
});

test('що ще не викладено в R2: файли, на які вказують дані, з іншим вмістом, ніж запам\'ятала команда', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'kkhui-r2-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await mkdir(join(dir, 'avatars'), { recursive: true });
  await mkdir(join(dir, 'covers'), { recursive: true });
  await writeFile(join(dir, 'avatars', 'a.png'), png);
  await writeFile(join(dir, 'covers', 'c.webp'), webp);
  const games = [{ covers: { local: '/covers/c.webp' } }, { covers: { local: '/covers/missing.webp' } }];
  const developers = [{ avatar: '/avatars/a.png' }, { avatar: 'https://i.postimg.cc/x/y.png' }];
  const manifestFile = join(dir, 'r2', 'uploaded.json');
  assert.deepEqual(await readUploadedManifest(manifestFile), {});
  assert.deepEqual(await pendingUploads({ games, developers, publicDir: dir, manifest: {} }), ['covers/c.webp', 'avatars/a.png'], 'файлу немає — нема чого викладати');
  await rememberUploaded(manifestFile, { 'covers/c.webp': imageChecksum(webp) });
  assert.deepEqual(await pendingUploads({ games, developers, publicDir: dir, manifest: await readUploadedManifest(manifestFile) }), ['avatars/a.png']);
  await writeFile(join(dir, 'covers', 'c.webp'), png);
  assert.deepEqual(await pendingUploads({ games, developers, publicDir: dir, manifest: await readUploadedManifest(manifestFile) }), ['covers/c.webp', 'avatars/a.png'], 'змінений файл — знову викласти');
});

test('кнопка в редакторах і захист маршруту панелі', () => {
  assert.match(imageUploadField({ kind: 'avatar', target: 'dev-avatar', name: 'zegamez' }), /data-image-upload="avatar" data-upload-target="dev-avatar" data-upload-name="zegamez"/);
  assert.match(coverEditorFields(undefined, { slug: 'noble-seed' }), /data-image-upload="cover" data-upload-target="cover-local" data-upload-name="noble-seed"/);
  assert.doesNotMatch(coverEditorFields(undefined).split('data-cover-source="steam"')[1], /data-image-upload/, 'лише для локальної обкладинки');
  assert.match(file('scripts/developer-editor.mjs'), /\$\{avatarField\(dev\.avatar \?\? null, dev\.slug\)\}/);
  const panel = file('scripts/editor-panel.mjs');
  assert.match(panel, /req\.headers\["x-panel-token"\] !== csrfToken/, 'завантажує лише скрипт самої панелі з її токеном');
  assert.match(panel, /req\.headers\.origin && req\.headers\.origin !== BASE/);
  assert.match(panel, /connect-src 'self'/);
  assert.match(panel, /await checkImageUploads\(\);/);
  assert.match(file('scripts/upload-covers.mjs'), /await rememberUploaded\(/);
  assert.match(file('.gitignore'), /^data\/r2\/$/m, 'запис про R2 — лише цього комп\'ютера');
});
