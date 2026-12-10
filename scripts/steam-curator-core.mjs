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

/** Review types in the data of a game's store page (`recommendation_state`). */
export const recommendationStates = {0: "recommended", 1: "not_recommended", 2: "informational"};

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
    return [{appId, rating, reviewedOn: dateNode ? parseReviewDate(reviewText(dateNode), now) : null, text: textNode ? reviewText(textNode) : "", via: "list"}];
  });
}

const reviewLines = text => String(text ?? "").split(/\r?\n/).map(line => line.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n");

/**
 * The curator's review on a game's store page opened with ?curator_clanid=: Steam keeps it as JSON in
 * <div data-featuretarget="referring-curator-review" data-props="…">. Null when the page has no review of this curator.
 */
export function parseStorePageReview(html, appId) {
  const block = find(parseFragment(String(html ?? "")), node => attr(node, "data-featuretarget") === "referring-curator-review");
  if (!block) return null;
  let review;
  try { review = JSON.parse(attr(block, "data-props") ?? "")?.recommendation; } catch { return null; }
  const rating = recommendationStates[review?.recommendation_state];
  if (!review || String(review.clanid) !== curator.id || String(review.appid) !== String(appId) || !rating) return null;
  const time = Number(review.time_recommended);
  const link = URL.parse(String(review.link_url ?? ""));
  return {
    appId: String(appId), rating,
    reviewedOn: Number.isFinite(time) && time > 0 ? new Date(time * 1000).toISOString().slice(0, 10) : null,
    text: reviewLines(review.blurb),
    ...(link && ["http:", "https:"].includes(link.protocol) && !link.username && !link.password ? {reviewUrl: link.href} : {}),
    via: "page",
  };
}

/** A Steam login cookie value: letters, digits and the separators Steam uses, nothing that could break a header. */
export const validSteamSession = value => /^[A-Za-z0-9%._|-]{20,4096}$/.test(String(value ?? ""));

/**
 * The curator's review from a game's store page, as the signed-in user sees it. Steam shows games for adults
 * only to signed-in users who allow such content, and leaves them out of the curator's list.
 */
/** Cookies the store sets while redirecting (a browser keeps them for the next request). */
function keepSetCookies(jar, response) {
  const lines = response.headers.getSetCookie?.() ?? [];
  for (const line of lines) {
    const [pair, ...attributes] = line.split(";");
    const index = pair.indexOf("=");
    if (index < 1) continue;
    const name = pair.slice(0, index).trim();
    const value = pair.slice(index + 1).trim();
    const domain = attributes.map(item => item.trim()).find(item => /^domain=/i.test(item))?.slice(7).replace(/^\./, "").toLowerCase();
    if (domain && !"store.steampowered.com".endsWith(domain)) continue;
    if (!/^[\w.-]+$/.test(name) || /[;\r\n]/.test(value)) continue;
    const expired = attributes.some(item => /^\s*max-age=0\s*$/i.test(item)) || value === "deleted";
    if (expired) jar.delete(name);
    else jar.set(name, value);
  }
}

/** Answers of Steam that mean «try again later»: too many requests, or a server or gateway that failed. */
const transientStatuses = new Set([429, 500, 502, 503, 504]);

/**
 * A fetcher that tries again when Steam fails for a while (a status above, a dropped connection or a timeout):
 * up to `delays.length` more times, waiting longer each time. Each try gets a fresh timeout.
 */
export function retrying(fetcher, {delays = [5000, 15000, 45000], timeout = 20000, sleep = ms => new Promise(done => setTimeout(done, ms)), onRetry = () => {}} = {}) {
  return async (url, options = {}) => {
    for (let attempt = 0; ; attempt++) {
      const tryOptions = attempt ? {...options, signal: AbortSignal.timeout(timeout)} : options;
      let reason;
      try {
        const response = await fetcher(url, tryOptions);
        if (!transientStatuses.has(response.status) || attempt >= delays.length) return response;
        reason = `HTTP ${response.status}`;
      } catch (error) {
        if (attempt >= delays.length) throw error;
        reason = error.name === "TimeoutError" ? "немає відповіді" : error.message;
      }
      onRetry(url, reason, delays[attempt], attempt + 1);
      await sleep(delays[attempt]);
    }
  };
}

export async function fetchStorePageReview(appId, {session, fetcher = fetch}) {
  if (!validSteamSession(session)) throw new Error("STEAM_LOGIN_SECURE має неправильний формат.");
  const sessionProblem = message => Object.assign(new Error(message), {session: true});
  const jar = new Map([["steamLoginSecure", session], ...ageConfirmed.Cookie.split("; ").map(item => item.split("="))]);
  let url = new URL(curatorReviewUrl(appId));
  const visited = [];
  for (let hops = 0; ; hops++) {
    visited.push(url.pathname + url.search);
    const response = await fetcher(url, {
      headers: {Accept: "text/html", Cookie: [...jar].map(([name, value]) => `${name}=${value}`).join("; ")},
      redirect: "manual", signal: AbortSignal.timeout(20000),
    });
    keepSetCookies(jar, response);
    if (response.status >= 300 && response.status < 400) {
      const next = URL.parse(response.headers.get("location") ?? "", url);
      if (!next) throw new Error(`Steam перенаправив без адреси (HTTP ${response.status}).`);
      // The store adds the game's name to the address: /app/<id>/ → /app/<id>/<Name>/. Follow it.
      if (next.origin === "https://store.steampowered.com" && next.pathname.match(/^\/app\/(\d+)(?:\/|$)/)?.[1] === String(appId)) {
        if (hops >= 5) {
          // Paths and cookie names only: the values may carry the login.
          throw new Error(`Steam перенаправляє сторінку гри по колу: ${[...visited, next.pathname + next.search].join(" → ")}.` +
            ` Cookie, які ставив Steam: ${[...jar.keys()].filter(name => !["steamLoginSecure", "birthtime", "lastagecheckage", "wants_mature_content"].includes(name)).join(", ") || "немає"}.`);
        }
        url = next;
        continue;
      }
      if (/^\/(agecheck|login)\b/.test(next.pathname) || next.hostname !== "store.steampowered.com")
        throw sessionProblem(`Steam перенаправив на ${next.hostname}${next.pathname}: вхід не впізнано або не дозволено вміст для дорослих. Онови STEAM_LOGIN_SECURE.`);
      // A removed or hidden app leads elsewhere in the store (usually its main page): no review to read.
      return null;
    }
    if (!response.ok) throw Object.assign(new Error(`HTTP ${response.status}`), {status: response.status});
    const html = await response.text();
    if (/g_steamID\s*=\s*false/.test(html)) throw sessionProblem("Steam не впізнав вхід: онови STEAM_LOGIN_SECURE.");
    return parseStorePageReview(html, appId);
  }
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
  const byApp = new Map();
  for (const review of reviews) if (!byApp.has(review.appId)) byApp.set(review.appId, review);
  const entries = {};
  for (const game of games) {
    const appId = game.steam?.appId == null ? null : String(game.steam.appId);
    const review = appId && byApp.get(appId);
    if (review) entries[game.id] = {...review, sourceUrl: curatorReviewUrl(appId), via: review.via ?? "list"};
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
    // The full review, when the curator links one (often a Telegram post).
    reviewUrl: z.httpUrl().optional(),
    // "list": the curator's public list; "page": the game's store page seen by a signed-in user (games for adults).
    via: z.enum(["list", "page"]),
  })),
});
