import {readFile, writeFile, copyFile} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)),'..');
const target = resolve(root,'src/pages/games/[slug]/index.astro');
let source = await readFile(target,'utf8');
const newImport = "import GameTagChips from '../../../components/GameTagChips.astro';";
const insert = '            <GameTagChips gameId={game.id} genres={game.genres} />';
const block = /[ \t]*\{\(game\.genres\.length > 0 \|\| uniqueTags\.length > 0\) && \([\s\S]*?<div class="tag-row"[\s\S]*?<\/div>\s*\)\}/;
if (source.includes(newImport) && source.includes(insert.trim())) {
  console.log('Теги вже підключені; нічого змінювати не потрібно.');
  process.exit(0);
}
if (!block.test(source)) {
  console.error('Очікуваний блок tag-row не знайдено. Жодних змін. Використай ручну інтеграцію з README.');
  process.exit(1);
}
if (!source.startsWith('---')) {
  console.error('Неочікуваний формат frontmatter Astro. Жодних змін.');
  process.exit(1);
}
source = source.replace(block, '\n'+insert);
if (!source.includes(newImport)) source = source.replace(/^---\s*\n/, `---\n${newImport}\n`);
if (!source.includes(insert) || !source.includes(newImport)) throw new Error('Помилка перевірки змін');
if (!process.argv.includes('--write')) {
  console.log('DRY-RUN: можна підключити GameTagChips. Для застосування додай --write.');
} else {
  await copyFile(target,`${target}.before-tag-chips-${Date.now()}.bak`);
  await writeFile(target,source,'utf8');
  console.log('GameTagChips встановлено; резервну копію сторінки створено.');
}
