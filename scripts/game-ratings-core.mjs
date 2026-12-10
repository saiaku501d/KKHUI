// Ratings of catalog games: the share of positive Steam reviews and the averages of itch.io, DLsite and F95zone,
// kept in data/external/game-ratings.json by npm run sync:ratings, plus the ratings added by hand (games.json,
// ratings). The game page shows them with one overall figure.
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

/** The 1–5 rating in a page's metadata (JSON-LD AggregateRating): {average, count}, or null. */
function jsonLdRating(html) {
  for (const node of nodes(parse(String(html ?? "")))) {
    if (node.nodeName === "script" && attr(node, "type") === "application/ld+json") {
      try {
        const data = JSON.parse(text(node));
        for (const item of [data, ...(Array.isArray(data) ? data : []), ...(Array.isArray(data?.["@graph"]) ? data["@graph"] : [])]) {
          const rating = item?.aggregateRating;
          const average = Number(rating?.ratingValue);
          const count = Number(rating?.ratingCount ?? rating?.reviewCount);
          const best = Number(rating?.bestRating ?? 5);
          if (best === 5 && average >= 1 && average <= 5 && Number.isInteger(count) && count > 0) return {average, count};
        }
      } catch { /* A broken block of metadata is skipped. */ }
    }
  }
  return null;
}

/**
 * The average rating of an itch.io game page and how many rated it: from its metadata (JSON-LD AggregateRating) or
 * the rating block («4.67 average rating from 12 total ratings»). null when the page shows no rating.
 */
export function parseItchRating(html) {
  const fromMetadata = jsonLdRating(html);
  if (fromMetadata) return fromMetadata;
  const title = /([\d.]+) average rating from (\d+) total ratings?/i.exec(String(html ?? ""));
  if (title && Number(title[1]) >= 1 && Number(title[1]) <= 5) return {average: Number(title[1]), count: Number(title[2])};
  return null;
}

/** The DLsite product of a store link, e.g. {site: "maniax", id: "RJ01065643"}; null for other addresses. */
export function dlsiteProductOf(url) {
  const page = URL.parse(String(url ?? ""));
  if (!page || !/(^|\.)dlsite\.com$/i.test(page.hostname)) return null;
  const match = /^\/([a-z-]+)\/(?:work|announce)\/=\/product_id\/((?:RJ|VJ|BJ|RE)\d{6,8})(?:\.html)?\b/i.exec(page.pathname);
  return match ? {site: match[1].toLowerCase(), id: match[2].toUpperCase()} : null;
}

/** DLsite's public product data (what its own pages load): rating, sales and the like, without signing in. */
export const dlsiteRatingUrl = ({site, id}) =>
  `https://www.dlsite.com/${site}/product/info/ajax?product_id=${encodeURIComponent(id)}&cdn_cache_min=1`;

/** The average (1–5 stars) and how many rated a DLsite product; null when nobody rated it yet. */
const wholeNumber = value => Number(String(value ?? "").replace(/[,\s]/g, ""));

/** The product's entry in DLsite's answer: by its ID, or the only one when the answer names it otherwise. */
function dlsiteItem(data, id) {
  if (!data || typeof data !== "object") return undefined;
  if (data[id]) return data[id];
  const key = Object.keys(data).find(item => item.toUpperCase() === id.toUpperCase());
  if (key) return data[key];
  const values = Object.values(data);
  return values.length === 1 ? values[0] : undefined;
}

/**
 * The average (1–5 stars) and how many rated a DLsite product; null when nobody rated it yet. An answer without
 * the product is an error, not «no rating»: the previous rating stays.
 */
export function parseDlsiteRating(data, id) {
  const item = dlsiteItem(data, id);
  if (!item || typeof item !== "object") {
    throw new Error(`DLsite не повернув даних товару ${id} (ключі відповіді: ${Object.keys(data ?? {}).join(", ") || "немає"}).`);
  }
  const count = wholeNumber(item.rate_count);
  const precise = Number(item.rate_average_2dp);
  const plain = Number(item.rate_average);
  const average = precise >= 1 ? precise : plain >= 1 && plain <= 5 ? plain : Number(item.rate_average_star) / 10;
  if (!Number.isInteger(count) || count <= 0 || !(average >= 1 && average <= 5)) return null;
  return {average: Math.round(average * 100) / 100, count};
}

/** What DLsite's answer says about the rating, for --debug. */
export function dlsiteRatingDebug(data, id) {
  const item = dlsiteItem(data, id);
  if (!item || typeof item !== "object") return `ключі відповіді: ${Object.keys(data ?? {}).join(", ") || "немає"}`;
  return JSON.stringify(Object.fromEntries(Object.entries(item).filter(([key]) => /rat|review/i.test(key))));
}

export async function fetchDlsiteRating(product, {fetcher = fetch, onAnswer} = {}) {
  const response = await fetcher(dlsiteRatingUrl(product), {
    headers: {Accept: "application/json", "User-Agent": "Mozilla/5.0 (catalog of Ukrainian games; ratings)"},
    redirect: "manual", signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw Object.assign(new Error(`HTTP ${response.status}`), {status: response.status});
  const data = await response.json();
  onAnswer?.(dlsiteRatingDebug(data, product.id));
  return parseDlsiteRating(data, product.id);
}

/** An F95zone game thread (not a forum or member page). */
export const isF95Thread = url => /^https:\/\/f95zone\.to\/threads\/[^/?#]+\.\d+\/?$/i.test(String(url ?? ""));

/**
 * The rating of an F95zone thread: its metadata if it has it, otherwise the stars under the title («4.50 star(s)»
 * with «26 Votes»). null when the thread shows none. A page that is not a thread (a protection check, a login
 * page) is an error, not «no rating»: the previous rating stays.
 */
export function parseF95Rating(html) {
  const page = String(html ?? "");
  if (!/class="[^"]*\bp-title-value\b/.test(page)) {
    throw new Error("F95zone віддав не сторінку теми (можливо, перевірку захисту чи вхід): оцінку не змінено.");
  }
  const fromMetadata = jsonLdRating(page);
  if (fromMetadata) return fromMetadata;
  const stars = /([\d]+(?:[.,]\d+)?)\s*star\(s\)/i.exec(page);
  const votes = /(\d[\d,]*)\s*Votes?\b/i.exec(page.slice(stars?.index ?? 0));
  const average = Number(stars?.[1]?.replace(",", "."));
  const count = wholeNumber(votes?.[1]);
  if (!(average >= 1 && average <= 5) || !Number.isInteger(count) || count <= 0) return null;
  return {average, count};
}

/** Where an F95zone page speaks of stars, votes or ratings, as short plain text, for --debug. */
export function f95RatingDebug(html) {
  const page = String(html ?? "");
  const plain = page.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  const around = (text, pattern) => [...text.matchAll(pattern)].slice(0, 3)
    .map(match => text.slice(Math.max(0, match.index - 60), match.index + 80).trim());
  return JSON.stringify({
    thread: /class="[^"]*\bp-title-value\b/.test(page), length: page.length,
    title: /<title>([^<]*)<\/title>/i.exec(page)?.[1]?.trim().slice(0, 120),
    attributes: around(page, /star\(s\)|ratingValue|bratr|data-rating/gi).map(item => item.replace(/\s+/g, " ")),
    text: around(plain, /star\(s\)|\bvotes?\b|rating/gi),
  }, null, 1);
}

export async function fetchF95Rating(url, {fetcher = fetch, onAnswer} = {}) {
  const response = await fetcher(url, {
    headers: {Accept: "text/html", "User-Agent": "Mozilla/5.0 (catalog of Ukrainian games; ratings)"},
    redirect: "follow", signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw Object.assign(new Error(`HTTP ${response.status}`), {status: response.status});
  const html = await response.text();
  onAnswer?.(f95RatingDebug(html));
  return parseF95Rating(html);
}

const source = z.strictObject({checkedAt: z.iso.datetime()});
const starsSource = source.extend({average: z.number().min(1).max(5), count: z.int().positive()});
export const ratingsSnapshotSchema = z.strictObject({
  schemaVersion: z.literal(1),
  entries: z.record(z.string(), z.strictObject({
    steam: source.extend({count: z.int().positive(), percent: z.int().min(0).max(100), score: z.int().min(1).max(9).optional()}).optional(),
    itch: starsSource.extend({url: z.httpUrl()}).optional(),
    dlsite: starsSource.extend({url: z.httpUrl()}).optional(),
    // F95zone game threads carry downloads: the rating is kept without its address.
    f95zone: starsSource.optional(),
  })),
});
export const emptyRatingsSnapshot = () => ({schemaVersion: 1, entries: {}});

/** Removes the games left without a rating from any source (whatever the source: Steam, itch.io, DLsite, F95zone). */
export function dropEmptyEntries(snapshot) {
  for (const [id, entry] of Object.entries(snapshot.entries)) if (!Object.keys(entry).length) delete snapshot.entries[id];
  return snapshot;
}

/** A value on a scale from min to max as the share of the way from its lowest to its highest: 1★ of 5 = 0, 5★ = 100. */
export const scalePercent = (value, min, max) => (value - min) / (max - min) * 100;

/** An itch.io average (1–5 stars) on the scale of Steam's share of positive reviews: 1★ = 0, 5★ = 100. */
export const itchPercent = average => Math.round(scalePercent(average, 1, 5));

/**
 * Ratings a game gets by hand (games.json, field ratings): from sources without automatic reading, such as F95zone
 * or a small store. Three kinds of scale:
 * - percent: a share of positive reviews or votes, 0–100;
 * - range: a value from min (0 or 1) to max, e.g. stars 1–5 or points 1–10;
 * - votes: how many for and against.
 * The address is optional and never an F95zone thread (they carry downloads).
 */
const manualBase = {
  id: z.string().regex(/^rating-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/),
  label: z.string().trim().min(1).max(80),
  platform: z.string().trim().min(1).max(80).optional(),
  url: z.httpUrl().max(1500).optional(),
  observedOn: z.iso.date(),
};
export const manualRatingSchema = z.union([
  z.strictObject({...manualBase, scale: z.literal("percent"), value: z.number().min(0).max(100), count: z.int().positive()}),
  z.strictObject({...manualBase, scale: z.literal("range"), value: z.number(), min: z.union([z.literal(0), z.literal(1)]),
    max: z.int().min(2).max(100), count: z.int().positive()}),
  z.strictObject({...manualBase, scale: z.literal("votes"), positive: z.int().nonnegative(), negative: z.int().nonnegative()}),
]);

/** Problems of a game's manual ratings beyond their shape, in Ukrainian. */
export function manualRatingIssues(ratings) {
  const issues = [];
  const ids = new Set();
  for (const [index, rating] of (ratings ?? []).entries()) {
    const where = `оцінка ${index + 1} («${rating.label}»)`;
    if (ids.has(rating.id)) issues.push(`${where}: повторюється ID`);
    ids.add(rating.id);
    if (rating.scale === "range" && (rating.value < rating.min || rating.value > rating.max))
      issues.push(`${where}: значення ${rating.value} поза шкалою ${rating.min}–${rating.max}`);
    if (rating.scale === "votes" && rating.positive + rating.negative === 0) issues.push(`${where}: немає жодного голосу`);
    if (rating.url && /(^|\.)f95zone\.to$/i.test(URL.parse(rating.url)?.hostname ?? ""))
      issues.push(`${where}: посилання на F95zone не додаємо (у темах ігор є завантаження)`);
  }
  return issues;
}

const decimal = value => String(Math.round(value * 100) / 100).replace(".", ",");

/** What a manual rating says in its own scale, e.g. «★ 4,5 з 5», «8,2 з 10», «40 за · 5 проти». */
export function manualRatingOwnFigure(rating) {
  if (rating.scale === "percent") return `${decimal(rating.value)}%`;
  if (rating.scale === "votes") return `${rating.positive} за · ${rating.negative} проти`;
  return `${rating.min === 1 && rating.max === 5 ? "★ " : ""}${decimal(rating.value)} з ${rating.max}`;
}

/**
 * Every rating of a game on one scale, 0–100, with how many it counts: the snapshot's (Steam, itch.io, DLsite,
 * F95zone) and the manual ones. A manual rating of a platform the snapshot already reads is left out: the read one
 * is newer.
 */
/**
 * @typedef {{platform: string, percent: number, count: number, kind: string, score?: number, own?: string,
 *   label?: string, observedOn?: string, url?: string}} RatingPart
 * @param {any} entry
 * @param {any[]} [manual]
 * @returns {RatingPart[]}
 */
export function ratingParts(entry, manual = []) {
  /** @type {RatingPart[]} */
  const parts = [];
  if (entry?.steam) parts.push({platform: "steam", percent: entry.steam.percent, count: entry.steam.count, kind: "reviews",
    score: entry.steam.score});
  for (const platform of ["itch", "dlsite", "f95zone"]) {
    const item = entry?.[platform];
    if (item) parts.push({platform, percent: scalePercent(item.average, 1, 5), count: item.count, kind: "ratings",
      own: `★ ${decimal(item.average)} з 5`, ...(item.url ? {url: item.url} : {})});
  }
  const read = new Set(parts.map(part => part.platform));
  for (const rating of manual ?? []) {
    if (rating.platform && read.has(rating.platform)) continue;
    const votes = rating.scale === "votes";
    const count = votes ? rating.positive + rating.negative : rating.count;
    const percent = votes ? rating.positive / count * 100
      : rating.scale === "percent" ? rating.value : scalePercent(rating.value, rating.min, rating.max);
    parts.push({platform: rating.platform ?? "other", label: rating.label, percent, count, kind: votes ? "votes" : "ratings",
      own: manualRatingOwnFigure(rating), observedOn: rating.observedOn,
      ...(rating.url && rating.platform !== "f95zone" ? {url: rating.url} : {})});
  }
  return parts;
}

/**
 * One figure for a game, 0–100: every rating on the same scale (see ratingParts), weighed by how many reviewed or
 * rated. null without any.
 */
export function overallRating(entry, manual = []) {
  const parts = ratingParts(entry, manual);
  const count = parts.reduce((sum, part) => sum + part.count, 0);
  if (!count) return null;
  return {percent: Math.round(parts.reduce((sum, part) => sum + part.percent * part.count, 0) / count), count};
}
