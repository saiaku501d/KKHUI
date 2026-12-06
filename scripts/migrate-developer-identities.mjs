import { readFile, writeFile, copyFile, mkdir, rename, rm } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const file = join(root, "src/data/developers.json");
const raw = await readFile(file, "utf8");
const records = JSON.parse(raw);
if (!Array.isArray(records)) throw new Error("developers.json повинен бути масивом.");
let changed = 0;
const next = records.map((dev) => {
  if (!dev || typeof dev !== "object" || Array.isArray(dev)) throw new Error("Некоректний запис розробника.");
  const needsType = !Object.hasOwn(dev, "type");
  const needsAliases = !Object.hasOwn(dev, "aliases");
  if (needsType || needsAliases) changed++;
  return { ...dev, ...(needsType ? {type: "unknown"} : {}), ...(needsAliases ? {aliases: []} : {}) };
});
console.log(`Записів: ${records.length}; потребують доповнення: ${changed}.`);
if (process.argv[2] !== "--write") {
  console.log("Попередній перегляд. Для внесення змін: node scripts/migrate-developer-identities.mjs --write");
} else if (changed === 0) {
  console.log("Змін немає.");
} else {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const nonce = randomBytes(4).toString("hex");
  const backup = join(root, `data/backups/manual/developers-before-identities-${stamp}-${nonce}.json`);
  await mkdir(dirname(backup), {recursive:true});
  await copyFile(file,backup);
  const temp = `${file}.${process.pid}-${nonce}.tmp`;
  try {
    await writeFile(temp,JSON.stringify(next,null,2)+"\n",{encoding:"utf8",flag:"wx"});
    // This script is for one-time schema upgrade; Zod validation runs after migration.
    if (await readFile(file,"utf8") !== raw) throw new Error("developers.json змінився під час міграції.");
    await rename(temp,file);
  } finally { await rm(temp,{force:true}); }
  console.log(`Міграцію завершено. Резервна копія: ${backup}`);
}
