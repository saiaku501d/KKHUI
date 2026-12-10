// Ratings of catalog games: the share of positive Steam reviews and the average itch.io rating, kept in
// data/external/game-ratings.json by npm run sync:ratings. The game page shows them with one overall figure.
import {parse} from "parse5";
import {z} from "zod";

/**
 * Steam's review summaries for several games at once, from the store's public API (the one its own pages use):
 * the share of positive reviews and their number, as the store page shows them (all languages, off-topic review
 * bombs left out). It answers for games for adults as well, without signing in. (The older appreviews address
 * now sends every request to the store's main page.)
 */
export const steamRatingsUrl = appIds => {
  const input = {ids: appIds.map(appid => ({appid: Number(appid)})), context: {language: "english", country_code: "US"},
    data_request: {include_reviews: true}};
  return `https://api.steampowered.com/IStoreBrowseService/GetItems/v1?input_json=${encodeURIComponent(JSON.stringify(input))}`;
};

/** How many games one request asks about. */
export const steamRatingsBatch = 50;

/** Steam's review score (1–9) as words; 0 means too few reviews for a score. */
export const steamScoreLabels = {
  9: "Надзвичайно позитивні", 8: "Дуже позитивні", 7: "Позитивні", 6: "Переважно позитивні", 5: "Змішані",
  4: "Переважно негативні", 3: "Негативні", 2: "Дуже негативні", 1: "Надзвичайно негативні",
};

/** One game's summary from Steam's answer: {count, percent, score?}; null when it has no reviews. */
export function parseSteamRating(item) {
  const summary = item?.success === 1 ? item.reviews?.summary_filtered : null;
  const count = Number(summary?.review_count);
  const percent = Number(summary?.percent_positive);
  if (!Number.isInteger(count) || count <= 0 || !Number.isInteger(percent) || percent < 0 || percent > 100) return null;
  const score = Number(summary.review_score);
  return {count, percent, ...(Number.isInteger(score) && score >= 1 && score <= 9 ? {score} : {})};
}

/**
 * The summaries of the given games: a Map from AppID to its rating or null. A game Steam left out of its answer
 * is not in the Map (its previous rating stays).
 */
export async function fetchSteamRatings(appIds, {fetcher = fetch} = {}) {
  const response = await fetcher(steamRatingsUrl(appIds), {
    headers: {Accept: "application/json"}, redirect: "manual", signal: AbortSignal.timeout(20000),
  });
  if (response.status >= 300 && response.status < 400) throw Object.assign(new Error(`Steam перенаправив запит оцінок (HTTP ${response.status}).`), {status: response.status});
  if (!response.ok) throw Object.assign(new Error(`HTTP ${response.status}`), {status: response.status});
  const items = (await response.json())?.response?.store_items;
  if (!Array.isArray(items)) throw new Error("Steam не повернув відомостей про ігри.");
  const ratings = new Map();
  for (const item of items) {
    if (item?.success === 1 && appIds.map(String).includes(String(item.appid ?? item.id))) {
      ratings.set(String(item.appid ?? item.id), parseSteamRating(item));
    }
  }
  return ratings;
}

const attr = (node, name) => node.attrs?.find(item => item.name === name)?.value;
function* nodes(node) {
  yield node;
  for (const child of node.childNodes ?? []) yield* nodes(child);
}
const text = node => (node.childNodes ?? []).map(child => child.nodeName === "#text" ? child.value : text(child)).join("");

/**
 * The average rating of an itch.io game page and how many rated it: from its metadata (JSON-LD AggregateRating) or
 * the rating block («4.67 average rating from 12 total ratings»). null when the page shows no rating.
 */
export function parseItchRating(html) {
  for (const node of nodes(parse(String(html ?? "")))) {
    if (node.nodeName === "script" && attr(node, "type") === "application/ld+json") {
      try {
        const data = JSON.parse(text(node));
        for (const item of [data, ...(Array.isArray(data) ? data : []), ...(Array.isArray(data?.["@graph"]) ? data["@graph"] : [])]) {
          const rating = item?.aggregateRating;
          const average = Number(rating?.ratingValue);
          const count = Number(rating?.ratingCount ?? rating?.reviewCount);
          if (average >= 1 && average <= 5 && Number.isInteger(count) && count > 0) return {average, count};
        }
      } catch { /* A broken block of metadata is skipped. */ }
    }
  }
  const title = /([\d.]+) average rating from (\d+) total ratings?/i.exec(String(html ?? ""));
  if (title && Number(title[1]) >= 1 && Number(title[1]) <= 5) return {average: Number(title[1]), count: Number(title[2])};
  return null;
}

const source = z.strictObject({checkedAt: z.iso.datetime()});
export const ratingsSnapshotSchema = z.strictObject({
  schemaVersion: z.literal(1),
  entries: z.record(z.string(), z.strictObject({
    steam: source.extend({count: z.int().positive(), percent: z.int().min(0).max(100), score: z.int().min(1).max(9).optional()}).optional(),
    itch: source.extend({average: z.number().min(1).max(5), count: z.int().positive(), url: z.httpUrl()}).optional(),
  })),
});
export const emptyRatingsSnapshot = () => ({schemaVersion: 1, entries: {}});

/** An itch.io average (1–5 stars) on the scale of Steam's share of positive reviews: 1★ = 0, 5★ = 100. */
export const itchPercent = average => Math.round((average - 1) / 4 * 100);

/**
 * One figure for a game, 0–100: the share of positive Steam reviews and the itch.io average turned into the same
 * scale (1★ = 0, 5★ = 100), weighed by how many reviewed or rated. null without any.
 */
export function overallRating(entry) {
  const parts = [];
  if (entry?.steam) parts.push({percent: entry.steam.percent, count: entry.steam.count});
  if (entry?.itch) parts.push({percent: (entry.itch.average - 1) / 4 * 100, count: entry.itch.count});
  const count = parts.reduce((sum, part) => sum + part.count, 0);
  if (!count) return null;
  return {percent: Math.round(parts.reduce((sum, part) => sum + part.percent * part.count, 0) / count), count};
}
