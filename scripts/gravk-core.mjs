// Pages of catalog games and developers on GRAVK (gravk.com), a Ukrainian service for tracking games: npm run
// sync:gravk → data/external/gravk.json. GRAVK has no public API; its site reads its own (/api/g/…), and the sync
// uses that sparingly. A game is found by its name and confirmed by its Steam AppId on the GRAVK page; a developer
// comes from a found game (no request of its own) or from a search by name. The register keeps what was found and
// when each record was looked at: what is found is not searched again (its page is looked at every 90 days), what is
// not found is looked at again after 7, 30, then every 90 days.
import {z} from "zod";

export const gravkPath = "data/external/gravk.json";
export const gravkApi = "https://gravk.com/api/g";
export const gravkGameUrl = slug => `https://gravk.com/game/${slug}`;
export const gravkDeveloperUrl = slug => `https://gravk.com/games/developer/${slug}`;
/** Days until a record is looked at again: by how many times in a row it was not found; a found one — the last. */
export const recheckDays = [7, 30, 90];
/** Games looked at in one run at most: the first pass over the catalog takes a few runs. */
export const gamesPerRun = 30;
/** GRAVK pages of the search results opened to find the Steam AppId. */
export const detailsPerGame = 3;

const slug = z.string().regex(/^[a-z0-9][a-z0-9-]*$/);
const entry = z.strictObject({
  // What the record was looked up by: a change (a new name, another Steam app) starts the search again.
  key: z.string().min(1),
  slug: slug.nullable(),
  checkedAt: z.iso.datetime(),
  misses: z.int().nonnegative(),
  via: z.enum(["game", "search"]).optional(),
});
export const gravkSnapshotSchema = z.strictObject({
  schemaVersion: z.literal(1),
  games: z.record(z.string(), entry),
  developers: z.record(z.string(), entry),
});
export const emptyGravkSnapshot = () => ({schemaVersion: 1, games: {}, developers: {}});

const clean = value => String(value ?? "").replace(/\s+/g, " ").trim();
export const nameKey = value => clean(value).toLocaleLowerCase("en").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** What a game is looked up by: its Steam app and names. */
export const gameKey = game => `steam:${game.steam?.appId ?? ""}|${nameKey(game.originalTitle)}|${nameKey(game.title)}`;
/** What a developer is looked up by: its names. */
export const developerKey = developer => [developer.name, ...(developer.aliases ?? []).map(alias => alias.name ?? alias)].map(nameKey).join("|");

/** Whether a record is to be looked at now: new, changed, or its time has come. */
export function dueForCheck(previous, key, now = new Date()) {
  if (!previous || previous.key !== key) return true;
  const days = previous.slug ? recheckDays.at(-1) : recheckDays[Math.min(previous.misses, recheckDays.length) - 1] ?? recheckDays[0];
  return Date.parse(previous.checkedAt) + days * 86400000 <= now.getTime();
}

/** A record after a check: found (misses back to 0) or not (one more miss); a changed key starts from 0. */
export function checkedEntry(previous, key, slugFound, checkedAt, via) {
  const misses = slugFound ? 0 : (previous?.key === key ? previous.misses : 0) + 1;
  return {key, slug: slugFound ?? null, checkedAt, misses, ...(slugFound && via ? {via} : {})};
}

/** The Steam AppId in a GRAVK game page (its field steam is a store address). */
export const steamAppOf = detail => String(detail?.steam ?? "").match(/store\.steampowered\.com\/app\/(\d+)/)?.[1] ?? null;

/** Search results worth opening for a game: the same name first, at most detailsPerGame. */
export function searchCandidates(results, game) {
  const names = new Set([game.originalTitle, game.title].map(nameKey).filter(Boolean));
  const list = Array.isArray(results) ? results.filter(item => slug.safeParse(item?.slug).success) : [];
  return [...list.filter(item => names.has(nameKey(item.name))), ...list.filter(item => !names.has(nameKey(item.name)))]
    .slice(0, detailsPerGame);
}

/**
 * A developer's GRAVK page among the developers of the found games: the same name (or one of its other names).
 * @returns {string | null}
 */
export function developerFromGames(developer, details) {
  const names = new Set(developerKey(developer).split("|").filter(Boolean));
  for (const detail of details) {
    for (const item of detail?.developers ?? []) if (names.has(nameKey(item.name)) && slug.safeParse(item.slug).success) return item.slug;
  }
  return null;
}

/**
 * A developer's GRAVK page from a search by name: a developer (not a publisher) of exactly the same name; when there
 * are several, the one with a game the catalog has on GRAVK.
 */
export function developerFromSearch(developer, results, knownGameSlugs = new Set()) {
  const names = new Set(developerKey(developer).split("|").filter(Boolean));
  const same = (Array.isArray(results) ? results : [])
    .filter(item => item?.type === "developer" && names.has(nameKey(item.name)) && slug.safeParse(item.slug).success);
  if (same.length <= 1) return same[0]?.slug ?? null;
  return same.find(item => (item.games ?? []).some(game => knownGameSlugs.has(game.slug)))?.slug ?? null;
}
