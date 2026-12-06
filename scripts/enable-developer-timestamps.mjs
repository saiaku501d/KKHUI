/** Add editorial timestamps to developer records. Dry-run by default, --write to apply. */
import { readFile, writeFile, copyFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
const root = fileURLToPath(new URL('../', import.meta.url));
const editorPath = join(root, 'scripts', 'developer-editor.mjs');
const schemaPath = join(root, 'scripts', 'validate-data.mjs');
const write = process.argv.includes('--write');

function patchEditor(source) {
  const editStart = source.indexOf('export async function saveDeveloperFromForm(form)');
  const createStart = source.indexOf('export async function createDeveloperFromForm(form)');
  if (editStart < 0 || createStart < 0 || createStart <= editStart) {
    throw new Error('Невідома структура developer-editor.mjs — файл не змінено.');
  }
  let edit = source.slice(editStart, createStart);
  let create = source.slice(createStart);
  const editPattern = /const next = \{ \.\.\.original, ([^;\n]+) \};/;
  const createPattern = /const next = \[\.\.\.current\.developers, \{ ([^;\n}]+) \}\];/;
  const edits = edit.match(editPattern);
  const creates = create.match(createPattern);
  if (!edits || !creates) throw new Error('Форма збереження відрізняється від очікуваної; безпечне встановлення неможливе.');
  if (!edits[1].includes('updatedAt:')) {
    edit = edit.replace(editPattern, (_, fields) =>
      `const next = { ...original, ${fields}, updatedAt: new Date().toISOString().slice(0, 10) };`);
  }
  if (!creates[1].includes('updatedAt:')) {
    create = create.replace(createPattern, (_, fields) =>
      `const next = [...current.developers, { ${fields}, createdAt: new Date().toISOString().slice(0, 10), updatedAt: new Date().toISOString().slice(0, 10) }];`);
  }
  return source.slice(0, editStart) + edit + create;
}

function patchSchema(source) {
  const pattern = /const\s+developerSchema\s*=\s*z\.strictObject\(\{/;
  const match = pattern.exec(source);
  if (!match) throw new Error('Не знайдено developerSchema = z.strictObject({ ... }).');
  const end = source.indexOf('\n});', match.index);
  if (end < 0) throw new Error('Не знайдено кінця схеми developerSchema.');
  const block = source.slice(match.index, end + 4);
  if (!block.includes('id: text,')) throw new Error('Відсутнє поле id: text у developerSchema.');
  if (block.includes('createdAt:') && block.includes('updatedAt:')) return source;
  let insert = '';
  if (!block.includes('createdAt:')) insert += '    createdAt: z.iso.date().optional(),\n';
  if (!block.includes('updatedAt:')) insert += '    updatedAt: z.iso.date().optional(),\n';
  const next = block.replace('id: text,', `id: text,\n${insert}`.trimEnd());
  return source.slice(0, match.index) + next + source.slice(end + 4);
}

async function main() {
  const [editor, schema] = await Promise.all([readFile(editorPath, 'utf8'), readFile(schemaPath, 'utf8')]);
  const modified = [[editorPath, editor, patchEditor(editor)], [schemaPath, schema, patchSchema(schema)]];
  const changes = modified.filter(([, before, after]) => before !== after);
  console.log(`Потребують оновлення: ${changes.length} файлів.`);
  for (const [path] of changes) console.log('  ', path);
  if (!write) { console.log('DRY-RUN: нічого не записано. Для застосування: --write'); return; }
  if (changes.length === 0) return;
  const stamp = `${new Date().toISOString().replaceAll(':', '-')}-${randomBytes(3).toString('hex')}`;
  const backups = [];
  const temps = [];
  try {
    for (const [path, before, after] of changes) {
      const backup = `${path}.before-timestamps-${stamp}.bak`;
      await copyFile(path, backup);
      backups.push([path, backup]);
      const temp = `${path}.${stamp}.tmp`;
      await writeFile(temp, after, { encoding: 'utf8', flag: 'wx' });
      temps.push([temp, path]);
    }
    for (const [temp, path] of temps) {
      await rename(temp, path);
      console.log('Оновлено:', path);
    }
  } catch (error) {
    for (const [path, backup] of backups) await copyFile(backup, path);
    throw error;
  } finally {
    for (const [temp] of temps) await rm(temp, { force: true });
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
