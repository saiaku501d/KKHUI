import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { icons, iconSvg } from '../src/lib/icons.ts';

const root = new URL('../', import.meta.url).pathname;
const file = path => readFileSync(join(root, path), 'utf8');
const sources = dir => readdirSync(join(root, dir)).flatMap(name => {
  const path = join(dir, name);
  return statSync(join(root, path)).isDirectory() ? sources(path) : /\.(astro|ts)$/.test(name) ? [path] : [];
});

test('іконки — один список: кожна з контурів на сітці 24×24; розмітка та сама для сторінок і скриптів', () => {
  for (const [name, icon] of Object.entries(icons)) assert.ok(icon.paths.length && icon.paths.every(d => /^M/.test(d)), name);
  const svg = iconSvg('pencil', { size: 16, className: 'marker' });
  assert.match(svg, /^<svg class="ui-icon marker" data-icon="pencil" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false" fill="none" stroke="currentColor"/);
  assert.equal((svg.match(/<path /g) ?? []).length, icons.pencil.paths.length);
  assert.match(iconSvg('star'), /fill="currentColor" stroke="none"/, 'зірка — залита');
  // Icon.astro draws the same markup; the logos of Telegram and GitHub are their own files.
  const component = file('src/components/Icon.astro');
  assert.match(component, /: iconSvg\(name as IconName, \{ size, className \}\);/);
  assert.match(component, /import githubSvg from '\.\.\/\.\.\/public\/platform-icons\/github\.svg\?raw';/);
  assert.ok(!existsSync(join(root, 'src/components/ActionIcon.astro')), 'окремого набору для «Долучитися» немає');
});

test('сайт: кожна іконка — з цього списку; символів замість іконок у кнопках і посиланнях більше немає', () => {
  const brands = ['telegram', 'github'];
  for (const path of sources('src')) {
    const text = file(path);
    for (const [, name] of text.matchAll(/<Icon name="([a-z-]+)"/g)) assert.ok(name in icons || brands.includes(name), `${path}: ${name}`);
  }
  // Where a symbol stood for an icon: the toolbar and the side panel, back links, «Усі …», the date of a record, the
  // folds, the milestone's star.
  const replaced = {
    'src/components/PageToolbar.astro': /✎/, 'src/components/EditHistory.astro': /[✎★]|>×</, 'src/components/MilestoneBadge.astro': /★/,
    'src/components/CatalogUpdated.astro': /↻/, 'src/components/GameMaterials.astro': /[↓↑]/, 'src/components/WarningStatements.astro': /[↓▸▾]/,
    'src/components/SuggestForm.astro': /← |content:'▸'/, 'src/components/ShortSuggestForm.astro': /← /, 'src/pages/index.astro': / →/,
    'src/pages/news/[slug].astro': /← /, 'src/pages/suggest-game.astro': /← /, 'src/pages/games/[slug]/suggest-news.astro': /← /,
    'src/pages/edits/[id].astro': /← /, 'src/pages/about.astro': /<span aria-hidden="true">[✓✕]<\/span>/,
    'src/pages/games/[slug]/index.astro': /label: '[✎+] /, 'src/pages/developers/[slug].astro': /label: '[✎+] /,
  };
  for (const [path, symbol] of Object.entries(replaced)) assert.doesNotMatch(file(path), symbol, path);
  // The side panel's actions carry an icon each.
  assert.match(file('src/components/EditHistory.astro'), /\{action\.icon && <Icon name=\{action\.icon\} size=\{16\} \/>\}\{action\.label\}/);
  // On «Долучитися» the browser draws its rows' signs, stars and arrows from the same list.
  const edits = file('src/pages/edits/index.astro');
  assert.match(edits, /icon\.innerHTML = iconSvg\(editKinds\[kind\]\.icon, \{ size: 16 \}\);/);
  assert.match(edits, /badge\.insertAdjacentHTML\('beforeend', iconSvg\('star', \{ size: 12 \}\)\);/);
  assert.match(edits, /element\.innerHTML = iconSvg\(text === '←' \? 'arrow-left' : 'arrow-right', \{ size: 16 \}\);/);
});
