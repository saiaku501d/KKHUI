// npm run avatars:download: takes the developers' avatars still hosted on i.postimg.cc into public/avatars/ (not in
// git) and points src/data/developers.json at the local files (/avatars/…). The previous developers.json is kept in
// data/backups/manual/. Then npm run covers:upload puts the avatars into the R2 bucket with the covers.
import {copyFile, mkdir, readFile, rename, rm, writeFile} from "node:fs/promises";
import {setTimeout as wait} from "node:timers/promises";
import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {fileURLToPath} from "node:url";
import {downloadAvatars, isRemoteAvatar} from "./avatars-core.mjs";

const at = path => fileURLToPath(new URL(`../${path}`, import.meta.url));
if (process.argv.length > 2) {
  console.error("Команда: npm run avatars:download");
  process.exit(1);
}
const file = at("src/data/developers.json");
const raw = await readFile(file, "utf8");
const developers = JSON.parse(raw);
const remote = developers.filter(developer => isRemoteAvatar(developer.avatar)).length;
if (!remote) {
  console.log("Усі аватари вже локальні (/avatars/…). Далі — npm run covers:upload.");
  process.exit(0);
}
console.log(`Аватарів на i.postimg.cc: ${remote}. Завантажую в public/avatars/…`);
const result = await downloadAvatars({developers, publicDir: at("public"), log: console.log, pause: () => wait(700)});

const changed = result.downloaded.length + result.kept.length;
if (changed) {
  const backup = at(`data/backups/manual/developers-before-avatars-${Date.now()}.json`);
  await mkdir(at("data/backups/manual"), {recursive: true});
  await copyFile(file, backup);
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    await writeFile(tmp, JSON.stringify(result.developers, null, 2) + "\n", {flag: "wx"});
    // The catalog's own check, on the new file before it replaces the old one.
    await promisify(execFile)(process.execPath, [at("scripts/validate-data.mjs"), "--editor-save"], {
      env: {...process.env, DEVELOPERS_JSON_PATH: tmp}, timeout: 60000,
    }).catch(error => { throw new Error(`Перевірка даних не пройдена:\n${String(error.stderr || error.message).trim()}`); });
    await rename(tmp, file);
  } finally { await rm(tmp, {force: true}); }
  console.log(`developers.json оновлено (попередній — ${backup.slice(at("").length)}).`);
}
console.log(`Завантажено: ${result.downloaded.length}, файл уже був: ${result.kept.length}, не вдалося: ${result.failed.length}.`);
for (const item of result.failed) console.error(`  ${item.developer}: ${item.error} (${item.from})`);
if (changed) console.log("Далі: перевір сайт локально, закомить developers.json і виклади файли — npm run covers:upload -- --dry-run, потім npm run covers:upload.");
if (result.failed.length) process.exitCode = 1;
