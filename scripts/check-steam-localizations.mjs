import {readFile} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import {writeAtomic} from "./archive-steam.mjs";
import {makeSteamRequestUrl, normalizeAppId} from "./steam-cover-lib.mjs";
import {supportedLanguageIds} from "./steam-localizations-core.mjs";

const path = relative => fileURLToPath(new URL(`../${relative}`,import.meta.url));
const snapshotPath = path("data/external/steam-localizations.json");

async function readSnapshot() {
  try { return JSON.parse(await readFile(snapshotPath,"utf8")); }
  catch (error) {
    if (error.code === "ENOENT") return {entries:{}};
    throw error;
  }
}

const games = JSON.parse(await readFile(path("src/data/games.json"),"utf8"));
const appIds = [...new Set(games.map(game => normalizeAppId(game.steam?.appId)).filter(id => id !== null))];
const {entries} = await readSnapshot();
const errors = [];
let successful = 0;

for (let offset = 0; offset < appIds.length; offset += 20) {
  const batch = appIds.slice(offset,offset + 20);
  let stop = false;
  try {
    const response = await fetch(makeSteamRequestUrl(batch,{include_supported_languages:true}),{
      headers:{Accept:"application/json"},signal:AbortSignal.timeout(12000),
    });
    if (!response.ok) {
      stop = response.status === 403 || response.status === 429;
      throw new Error(`HTTP ${response.status}`);
    }
    const result = await response.json();
    if (!Array.isArray(result?.response?.store_items)) throw new Error("Неочікуваний формат StoreBrowse.");
    const byApp = new Map(result.response.store_items.map(item => [normalizeAppId(item?.appid),item]));
    const checkedAt = new Date().toISOString();
    for (const appId of batch) {
      const languageIds = supportedLanguageIds(byApp.get(appId),appId);
      if (!languageIds) {
        errors.push({appId,message:"Steam не повернув придатної таблиці мов."});
        continue;
      }
      entries[appId] = {checkedAt,languageIds};
      successful++;
    }
  } catch (error) {
    errors.push(...batch.map(appId => ({appId,message:error.message})));
    if (stop) break;
  }
}

if (successful) await writeAtomic(snapshotPath,{provider:"steam-storebrowse",entries});
await writeAtomic(path("data/reports/steam-localization-check.json"),{
  checkedAt:new Date().toISOString(),successful,targets:appIds.length,errors,
});
console.log(`Повні таблиці мов Steam · отримано ${successful} із ${appIds.length}.`);
if (errors.length) {
  for (const error of errors.slice(0,5)) console.error(`AppID ${error.appId} · ${error.message}`);
  process.exitCode = 1;
}
