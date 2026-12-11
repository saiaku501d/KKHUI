// Visitors' suggestions into the local review queue. The local panel runs this by itself when it shows the queue
// (at most once a minute), so the moderator only reviews; `npm run suggestions:pull` does the same by hand.
// Each suggestion becomes an edit of the game, like one from the editor (origin «community», with the author's
// signature if given, comment and number); one that would change nothing goes to the queue as a message. Taken suggestions
// are marked so in the Worker's database and are not taken again.
// Needs in .env: SUGGESTIONS_URL (the site's address) and SUGGESTIONS_TOKEN (the same secret as in the Worker).
import {readFile, rename, rm, writeFile, mkdir} from "node:fs/promises";
import {dirname} from "node:path";
import {fileURLToPath} from "node:url";
import {makeCatalogEdit, queueImportedEdits} from "./catalog-edits.mjs";
import {suggestionFields} from "../worker/suggestions.js";

const at = path => fileURLToPath(new URL(`../${path}`, import.meta.url));
export const inboxPath = "data/inbox/community-submissions.json";

/** The suggestion's settings from .env; null when the feature is not set up on this computer. */
export function suggestionSettings(env = process.env) {
  const base = String(env.SUGGESTIONS_URL ?? "").trim().replace(/\/+$/, "");
  const token = String(env.SUGGESTIONS_TOKEN ?? "").trim();
  if (!base || !token) return null;
  if (!/^https:\/\/[^/\s]+$/.test(base)) throw new Error("SUGGESTIONS_URL — адреса сайту, як-от https://khtyva-ihroteka.saik0.workers.dev");
  return {base, token};
}

/** The suggested values ({field: value}); an early suggestion of one field ({field, value}) reads the same. */
export const suggestedChanges = suggestion => suggestion.changes ?? (suggestion.field ? {[suggestion.field]: suggestion.value ?? ""} : {});

/** The game with the suggested values in place. */
function withSuggestion(game, changes) {
  const next = structuredClone(game);
  for (const [key, value] of Object.entries(changes)) {
    const spec = suggestionFields[key];
    if (!spec) continue;
    if (spec.field === "localization.uk") next.localization = {...next.localization, uk: value};
    else if (spec.field === "adultContent") next.adultContent = {level: value};
    else if (spec.field === "engine") next.engine = value || null;
    else if (spec.field === "titleTranslation") { if (value) next.titleTranslation = value; else delete next.titleTranslation; }
    else next[spec.field] = value;
  }
  return next;
}

/**
 * A suggestion as one edit of the review queue with every changed field ({edit}), or as a message when it names no
 * known game or changes nothing ({message}).
 */
export function suggestionToQueue(suggestion, games) {
  const game = games.find(item => item.id === suggestion.gameId);
  const title = game ? game.title || game.originalTitle || game.id : suggestion.gameId;
  const changes = suggestedChanges(suggestion);
  const edit = game ? makeCatalogEdit({
    id: `community:${suggestion.id}`, origin: "community", kind: "game", recordId: game.id, before: game,
    after: withSuggestion(game, changes), title, sourceUrl: suggestion.sourceUrl, observedAt: suggestion.createdAt,
  }) : null;
  if (edit) {
    return {edit: {...edit, ...(suggestion.author ? {author: suggestion.author} : {}), ref: suggestion.id,
      ...(suggestion.comment ? {comment: suggestion.comment} : {})}};
  }
  const listed = Object.entries(changes).map(([key, value]) => `${suggestionFields[key]?.label ?? key}: ${value || "(порожньо)"}`);
  return {message: {
    id: suggestion.id, type: "correction", gameId: game ? game.id : null, title: `${title}: пропозиція відвідувача`,
    message: [`Підпис: ${suggestion.author || "—"}`, ...listed,
      game ? "У каталозі вже так — змін немає." : "Гру не знайдено в каталозі.", suggestion.comment].filter(Boolean).join("\n"),
    sourceUrls: suggestion.sourceUrl ? [suggestion.sourceUrl] : [], submittedAt: suggestion.createdAt,
  }};
}

async function addToInbox(messages, path) {
  if (!messages.length) return;
  const current = await readFile(path, "utf8").then(JSON.parse, error => error.code === "ENOENT" ? [] : Promise.reject(error));
  const known = new Set(current.map(item => item.id));
  const next = [...current, ...messages.filter(item => !known.has(item.id))];
  await mkdir(dirname(path), {recursive: true});
  const tmp = `${path}.${process.pid}.tmp`;
  try {
    await writeFile(tmp, JSON.stringify(next, null, 2) + "\n", {flag: "wx"});
    await rename(tmp, path);
  } finally { await rm(tmp, {force: true}); }
}

/**
 * Takes the new suggestions into the queue and marks them taken in the Worker. Edits are queued before marking:
 * a failure in between at worst takes a suggestion twice (the queue keeps one per number), never loses it.
 */
export async function syncSuggestions({settings, fetcher = fetch, games, queue = queueImportedEdits, inbox = at(inboxPath)}) {
  const headers = {authorization: `Bearer ${settings.token}`};
  const response = await fetcher(`${settings.base}/api/suggestions`, {headers, signal: AbortSignal.timeout(15000)});
  if (!response.ok) throw new Error(`Пропозиції відвідувачів: сайт відповів HTTP ${response.status}${response.status === 401 ? " (перевір SUGGESTIONS_TOKEN)" : ""}.`);
  const {suggestions = []} = await response.json();
  if (!suggestions.length) return {taken: 0, edits: 0, messages: 0};
  const catalog = games ?? JSON.parse(await readFile(at("src/data/games.json"), "utf8"));
  const edits = new Map();
  const messages = [];
  for (const suggestion of suggestions) {
    const item = suggestionToQueue(suggestion, catalog);
    if (item.edit) edits.set(item.edit.id, item.edit);
    else messages.push(item.message);
  }
  if (edits.size) await queue(edits);
  await addToInbox(messages, inbox);
  const taken = await fetcher(`${settings.base}/api/suggestions/taken`, {
    method: "POST", headers: {...headers, "content-type": "application/json"},
    body: JSON.stringify({ids: suggestions.map(item => item.id)}), signal: AbortSignal.timeout(15000),
  });
  if (!taken.ok) throw new Error(`Пропозиції відвідувачів: не вдалося позначити взятими (HTTP ${taken.status}).`);
  return {taken: suggestions.length, edits: edits.size, messages: messages.length};
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try { process.loadEnvFile(at(".env")); } catch (error) { if (error.code !== "ENOENT") throw error; }
  const settings = suggestionSettings();
  if (!settings) {
    console.error("У .env бракує SUGGESTIONS_URL і SUGGESTIONS_TOKEN (README, «Пропозиції відвідувачів»).");
    process.exit(1);
  }
  const result = await syncSuggestions({settings});
  console.log(`Нових пропозицій: ${result.taken} (правок у черзі: ${result.edits}, повідомлень: ${result.messages}).`);
}
