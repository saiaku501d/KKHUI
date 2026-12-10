// Ratings of catalog games: the share of positive Steam reviews and the average itch.io rating, kept in
// data/external/game-ratings.json by npm run sync:ratings. The game page shows them with one overall figure.
import {parse} from "parse5";
import {z} from "zod";

/** Steam's summary of a game's reviews (all languages, all purchase types); no review texts. */
export const steamRatingUrl = appId =>
  `https://store.steampowered.com/appreviews/${appId}?json=1&language=all&purchase_type=all&num_per_page=0&filter=summary`;

// Steam asks visitors to confirm their age for games for adults; the request carries the same answer a browser
// keeps after the store's age check (as the curator's sync does).
const ageConfirmed = "birthtime=0; lastagecheckage=1-January-1970; wants_mature_content=1";

/** Steam's review score (1–9) as words; 0 means too few reviews for a score. */
export const steamScoreLabels = {
  9: "Надзвичайно позитивні", 8: "Дуже позитивні", 7: "Позитивні", 6: "Переважно позитивні", 5: "Змішані",
  4: "Переважно негативні", 3: "Негативні", 2: "Дуже негативні", 1: "Надзвичайно негативні",
};

/** The summary from Steam's answer; null when the game has no reviews or the answer is not a summary. */
export function parseSteamRating(data) {
  const summary = data?.success === 1 ? data.query_summary : null;
  const positive = Number(summary?.total_positive);
  const negative = Number(summary?.total_negative);
  if (!Number.isInteger(positive) || !Number.isInteger(negative) || positive + negative === 0) return null;
  const score = Number(summary.review_score);
  return {positive, negative, ...(Number.isInteger(score) && score >= 1 && score <= 9 ? {score} : {})};
}

export async function fetchSteamRating(appId, {fetcher = fetch} = {}) {
  const response = await fetcher(steamRatingUrl(appId), {
    headers: {Accept: "application/json", Cookie: ageConfirmed}, redirect: "manual", signal: AbortSignal.timeout(20000),
  });
  // Steam sends to its main page what it will not answer here (it does so from some networks).
  if (response.status >= 300 && response.status < 400) throw Object.assign(new Error(`Steam перенаправив запит оцінок (HTTP ${response.status}).`), {status: response.status});
  if (!response.ok) throw Object.assign(new Error(`HTTP ${response.status}`), {status: response.status});
  return parseSteamRating(await response.json());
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
    steam: source.extend({positive: z.int().nonnegative(), negative: z.int().nonnegative(), score: z.int().min(1).max(9).optional()}).optional(),
    itch: source.extend({average: z.number().min(1).max(5), count: z.int().positive(), url: z.httpUrl()}).optional(),
  })),
});
export const emptyRatingsSnapshot = () => ({schemaVersion: 1, entries: {}});

/**
 * One figure for a game, 0–100: the share of positive Steam reviews and the itch.io average turned into the same
 * scale (1★ = 0, 5★ = 100), weighed by how many reviewed or rated. null without any.
 */
export function overallRating(entry) {
  const parts = [];
  if (entry?.steam) parts.push({percent: entry.steam.positive / (entry.steam.positive + entry.steam.negative) * 100, count: entry.steam.positive + entry.steam.negative});
  if (entry?.itch) parts.push({percent: (entry.itch.average - 1) / 4 * 100, count: entry.itch.count});
  const count = parts.reduce((sum, part) => sum + part.count, 0);
  if (!count) return null;
  return {percent: Math.round(parts.reduce((sum, part) => sum + part.percent * part.count, 0) / count), count};
}
