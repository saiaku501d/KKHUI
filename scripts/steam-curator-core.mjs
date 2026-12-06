// Reviews of the Steam curator «Кривавий GameDev»: download, parsing and the snapshot kept in
// data/external/steam-curator.json. The catalog turns each review of a catalog game into an automatic statement.
import {parseFragment} from "parse5";
import {z} from "zod";

export const curator = {
  id: "45100494",
  name: "Кривавий GameDev",
  url: "https://store.steampowered.com/curator/45100494/",
};

/** Steam's review types, as the curator page marks them. */
export const curatorRatings = {
  color_recommended: "recommended",
  color_informational: "informational",
  color_not_recommended: "not_recommended",
};

/** The game's store page with the curator's note shown on it. */
export const curatorReviewUrl = appId => `https://store.steampowered.com/app/${appId}/?curator_clanid=${curator.id}`;

export function curatorPageUrl(start, count) {
  const url = new URL(`https://store.steampowered.com/curator/${curator.id}/ajaxgetfilteredrecommendations/`);
  for (const [key, value] of Object.entries({query: "", start, count, tagids: "", sort: "recent", types: 0}))
    url.searchParams.set(key, String(value));
  return url;
}

const months = ["January","February","March","April","May","June","July","August","September","October","November","December"];

/** «November 21» (this year) or «December 12, 2025» → ISO date; a yearless date after `now` is from last year. */
export function parseReviewDate(text, now = new Date()) {
  const match = /^([A-Z][a-z]+) (\d{1,2})(?:, (\d{4}))?$/.exec(String(text ?? "").trim());
  const month = match ? months.indexOf(match[1]) : -1;
  if (month === -1) return null;
  const day = Number(match[2]);
  let year = match[3] ? Number(match[3]) : now.getUTCFullYear();
  const iso = y => new Date(Date.UTC(y, month, day)).toISOString().slice(0, 10);
  if (new Date(Date.UTC(year, month, day)).getUTCDate() !== day) return null;
  if (!match[3] && iso(year) > now.toISOString().slice(0, 10)) year -= 1;
  return iso(year);
}

const attr = (node, name) => node.attrs?.find(item => item.name === name)?.value;
const classes = node => (attr(node, "class") ?? "").split(/\s+/).filter(Boolean);

function find(node, test) {
  if (test(node)) return node;
  for (const child of node.childNodes ?? []) {
    const found = find(child, test);
    if (found) return found;
  }
}

function findAll(node, test, found = []) {
  if (test(node)) found.push(node);
  else for (const child of node.childNodes ?? []) findAll(child, test, found);
  return found;
}

/** Text of a review: its own line breaks are kept, other whitespace is collapsed. */
function reviewText(node) {
  const parts = [];
  (function visit(item) {
    if (item.nodeName === "#text") parts.push(item.value);
    else if (item.nodeName === "br") parts.push("\n");
    else for (const child of item.childNodes ?? []) visit(child);
  })(node);
  return parts.join("").split("\n").map(line => line.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n");
}

/** Reviews in one page of the curator's list. */
export function parseCuratorReviews(html, now = new Date()) {
  const root = parseFragment(String(html ?? ""));
  return findAll(root, node => classes(node).includes("recommendation")).flatMap(block => {
    const appId = attr(find(block, node => attr(node, "data-ds-appid") !== undefined) ?? {}, "data-ds-appid");
    const ratingNode = find(block, node => node.nodeName === "span" && classes(node).some(name => Object.hasOwn(curatorRatings, name)));
    const rating = ratingNode && curatorRatings[classes(ratingNode).find(name => Object.hasOwn(curatorRatings, name))];
    const dateNode = find(block, node => classes(node).includes("curator_review_date"));
    const textNode = find(block, node => classes(node).includes("recommendation_desc"));
    if (!/^\d+$/.test(appId ?? "") || !rating) return [];
    return [{appId, rating, reviewedOn: dateNode ? parseReviewDate(reviewText(dateNode), now) : null, text: textNode ? reviewText(textNode) : ""}];
  });
}

/**
 * Steam hides games for adults from visitors who have not confirmed their age; the request carries the same
 * age confirmation a browser keeps after the store's age check.
 */
const ageConfirmed = {Cookie: "birthtime=0; lastagecheckage=1-January-1970; wants_mature_content=1"};

/** All reviews of the curator, page by page; fails unless every page arrives. */
export async function fetchCuratorReviews({fetcher = fetch, pageSize = 100, now = new Date()} = {}) {
  const reviews = [];
  let total = Infinity;
  for (let start = 0; start < total; start += pageSize) {
    const response = await fetcher(curatorPageUrl(start, pageSize), {
      headers: {Accept: "application/json", ...ageConfirmed}, signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) throw Object.assign(new Error(`HTTP ${response.status}`), {status: response.status});
    const page = await response.json();
    if (page?.success !== 1 || typeof page.results_html !== "string" || !Number.isInteger(page.total_count))
      throw new Error("Steam повернув неочікувану відповідь для списку куратора.");
    total = page.total_count;
    const found = parseCuratorReviews(page.results_html, now);
    if (!found.length && start < total) throw new Error(`Порожня сторінка списку куратора (з ${start}).`);
    reviews.push(...found);
  }
  return {total, reviews};
}

/** Snapshot entries for catalog games only: game ID → the curator's review of its Steam app. */
export function curatorSnapshot(games, {total, reviews}, checkedAt) {
  const byApp = new Map(reviews.map(review => [review.appId, review]));
  const entries = {};
  for (const game of games) {
    const appId = game.steam?.appId == null ? null : String(game.steam.appId);
    const review = appId && byApp.get(appId);
    if (review) entries[game.id] = {...review, sourceUrl: curatorReviewUrl(appId)};
  }
  return {schemaVersion: 1, curator, checkedAt, totalReviews: total, entries};
}

export const curatorSnapshotSchema = z.strictObject({
  schemaVersion: z.literal(1),
  curator: z.strictObject({id: z.literal(curator.id), name: z.string().min(1), url: z.httpUrl()}),
  checkedAt: z.iso.datetime().nullable(),
  totalReviews: z.int().nonnegative(),
  entries: z.record(z.string().min(1), z.strictObject({
    appId: z.string().regex(/^\d+$/),
    rating: z.enum(Object.values(curatorRatings)),
    reviewedOn: z.iso.date().nullable(),
    text: z.string().max(8000),
    sourceUrl: z.httpUrl(),
  })),
});
