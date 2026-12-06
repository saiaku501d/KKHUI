import {readFile} from 'node:fs/promises';
import {setTimeout as pause} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {fetchSteamDescription} from './steam-descriptions-core.mjs';
import {readGameAppId} from './steam-tags-core.mjs';
import {makeCatalogEdit, queueSteamDescriptions} from './catalog-edits.mjs';

const gamesPath = new URL('../src/data/games.json', import.meta.url);
const snapshotPath = fileURLToPath(new URL('../data/external/steam-descriptions.json', import.meta.url));
const args = process.argv.slice(2);
if (args.length && (args.length !== 2 || args[0] !== '--limit' || !/^[1-9]\d*$/.test(args[1]))) {
  console.error('Команда: npm run sync:steam-descriptions [-- --limit 5]');
  process.exit(1);
}
const limit = args.length ? Number(args[1]) : Infinity;
const [gamesText,snapshotText] = await Promise.all([readFile(gamesPath,'utf8'),readFile(snapshotPath,'utf8')]);
const games = JSON.parse(gamesText);
const snapshot = JSON.parse(snapshotText);
if (snapshot.schemaVersion !== 1 || !snapshot.entries || Array.isArray(snapshot.entries) || typeof snapshot.entries !== 'object')
  throw Error('Невідома схема steam-descriptions.json');

const observations = new Map();
const targets = games.filter(game => readGameAppId(game) !== null).slice(0,limit);
let requests = 0;
let checks = 0;
let failed = 0;
const fetchThrottled = async (url, options) => {
  if (requests++) await pause(1200, undefined, {signal: options.signal});
  return fetch(url,options);
};

for (const game of targets) {
  const appId = readGameAppId(game);
  try {
    const description = await fetchSteamDescription(appId,fetchThrottled);
    const entry = description ? {appId,language:description.language,shortDescription:description.text} : undefined;
    const id = `steam-description:${game.id}`;
    observations.set(id,makeCatalogEdit({
      id,origin:'steam',kind:'steamDescription',recordId:game.id,
      before:{entry:snapshot.entries[game.id]},after:{entry},
      title:game.title || game.originalTitle || game.id,appId,
      sourceUrl:`https://store.steampowered.com/app/${appId}/`,observedAt:new Date().toISOString(),
    }));
    checks++;
    console.log(`${appId}: ${description?.language ?? 'опис відсутній'}`);
  } catch (error) {
    failed++;
    console.error(`${appId}: ${error.message}`);
    if ([403,429].includes(error.status) || (checks === 0 && error instanceof TypeError)) break;
  }
}
if (observations.size && await readFile(snapshotPath,'utf8') !== snapshotText)
  throw Error('Знімок описів змінився під час імпорту. Запусти оновлення повторно.');
const queued = await queueSteamDescriptions(observations);
console.log(`Перевірено ігор: ${checks}. Нових правок: ${queued}. Невдалі запити: ${failed}.`);
if (failed) process.exitCode = 1;
