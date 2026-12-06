import test from 'node:test';
import assert from 'node:assert/strict';
import { isAllowedDeveloperAvatar } from '../scripts/avatar-url.mjs';

for (const input of [
  'https://i.postimg.cc/abcd1234/avatar.jpg',
  'https://i.postimg.cc/abcd1234/avatar.JPEG',
  'https://i.postimg.cc/abcde/avatar%20name.webp?t=1750000000',
  'https://i.postimg.cc/abcdef/avatar.gif',
  '/avatars/studio-logo.png',
]) test(`valid: ${input}`, () => assert.equal(isAllowedDeveloperAvatar(input), true));
for (const input of [
  'https://postimg.cc/abcdef',
  'http://i.postimg.cc/abcdef/avatar.png',
  'https://i.postimg.cc.evil.example/abcdef/avatar.png',
  'https://i.postimg.cc/abcdef/avatar.svg',
  'https://i.postimg.cc/abcdef/avatar.png?other=1',
  'https://i.postimg.cc/abcdef/avatar.png#hash',
  'https://i.postimg.cc/abcdef/avatar.png?f=7&t=8',
  'https://i.postimg.cc/abcd/%2Favatar.png',
  'https://i.postimg.cc/abcd/%2E%2E.png',
  'https://i.postimg.cc/abcd/a/b.png',
  'https://user:pass@i.postimg.cc/abcdef/avatar.png',
  'https://localhost/image.jpg',
  '',
  null,
]) test(`invalid: ${input}`, () => assert.equal(isAllowedDeveloperAvatar(input), false));
