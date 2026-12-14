// npm run sync:kuli: pages of catalog games in КУЛІ (kuli.com.ua), the catalog of Ukrainian game localizations, read by
// Steam AppId through the API of «Ігровий пристанок» and kept in data/external/kuli.json. The game page links the page
// next to its Ukrainian localization and adds it as a source of the automatic statement about the language.
import {readFile, rename, rm, writeFile} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import {fetchPrystanokGames, kuliDisagreements, kuliSnapshot, kuliSnapshotSchema, kuliSummary, emptyKuliSnapshot} from "./kuli-core.mjs";
import {retrying} from "./steam-curator-core.mjs";

const games = JSON.parse(await readFile(new URL("../src/data/games.json", import.meta.url), "utf8"));
const snapshotPath = fileURLToPath(new URL("../data/external/kuli.json", import.meta.url));
const previous = kuliSnapshotSchema.parse(await readFile(snapshotPath, "utf8").then(JSON.parse, error => {
  if (error.code === "ENOENT") return emptyKuliSnapshot();
  throw error;
}));

const appIds = [...new Set(games.filter(game => game.steam?.appId != null).map(game => String(game.steam.appId)))];
const fetcher = retrying(fetch, {
  onRetry: (url, reason, wait, attempt) => console.log(`«Ігровий пристанок»: ${reason}, повтор ${attempt} за ${wait / 1000} с…`),
});
// A failed request leaves the file as it was.
const answers = await fetchPrystanokGames(appIds, {fetcher});
const snapshot = kuliSnapshot(games, answers, new Date().toISOString());

const tmp = `${snapshotPath}.${process.pid}.tmp`;
try {
  await writeFile(tmp, JSON.stringify(snapshot, null, 2) + "\n", {flag: "wx"});
  await rename(tmp, snapshotPath);
} finally { await rm(tmp, {force: true}); }

const name = id => {
  const game = games.find(item => item.id === id);
  return game?.title || game?.originalTitle || id;
};
const entries = Object.entries(snapshot.entries);
console.log(`Ігор каталогу зі Steam: ${appIds.length}, «Ігровий пристанок» знає ${answers.size}, сторінка в КУЛІ є в ${entries.length}.`);
for (const [id, entry] of entries) {
  const mark = previous.entries[id] ? "" : " (нова)";
  console.log(`  ${name(id)}${mark}: ${kuliSummary(entry)} — ${entry.url}`);
}
for (const id of Object.keys(previous.entries)) if (!snapshot.entries[id]) console.log(`  ${name(id)}: сторінки в КУЛІ більше немає.`);
const disagreements = kuliDisagreements(games, snapshot);
if (disagreements.length) {
  console.log("Перевір у редакторі гри (http://127.0.0.1:4311/game-editor):");
  for (const line of disagreements) console.log(`  ${line}`);
}
