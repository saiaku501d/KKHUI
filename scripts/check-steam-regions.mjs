// Steam availability in the Russian region for every game with an AppID.
import {readFile} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import {writeAtomic} from "./archive-steam.mjs";
import {makeSteamRequestUrl, normalizeAppId} from "./steam-cover-lib.mjs";
import {regionDataRequest, russianRegionObservation} from "./steam-regions-core.mjs";

const path = relative => fileURLToPath(new URL(`../${relative}`, import.meta.url));
const snapshotPath = path("data/external/steam-regions.json");

async function readSnapshot() {
  try { return JSON.parse(await readFile(snapshotPath, "utf8")); }
  catch (error) {
    if (error.code === "ENOENT") return {entries: {}};
    throw error;
  }
}

async function storeItems(batch, country) {
  const response = await fetch(makeSteamRequestUrl(batch, regionDataRequest, {country}), {
    headers: {Accept: "application/json"}, signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw Object.assign(new Error(`HTTP ${response.status}`), {stop: [403, 429].includes(response.status)});
  const result = await response.json();
  if (!Array.isArray(result?.response?.store_items)) throw new Error("Неочікуваний формат StoreBrowse.");
  return new Map(result.response.store_items.map(item => [normalizeAppId(item?.appid), item]));
}

const games = JSON.parse(await readFile(path("src/data/games.json"), "utf8"));
const appIds = [...new Set(games.map(game => normalizeAppId(game.steam?.appId)).filter(id => id !== null))];
const {entries} = await readSnapshot();
const errors = [];
let successful = 0;

for (let offset = 0; offset < appIds.length; offset += 20) {
  const batch = appIds.slice(offset, offset + 20);
  try {
    const [russia, usa] = [await storeItems(batch, "RU"), await storeItems(batch, "US")];
    const checkedAt = new Date().toISOString();
    for (const appId of batch) {
      const observation = russianRegionObservation(russia.get(appId), usa.get(appId), appId);
      if (!observation) {
        errors.push({appId, message: "Steam не повернув придатних даних для російського регіону."});
        continue;
      }
      entries[appId] = {checkedAt, ru: observation};
      successful++;
    }
  } catch (error) {
    errors.push(...batch.map(appId => ({appId, message: error.message})));
    if (error.stop) break;
  }
}

if (successful) await writeAtomic(snapshotPath, {provider: "steam-storebrowse", country: "RU", entries});
await writeAtomic(path("data/reports/steam-region-check.json"), {
  checkedAt: new Date().toISOString(), successful, targets: appIds.length, errors,
});
console.log(`Регіональна доступність Steam · отримано ${successful} із ${appIds.length}.`);
if (errors.length) {
  for (const error of errors.slice(0, 5)) console.error(`AppID ${error.appId} · ${error.message}`);
  process.exitCode = 1;
}
