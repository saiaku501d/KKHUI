// Pages of catalog games in КУЛІ, the catalog of Ukrainian game localizations (kuli.com.ua), with what КУЛІ says about
// the Ukrainian localization: whose it is, what is translated and how. Read by Steam AppId through the public API of
// «Ігровий пристанок» (prystanok.com.ua, no key): npm run sync:kuli → data/external/kuli.json.
import {z} from "zod";

export const kuliName = "КУЛІ";
export const prystanokBatch = 100;
export const prystanokGamesUrl = appIds => `https://prystanok.com.ua/api/games/steam?appids=${appIds.join(",")}`;

/** Whose the localization is, as КУЛІ marks it. */
export const kuliKinds = {Official: "official", SemiOfficial: "semi_official", Unofficial: "unofficial"};
/** What is translated. */
export const kuliParts = {Text: "text", Audio: "audio"};
/** How it is translated: by people, by a machine left as is, by a machine edited by people. */
export const kuliTranslations = {NoAi: "human", AiUnedited: "machine", AiHumanEdited: "machine_edited"};

export const kuliKindLabels = {official: "Офіційна", semi_official: "Напівофіційна", unofficial: "Неофіційна"};
export const kuliPartLabels = {text: "текст", audio: "озвучення"};
export const kuliTranslationLabels = {human: "переклад людьми", machine: "машинний переклад без редагування", machine_edited: "машинний переклад із редагуванням"};

const kuliPage = z.httpUrl().refine(url => {
  const page = URL.parse(url);
  return page?.protocol === "https:" && page.hostname === "kuli.com.ua" && /^\/[a-z0-9][a-z0-9-]*\/?$/.test(page.pathname)
    && !page.search && !page.hash;
}, "Сторінка КУЛІ має бути адресою https://kuli.com.ua/<гра>");

export const kuliEntrySchema = z.strictObject({
  appId: z.string().regex(/^\d+$/),
  url: kuliPage,
  name: z.string().min(1).max(300),
  kind: z.enum(Object.values(kuliKinds)).nullable(),
  parts: z.array(z.enum(Object.values(kuliParts))),
  translation: z.enum(Object.values(kuliTranslations)).nullable(),
  adultOnly: z.boolean(),
  origin: z.enum(["ukrainian", "russian", "unknown"]),
});

export const kuliSnapshotSchema = z.strictObject({
  schemaVersion: z.literal(1),
  checkedAt: z.iso.datetime().nullable(),
  entries: z.record(z.string(), kuliEntrySchema),
});
export const emptyKuliSnapshot = () => ({schemaVersion: 1, checkedAt: null, entries: {}});

const flags = value => new Set(String(value ?? "").split(",").map(item => item.trim()).filter(Boolean));
const first = (set, map) => Object.entries(map).find(([flag]) => set.has(flag))?.[1] ?? null;

/** КУЛІ's part of an answer of «Ігровий пристанок» about one game, or null when КУЛІ has no page for it. */
export function kuliEntryOf(answer, appId) {
  const game = answer?.KuliGame;
  if (!game) return null;
  const localization = flags(game.Localization);
  return kuliEntrySchema.parse({
    appId: String(appId),
    url: String(game.Url ?? "").replace(/^http:\/\//, "https://"),
    name: String(game.Name ?? "").trim(),
    kind: first(localization, kuliKinds),
    parts: Object.entries(kuliParts).filter(([flag]) => localization.has(flag)).map(([, part]) => part),
    translation: first(localization, kuliTranslations),
    adultOnly: flags(game.Descriptor).has("AdultOnly"),
    origin: {Ukrainian: "ukrainian", Russian: "russian"}[game.Origin] ?? "unknown",
  });
}

/** Answers of «Ігровий пристанок» for these AppIds: a map from AppId to its answer; an AppId it does not know is left out. */
export async function fetchPrystanokGames(appIds, {fetcher = fetch} = {}) {
  const answers = new Map();
  for (let start = 0; start < appIds.length; start += prystanokBatch) {
    const batch = appIds.slice(start, start + prystanokBatch);
    const response = await fetcher(prystanokGamesUrl(batch), {headers: {accept: "application/json"}});
    if (!response.ok) throw new Error(`«Ігровий пристанок» відповів HTTP ${response.status}.`);
    const body = await response.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("«Ігровий пристанок» відповів не словником ігор.");
    for (const appId of batch) if (Object.hasOwn(body, appId)) answers.set(appId, body[appId]);
  }
  return answers;
}

/** The snapshot for catalog games with a Steam AppId: КУЛІ's page of each game it has one for. */
export function kuliSnapshot(games, answers, checkedAt) {
  const entries = {};
  for (const game of games) {
    const appId = game.steam?.appId == null ? null : String(game.steam.appId);
    const entry = appId && answers.has(appId) ? kuliEntryOf(answers.get(appId), appId) : null;
    if (entry) entries[game.id] = entry;
  }
  return kuliSnapshotSchema.parse({schemaVersion: 1, checkedAt, entries});
}

/**
 * Whether the site shows the page: an official or semi-official localization with something translated. Pages of
 * unofficial translations can lead to downloads of files the developer did not publish, so they stay out.
 */
export const shownKuliEntry = entry => Boolean(entry && (entry.kind === "official" || entry.kind === "semi_official") && entry.parts.length);

/** «Офіційна · текст, озвучення · переклад людьми». */
export function kuliSummary(entry) {
  return [
    entry.kind ? kuliKindLabels[entry.kind] : "Локалізація",
    entry.parts.map(part => kuliPartLabels[part]).join(", "),
    entry.translation ? kuliTranslationLabels[entry.translation] : "",
  ].filter(Boolean).join(" · ");
}

/** Games whose Ukrainian localization the catalog and КУЛІ see differently; for the editor to check. */
export function kuliDisagreements(games, snapshot) {
  const rows = [];
  for (const game of games) {
    const entry = snapshot.entries[game.id];
    if (!entry) continue;
    const name = game.title || game.originalTitle || game.id;
    const ours = game.localization?.uk ?? "not_collected";
    if (entry.parts.length && ours !== "available") rows.push(`${name}: у КУЛІ є локалізація (${kuliSummary(entry)}), у каталозі — «${ours}».`);
    else if (!entry.parts.length && ours === "available") rows.push(`${name}: у каталозі локалізація є, у КУЛІ вона не позначена.`);
    if (entry.kind === "unofficial") rows.push(`${name}: у КУЛІ локалізація неофіційна, тож на сайті сторінку КУЛІ не показано.`);
  }
  return rows;
}
