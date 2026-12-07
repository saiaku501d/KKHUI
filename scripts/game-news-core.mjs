// News of catalog games from their developers: Steam announcements and itch.io devlogs. A game page shows the
// latest few, with the start of the text and a link to the original. Kept in data/external/game-news.json.

/** How many news items of each source a game keeps. */
export const newsPerSource = 5;
const excerptLength = 280;

const entities = {amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'"};
const decode = text => text.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (all, code) => code[0] === "#"
  ? String.fromCodePoint(code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : Number(code.slice(1)))
  : entities[code.toLowerCase()] ?? all);

/** Plain text of a Steam announcement (BBCode) or an itch.io devlog (HTML): no images, links kept as their text. */
export function newsText(body) {
  return decode(String(body ?? "")
    .replace(/\[img[^\]]*\][\s\S]*?\[\/img\]|\[previewyoutube[^\]]*\][\s\S]*?\[\/previewyoutube\]|\{STEAM_CLAN_IMAGE\}\S*/gi, " ")
    .replace(/\[\*\]/g, "\n• ")
    .replace(/\[\/?(p|h\d|list|olist|quote|code|table|tr)\]/gi, "\n")
    .replace(/\[\/?[a-z]+(=[^\]]*)?\]/gi, "")
    .replace(/<(br|\/p|\/h\d|\/li|\/div)\s*\/?>/gi, "\n")
    .replace(/<li[^>]*>/gi, "\n• ")
    .replace(/<[^>]+>/g, "")
    // Separator rules such as «-----» or «=====».
    .replace(/([-=_*~.·•])\1{3,}/g, " "))
    .split("\n").map(line => line.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n");
}

/** The start of a text for a card: whole words, at most `length` characters, with «…» when cut. */
export function excerpt(text, length = excerptLength) {
  const flat = text.replace(/\n+/g, " ").trim();
  if (flat.length <= length) return flat;
  const cut = flat.slice(0, length);
  // Cut at the last whole word; when the limit falls right after a word, that word stays.
  const end = /\s/.test(flat[length]) ? length : Math.max(cut.lastIndexOf(" "), length * 0.6);
  return `${cut.slice(0, end).replace(/[\s,.;:–-]+$/, "")}…`;
}

/** A version named in a title: «Update 0.7.2», «v1.3», «Patch 2.1.0a», «Версія 1.0». Dates and episodes are not versions. */
export function versionOf(title) {
  const match = /(?:^|[\s([«"'])(?:v|ver\.?|version|update|patch|build|hotfix|версія|оновлення)\s*\.?\s*(\d+(?:\.\d+){1,3}[a-z]?)\b/i.exec(String(title ?? ""))
    ?? /\bv(\d+(?:\.\d+){1,3}[a-z]?)\b/i.exec(String(title ?? ""));
  return match?.[1] ?? null;
}

/** Steam announcements of an app, newest first. Items Steam marks as adult-only keep no title or text. */
export async function fetchSteamNews(appId, {fetcher = fetch, count = newsPerSource} = {}) {
  const url = new URL("https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/");
  for (const [key, value] of Object.entries({appid: appId, count, maxlength: 0, feeds: "steam_community_announcements"}))
    url.searchParams.set(key, String(value));
  const response = await fetcher(url, {headers: {Accept: "application/json"}, signal: AbortSignal.timeout(20000)});
  if (!response.ok) throw Object.assign(new Error(`HTTP ${response.status}`), {status: response.status});
  const items = (await response.json())?.appnews?.newsitems;
  if (!Array.isArray(items)) throw new Error("Steam повернув неочікувану відповідь.");
  return items.map(item => {
    const adult = (item.tags ?? []).includes("adult_only_content");
    const title = String(item.title ?? "").trim();
    return {
      title: adult ? null : title,
      version: versionOf(title),
      date: new Date(Number(item.date) * 1000).toISOString().slice(0, 10),
      url: `https://store.steampowered.com/news/app/${appId}/view/${item.gid}`,
      excerpt: adult ? null : excerpt(newsText(item.contents)) || null,
      ...(adult ? {adult: true} : {}),
    };
  }).sort((a, b) => b.date.localeCompare(a.date)).slice(0, count);
}

/** The devlog feed of a game page on itch.io: https://dev.itch.io/game → https://dev.itch.io/game/devlog.rss */
export const itchDevlogFeed = pageUrl => `${pageUrl.replace(/\/+$/, "")}/devlog.rss`;

/** Devlog posts from an itch.io RSS feed, newest first. */
export function parseItchDevlog(xml, count = newsPerSource) {
  const field = (item, tag) => {
    const value = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, "i").exec(item)?.[1] ?? "";
    return value.replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, "$1").trim();
  };
  return [...String(xml ?? "").matchAll(/<item>([\s\S]*?)<\/item>/gi)].map(([, item]) => {
    const title = decode(field(item, "title"));
    const date = new Date(field(item, "pubDate"));
    const url = field(item, "link");
    if (!title || Number.isNaN(date.getTime()) || !/^https:\/\/[a-z0-9-]+\.itch\.io\//i.test(url)) return null;
    return {title, version: versionOf(title), date: date.toISOString().slice(0, 10), url,
      excerpt: excerpt(newsText(decode(field(item, "description")))) || null};
  }).filter(Boolean).sort((a, b) => b.date.localeCompare(a.date)).slice(0, count);
}

export const emptyNewsSnapshot = () => ({schemaVersion: 1, entries: {}});
