import { readFile } from "node:fs/promises";
import { generateIdentifiers } from "./id-utils.mjs";
export { slugify, generateIdentifiers } from "./id-utils.mjs";

const root = new URL("../", import.meta.url);
const files = {
  game: new URL("src/data/games.json", root),
  developer: new URL("src/data/developers.json", root),
};

const kind = process.argv[2];
const name = process.argv.slice(3).join(" ").trim();

if (!Object.hasOwn(files, kind) || !name) {
  console.error('Використання: npm run ids:new -- game "Original title"');
  console.error('           npm run ids:new -- developer "Studio name"');
  process.exitCode = 1;
} else {
  const records = JSON.parse(await readFile(files[kind], "utf8"));
  console.log(JSON.stringify(generateIdentifiers(kind, name, records), null, 2));
  console.log("Це лише пропозиція: файли JSON не змінено.");
}
