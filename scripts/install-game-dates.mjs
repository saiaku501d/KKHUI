/** Cautious, idempotent patcher for the catalog's current editor and Zod validator. */
import { readFile, writeFile, copyFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";

const root = fileURLToPath(new URL("../", import.meta.url));
const gameEditorPath = join(root, "scripts", "game-editor.mjs");
const validatorPath = join(root, "scripts", "validate-data.mjs");
const write = process.argv.includes("--write");
const dateModulePath = join(root, "scripts", "game-dates.mjs");

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function patchEditor(src) {
  assert(!src.includes('from "./game-dates.mjs"'), "Редактор уже містить інтеграцію дат. Повторне встановлення не потрібне.");
  assert(src.includes('export async function renderGameEditor(') && src.includes('export async function renderNewGame('),
    "Невідома версія редактора. Зміни не застосовано.");
  let next = 'import { renderGameDateFields, readGameDatesFromForm, resolveReleaseYear } from "./game-dates.mjs";\n' + src;
  const editAnchor = '    <section class="card"><h3>Основні розробники гри</h3>';
  const createAnchor = '    <section class="card"><h3>Розробники</h3>';
  assert(next.includes(editAnchor) && next.includes(createAnchor), "Не знайдено точки вставлення окремого розділу дат.");
  next = next.replace(editAnchor, '    ${renderGameDateFields(game.dates)}\n' + editAnchor);
  next = next.replace(createAnchor, '    ${renderGameDateFields()}\n' + createAnchor);

  const yearRead = 'const yearRaw = exactlyOne(form, "year").trim();';
  assert(next.split(yearRead).length === 3, "Очікував два обробники року в редакторі.");
  next = next.replaceAll(yearRead, `${yearRead}\n  const dates = readGameDatesFromForm(form);`);

  let objectCount = 0;
  next = next.replace(/    year,\n    genres,/g, () => {
    objectCount++;
    return '    year: resolveReleaseYear(year, dates),\n    dates,\n    genres,';
  });
  assert(objectCount === 2, `Очікував два об'єкти гри (знайдено ${objectCount}).`);

  const fieldsPattern = /const fields = \[([^\]]+)\];/;
  const fieldsMatch = next.match(fieldsPattern);
  assert(Boolean(fieldsMatch) && fieldsMatch[1].includes('"year"'), "Не знайшов список змінених полів.");
  next = next.replace(fieldsPattern, (_m, inside) => `const fields = [${inside.replace('"year",', '"year", "dates",')}];`);
  return next;
}

function patchValidator(src) {
  assert(!src.includes('gameDatesSchema.optional()'), "Валідатор уже містить схему дат.");
  const marker = /const gameSchema = z\.(?:strictObject|object)\(\{/;
  assert(marker.test(src), "Не знайшов оголошення gameSchema у validate-data.mjs.");
  const newDefinitions = `
const gameDateUrlSchema = z.httpUrl().refine(
  (value) => value.startsWith("https://"),
  { message: "Джерело дати повинне використовувати HTTPS" }
);
const gameDateSlotSchema = (types) => z.strictObject({
  date: z.string().refine(isValidPartialDate, "Некоректна дата (YYYY, YYYY-MM або YYYY-MM-DD)"),
  kind: z.enum(types),
  sourceUrl: gameDateUrlSchema.optional(),
});
const gameDatesSchema = z.strictObject({
  firstKnown: gameDateSlotSchema(["first_public_mention", "announcement", "development_started", "first_playable"]).optional(),
  lastActivity: gameDateSlotSchema(["game_update", "devlog", "developer_statement"]).optional(),
  releaseMilestone: gameDateSlotSchema(["full_release", "version_1_0"]).optional(),
});

`;
  let next = 'import { isValidPartialDate } from "./game-dates.mjs";\n' + src;
  next = next.replace(marker, (m) => `${newDefinitions}${m}\n  dates: gameDatesSchema.optional(),`);
  return next;
}

const originalEditor = await readFile(gameEditorPath, "utf8");
const originalValidator = await readFile(validatorPath, "utf8");
await readFile(dateModulePath, "utf8"); // Fail fast if the shared module was not installed.
const editor = patchEditor(originalEditor);
const validator = patchValidator(originalValidator);
console.log("Підготовлено зміни:");
console.log("- scripts/game-editor.mjs: три дати у формах створення та редагування;");
console.log("- scripts/validate-data.mjs: необов'язкова схема dates.");
if (!write) {
  console.log("DRY-RUN: файли не змінено. Для встановлення додай --write.");
} else {
  const suffix = `dates-${Date.now()}-${randomBytes(3).toString("hex")}.bak`;
  const editorBackup = `${gameEditorPath}.${suffix}`;
  const validatorBackup = `${validatorPath}.${suffix}`;
  await copyFile(gameEditorPath, editorBackup);
  await copyFile(validatorPath, validatorBackup);
  // If either source changed during preparation, stop before writing.
  assert(await readFile(gameEditorPath, "utf8") === originalEditor, "Редактор змінився під час підготовки.");
  assert(await readFile(validatorPath, "utf8") === originalValidator, "Валідатор змінився під час підготовки.");
  await writeFile(gameEditorPath, editor, "utf8");
  await writeFile(validatorPath, validator, "utf8");
  console.log("Оновлено. Резервні копії:");
  console.log(editorBackup);
  console.log(validatorBackup);
}
