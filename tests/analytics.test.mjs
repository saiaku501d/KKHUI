import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { analyticsToken, isProductionBuild, siteVerification } from '../src/lib/analytics.ts';

const file = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('аналітика: токен Cloudflare Web Analytics і код Search Console перевіряються, порожні — вимкнено', () => {
  assert.equal(analyticsToken(''), '');
  assert.equal(analyticsToken(' 0123456789abcdef0123456789ABCDEF '), '0123456789abcdef0123456789ABCDEF');
  assert.throws(() => analyticsToken('{"token": "abc"}'), /32 шістнадцяткові/);
  assert.equal(siteVerification(undefined), '');
  assert.equal(siteVerification('aBcD_efGh-1234567890xyz'), 'aBcD_efGh-1234567890xyz');
  assert.throws(() => siteVerification('<meta name="google-site-verification" content="x">'), /лише значення content/);
});

test('аналітика лише на опублікованому сайті: тестові версії гілок не рахуються', () => {
  assert.equal(isProductionBuild({}), true);
  assert.equal(isProductionBuild({ WORKERS_CI_BRANCH: 'main' }), true);
  assert.equal(isProductionBuild({ WORKERS_CI_BRANCH: 'claude/nice-hawking-27ilpz' }), false);
});

test('макет: скрипт Web Analytics і метатег Search Console — лише коли задані; примітка на «Про каталог»', () => {
  const layout = file('src/layouts/BaseLayout.astro');
  assert.match(layout, /\{cloudflareAnalyticsToken && \(\s*<script is:inline defer src="https:\/\/static\.cloudflareinsights\.com\/beacon\.min\.js"/);
  assert.match(layout, /data-cf-beacon=\{JSON\.stringify\(\{ token: cloudflareAnalyticsToken \}\)\}/);
  assert.match(layout, /\{googleSiteVerification && <meta name="google-site-verification" content=\{googleSiteVerification\} \/>\}/);
  const about = file('src/pages/about.astro');
  assert.match(about, /<h2>Статистика відвідувань<\/h2>/);
  assert.match(about, /Без cookies/);
});
