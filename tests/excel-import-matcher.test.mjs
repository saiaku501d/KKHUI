import test from "node:test";
import assert from "node:assert/strict";
import {
  analyzeRows, matchGame, matchDeveloper, nameKey, looseKey,
  normalizeSteamId, splitDeveloperNames
} from "../scripts/excel-import-matcher.mjs";

const games = [
  { id: "game-a-111", slug: "lonely", title: "Вздовж самотніх тіней", originalTitle: "Along the Lonely Shadows", steam: { appId: "123456" } },
  { id: "game-b-222", slug: "echo", title: "Відлуння", originalTitle: "Echoes", steam: { appId: "55555" } },
  { id: "game-c-333", slug: "echo-2", title: "Ехо", originalTitle: "Echoes", steam: { appId: null } },
];
const developers = [
  { id: "dev-a", slug: "moonlight", type: "person", name: "MoonlightDev", aliases: [{ name: "Moonlight Dev", platform: "steam" }] },
  { id: "dev-b", slug: "example", type: "studio", name: "Example Publishing", aliases: [] },
  { id: "dev-c", slug: "dream", type: "team", name: "Dream-Team", aliases: [] },
];

const row = (overrides = {}) => ({ rowNumber: 2, title: "", originalTitle: "", steamAppId: "", developerNames: [], ...overrides });
const scan = (...records) => analyzeRows(records, games, developers);

test("Steam AppID розпізнається як число або URL", () => {
  assert.equal(normalizeSteamId("0000123456"), "123456");
  assert.equal(normalizeSteamId("https://store.steampowered.com/app/123456/Test_Game/"), "123456");
  assert.equal(normalizeSteamId("https://other.example/app/123456"), null);
  assert.equal(normalizeSteamId(""), "");
});

test("гра за Steam AppID зі зміною назви зіставляється, але позначає примітку", () => {
  const item = scan(row({ originalTitle: "Other name", steamAppId: "123456" })).rows[0];
  assert.equal(item.gameMatch.status, "matched");
  assert.equal(item.gameMatch.candidates[0].id, "game-a-111");
  assert.ok(item.gameMatch.notes.length);
});

test("розбіжність Steam AppID і назви різних ігор вимагає перевірки", () => {
  const item = scan(row({ originalTitle: "Echoes", steamAppId: "123456" })).rows[0];
  assert.equal(item.gameMatch.status, "review");
});

test("дві гри з однаковою оригінальною назвою не об'єднуються", () => {
  const item = scan(row({ originalTitle: "Echoes" })).rows[0];
  assert.equal(item.gameMatch.status, "review");
  assert.equal(item.gameMatch.candidates.length, 2);
});

test("аліас розробника зіставляється з тією самою сутністю", () => {
  const item = scan(row({ originalTitle: "New Title", developerNames: ["Moonlight Dev"] })).rows[0];
  assert.equal(item.developerMatches[0].status, "matched");
  assert.equal(item.developerMatches[0].candidates[0].id, "dev-a");
});

test("спільна сторінка видавця не з'єднує девелоперів", () => {
  const item = scan(row({ originalTitle: "New Title", developerNames: ["Unknown Developer"] })).rows[0];
  assert.equal(item.developerMatches[0].status, "new");
  assert.notEqual(item.developerMatches[0].candidates[0]?.id, "dev-b");
});

test("нечітка назва лише пропонується на перевірку", () => {
  const item = scan(row({ originalTitle: "Brand new", developerNames: ["Dream Team"] })).rows[0];
  assert.equal(item.developerMatches[0].status, "review");
  assert.equal(item.developerMatches[0].candidates[0].id, "dev-c");
});

test("псевдонім, що належить двом сутностям, не дає однозначного збігу", () => {
  const double = developers.concat([{ id: "dev-d", name: "Other", aliases: [{ name: "Moonlight Dev" }] }]);
  const result = analyzeRows([row({ title: "New", developerNames: ["Moonlight Dev"] })], games, double);
  assert.equal(result.rows[0].developerMatches[0].status, "review");
});

test("пробіли і регістр нормалізуються, але зв'язок не виводиться зі схожого ID", () => {
  assert.equal(nameKey("  MOONLIGHT   DEV  "), "moonlight dev");
  assert.equal(looseKey("Dream-Team"), "dreamteam");
});

test("кілька розробників розділяються лише явним символом", () => {
  assert.deepEqual(splitDeveloperNames("A & B; C, D; A & B"), ["A & B", "C, D"]);
  assert.deepEqual(splitDeveloperNames("A / B"), ["A / B"]);
});

test("повтор рядка Excel дає попередження, але не об'єднує дані", () => {
  const result = scan(row({ originalTitle: "New", rowNumber: 2 }), row({ originalTitle: "New", rowNumber: 3 }));
  assert.equal(result.rows.length, 2);
  assert.match(result.rows[1].warnings.join(" "), /повтор/i);
});

test("у відсутнього розробника статус missing, а не new", () => {
  const result = scan(row({ originalTitle: "New" }));
  assert.equal(result.rows[0].developerMatches.length, 0);
  assert.equal(result.summary.developers.new, 0);
});

test("некоректний Steam AppID вимагає перевірки", () => {
  const result = scan(row({ originalTitle: "New Game", steamAppId: "not an appid" }));
  assert.equal(result.rows[0].gameMatch.status, "review");
});
