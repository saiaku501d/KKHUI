import { withCoverSource } from './covers-core.mjs';
import { readFile, stat, mkdir, writeFile, copyFile, rename, rm } from 'node:fs/promises';
import { join, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes, createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';

const root = fileURLToPath(new URL('../', import.meta.url));
const gamesPath = join(root, 'src', 'data', 'games.json');
const validatorPath = join(root, 'scripts', 'validate-data.mjs');
const backupsDir = join(root, 'data', 'backups', 'manual');
const isWrite = process.argv.slice(2).includes('--write');
if (process.argv.slice(2).some(arg => arg !== '--write')) {
  console.error('Використання: node scripts/repair-missing-steam-covers.mjs [--write]');
  process.exit(2);
}

const sha = text => createHash('sha256').update(text).digest('hex');
const validAppId = value => /^[1-9]\d{0,11}$/.test(String(value ?? '').trim());
const validLocalCover = /^\/covers\/([\w-]+\/)*[\w.-]+\.(jpe?g|png|webp|gif)$/i;
const validSteamCover = /^\/covers\/steam\/(?:[\w-]+\/)*[\w.-]+\.(jpe?g|png|webp|gif)$/i;
const existsFile = async path => {
  try { return (await stat(path)).isFile(); }
  catch (error) { if (error.code === 'ENOENT') return false; throw error; }
};

async function main() {
  const initialRaw = await readFile(gamesPath, 'utf8');
  const games = JSON.parse(initialRaw);
  if (!Array.isArray(games)) throw new Error('games.json повинен містити масив.');

  const repaired = [];
  const skipped = [];
  for (const game of games) {
    const cover = game?.covers?.local;
    if (typeof cover !== 'string' || !cover.startsWith('/covers/')) continue;
    if (!validLocalCover.test(cover)) {
      skipped.push({ id: game.id, reason: 'Незвичний формат локального шляху', cover });
      continue;
    }
    const filePath = join(root, 'public', ...cover.slice(1).split('/'));
    if (await existsFile(filePath)) continue;
    if (!validSteamCover.test(cover)) {
      skipped.push({ id: game.id, reason: 'Відсутня локальна обкладинка поза папкою steam', cover });
      continue;
    }
    if (!validAppId(game.steam?.appId)) {
      skipped.push({ id: game.id, reason: 'Немає коректного Steam AppID', cover });
      continue;
    }
    repaired.push({ id: game.id, title: game.title || game.originalTitle || '', appId: game.steam.appId, cover });
    game.covers = withCoverSource(game.covers, 'local', null);
    if (!game.covers) delete game.covers;
  }

  console.log(`У каталозі ${games.length} ігор. Зламаних Steam-обкладинок для ремонту: ${repaired.length}.`);
  if (repaired.length) console.table(repaired.map(x => ({ gameId: x.id, appId: x.appId, title: x.title.slice(0, 42) })));
  if (skipped.length) {
    console.log(`Інші проблемні локальні обкладинки, які НЕ змінюємо: ${skipped.length}.`);
    console.table(skipped.map(x => ({ gameId: x.id, reason: x.reason, cover: x.cover })));
  }
  if (!isWrite) {
    console.log('DRY-RUN: нічого не змінено. Для застосування додай --write.');
    return;
  }
  if (!repaired.length) {
    console.log('Змін не потрібно.');
    return;
  }

  const nonce = randomBytes(5).toString('hex');
  const temp = join(dirname(gamesPath), `${basename(gamesPath)}.${process.pid}-${nonce}.tmp`);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backup = join(backupsDir, `games-before-cover-repair-${stamp}-${nonce}.json`);
  try {
    await writeFile(temp, JSON.stringify(games, null, 2) + '\n', { encoding: 'utf8', flag: 'wx' });
    // Використовуємо вже наявну Zod-перевірку каталогу перед фізичним записом.
    const validation = spawnSync(process.execPath, [validatorPath], {
      cwd: root,
      env: { ...process.env, GAMES_JSON_PATH: temp },
      encoding: 'utf8',
      timeout: 60000,
    });
    if (validation.error || validation.status !== 0) {
      console.error(validation.stdout || '');
      console.error(validation.stderr || '');
      throw new Error('Перевірка даних не пройшла. games.json не змінено.');
    }
    if (sha(await readFile(gamesPath, 'utf8')) !== sha(initialRaw)) {
      throw new Error('games.json змінився під час перевірки. Зупини редактор і повтори.');
    }
    await mkdir(backupsDir, { recursive: true });
    await copyFile(gamesPath, backup);
    if (sha(await readFile(gamesPath, 'utf8')) !== sha(initialRaw)) {
      throw new Error('games.json змінився під час створення копії. Зупини редактор і повтори.');
    }
    await rename(temp, gamesPath);
    console.log(`Виправлено ${repaired.length} записів. Резервна копія: ${backup}`);
    console.log('Далі: node scripts\\steam-cover-pipeline.mjs scan');
  } finally {
    await rm(temp, { force: true });
  }
}

main().catch(error => { console.error(`ПОМИЛКА: ${error.message}`); process.exitCode = 1; });
