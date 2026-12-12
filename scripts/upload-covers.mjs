// npm run covers:upload [-- --dry-run]: puts the catalog's own images — local covers (public/covers/) and developer
// avatars (public/avatars/), not in git — into the Cloudflare R2 bucket the published site shows them from.
// Unchanged images are skipped. Keys come from .env. What is in R2 afterwards is remembered in data/r2/uploaded.json
// (not in git), so the local panel can say which images still have to be put there.
import {readFile} from "node:fs/promises";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {r2Client, r2Settings, uploadCovers} from "./r2-core.mjs";
import {imageChecksum, rememberUploaded, uploadedManifestPath} from "./image-upload.mjs";

const args = process.argv.slice(2);
if (args.some(arg => arg !== "--dry-run")) {
  console.error("Команда: npm run covers:upload [-- --dry-run]");
  process.exit(1);
}
try { process.loadEnvFile(fileURLToPath(new URL("../.env", import.meta.url))); }
catch (error) { if (error.code !== "ENOENT") throw error; }
const settings = r2Settings();
if (settings.missing.length) {
  console.error(`У .env бракує: ${settings.missing.join(", ")}. Як їх отримати — README, «Локальні обкладинки в Cloudflare R2».`);
  process.exit(1);
}
const games = JSON.parse(await readFile(new URL("../src/data/games.json", import.meta.url), "utf8"));
const developers = JSON.parse(await readFile(new URL("../src/data/developers.json", import.meta.url), "utf8"));
const dryRun = args.includes("--dry-run");
const result = await uploadCovers({
  games, developers, publicDir: fileURLToPath(new URL("../public/", import.meta.url)), client: r2Client(settings), dryRun, log: console.log,
});
// What is in R2 now: the panel tells from this which images still have to be put there.
if (!dryRun) {
  const publicDir = fileURLToPath(new URL("../public/", import.meta.url));
  const entries = {};
  for (const key of [...result.uploaded, ...result.unchanged]) entries[key] = imageChecksum(await readFile(join(publicDir, ...key.split("/"))));
  await rememberUploaded(fileURLToPath(new URL(`../${uploadedManifestPath}`, import.meta.url)), entries);
}
for (const key of result.missing) console.error(`Немає файлу: public/${key}`);
for (const key of result.unsupported) console.error(`Невідомий формат зображення: ${key}`);
console.log(`${dryRun ? "Перевірка без викладання. " : ""}${dryRun ? "Треба викласти" : "Викладено"}: ${result.uploaded.length}, без змін: ${result.unchanged.length}, бракує файлів: ${result.missing.length}.`);
if (result.missing.length || result.unsupported.length) process.exitCode = 1;
