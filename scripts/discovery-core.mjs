// Finding new games (npm run discover:games): the catalog developers' itch.io profiles and Steam pages, and the Steam
// bundles of the catalog's games (through «Ігровий пристанок», which also says which games are for adults and which
// look Ukrainian). Games the catalog has and those already looked at are left out; new games for adults with a sign
// of Ukrainian origin go to the review queue as «Можлива нова гра». The register of what was looked at (data/discovery/seen.json) keeps only addresses
// and decisions, not the games' data: a rejected game does not come back, a game without signs of adult content is
// looked at again after a while.
import {parseFragment} from "parse5";
import {activeLinks} from "./link-status.mjs";

export const seenPath = "data/discovery/seen.json";
export const inboxType = "discovered_game";
/** A game without signs of adult content is looked at again after this many days: the signs are often added later. */
export const recheckDays = 30;

const attr = (node, name) => node.attrs?.find(item => item.name === name)?.value;
const classes = node => (attr(node, "class") ?? "").split(/\s+/).filter(Boolean);
function findAll(node, test, found = []) {
  if (test(node)) found.push(node);
  for (const child of node.childNodes ?? []) findAll(child, test, found);
  return found;
}
const text = node => {
  if (!node) return "";
  if (node.nodeName === "#text") return node.value;
  return (node.childNodes ?? []).map(text).join("");
};
const clean = value => String(value ?? "").replace(/\s+/g, " ").trim();

// ── Keys: one address of a game in one form, so that the catalog, the register and a source agree. ─────────────

/** «steam:123» for a Steam app page, «itch:autor.itch.io/hra» for an itch.io game page; null for anything else. */
export function gameKey(url) {
  const page = URL.parse(String(url ?? ""));
  if (!page) return null;
  const host = page.hostname.toLowerCase();
  const steam = host === "store.steampowered.com" && page.pathname.match(/^\/app\/(\d+)(?:\/|$)/)?.[1];
  if (steam) return `steam:${steam}`;
  const slug = /^[a-z0-9-]+\.itch\.io$/.test(host) && host !== "www.itch.io" && page.pathname.match(/^\/([a-z0-9][a-z0-9_-]*)\/?$/i)?.[1];
  return slug ? `itch:${host}/${slug.toLowerCase()}` : null;
}

/** Keys of the games the catalog has: their Steam apps and itch.io pages, working or not. */
export function catalogKeys(games) {
  const keys = new Set();
  for (const game of games) {
    if (game.steam?.appId != null) keys.add(`steam:${game.steam.appId}`);
    for (const link of game.links ?? []) {
      const key = gameKey(link.url);
      if (key) keys.add(key);
    }
  }
  return keys;
}

// ── Where a developer's games are listed. ───────────────────────────────────────────────────────────────────────

/**
 * The pages of each developer that list its games: an itch.io profile, a Steam creator page (developer, publisher or
 * a curator page of the developer) or a Steam search by its name.
 */
export function developerSources(developers) {
  const sources = [];
  for (const developer of developers) {
    for (const link of activeLinks(developer.links ?? []).filter(item => item.public !== false)) {
      const page = URL.parse(link.url);
      if (!page) continue;
      const host = page.hostname.toLowerCase();
      const base = {developerId: developer.id, developerName: developer.name, url: link.url};
      if (/^[a-z0-9-]+\.itch\.io$/.test(host) && host !== "www.itch.io" && /^\/?$/.test(page.pathname)) {
        sources.push({...base, kind: "itch", list: `https://${host}/`});
        continue;
      }
      if (host !== "store.steampowered.com") continue;
      const creator = page.pathname.match(/^\/(developer|publisher)\/([^/]+)/);
      const curator = page.pathname.match(/^\/curator\/(\d+)/);
      if (creator) sources.push({...base, kind: "steam", list: `https://store.steampowered.com/${creator[1]}/${creator[2]}/ajaxgetfilteredrecommendations/`});
      else if (curator) sources.push({...base, kind: "steam", list: `https://store.steampowered.com/curator/${curator[1]}/ajaxgetfilteredrecommendations/`});
      else if (page.pathname.startsWith("/search")) {
        const name = page.searchParams.get("developer") ?? page.searchParams.get("publisher");
        const role = page.searchParams.has("developer") ? "developer" : "publisher";
        if (name) sources.push({...base, kind: "steam", list: "https://store.steampowered.com/search/results/", search: {[role]: name}});
      }
    }
  }
  return sources;
}

const nameKey = value => clean(value).toLocaleLowerCase("en");

/**
 * Steam searches by developer name for developers without a Steam page among their links: the names Steam gives the
 * catalog's games (data/external/steam.json) that are the developer's name or one of its other names.
 */
export function steamNameSources(developers, games, steamSnapshot, existing = []) {
  const covered = new Set(existing.filter(source => source.kind === "steam").map(source => source.developerId));
  const sources = [];
  for (const developer of developers) {
    if (covered.has(developer.id)) continue;
    const names = new Set([developer.name, ...(developer.aliases ?? []).map(alias => alias.name ?? alias)].map(nameKey));
    const steamNames = new Set();
    for (const game of games.filter(item => (item.developerIds ?? []).includes(developer.id))) {
      const entry = steamSnapshot?.entries?.[game.id];
      for (const name of entry?.data?.developers ?? []) if (names.has(nameKey(name))) steamNames.add(clean(name));
    }
    for (const name of steamNames) {
      sources.push({developerId: developer.id, developerName: developer.name, kind: "steam",
        url: `https://store.steampowered.com/search/?developer=${encodeURIComponent(name)}`,
        list: "https://store.steampowered.com/search/results/", search: {developer: name}});
    }
  }
  return sources;
}

/** The address of one page of a Steam list: a creator's or curator's recommendations, or a search. */
export function steamListUrl(source, start, count = 50) {
  const url = new URL(source.list);
  const params = source.search
    ? {query: "", start, count, infinite: 1, ...source.search}
    : {query: "", start, count, tagids: "", sort: "newreleases", types: 0};
  for (const [name, value] of Object.entries(params)) url.searchParams.set(name, String(value));
  return url;
}

/** App IDs in a page of a Steam list (its results_html); a bundle's ID list counts each app. */
export function parseSteamList(html) {
  const ids = [];
  for (const match of String(html ?? "").matchAll(/data-ds-appid="([\d,]+)"/g)) for (const id of match[1].split(",")) ids.push(id);
  return [...new Set(ids)];
}

/** Games on an itch.io profile page: address, title and itch's game ID. */
export function parseItchProfile(html) {
  const root = parseFragment(String(html ?? ""));
  const games = [];
  for (const cell of findAll(root, node => classes(node).includes("game_cell") && attr(node, "data-game_id"))) {
    const link = findAll(cell, node => node.nodeName === "a" && classes(node).includes("title"))[0]
      ?? findAll(cell, node => node.nodeName === "a" && classes(node).includes("game_link"))[0];
    const url = link && attr(link, "href");
    if (!gameKey(url)) continue;
    games.push({key: gameKey(url), url, title: clean(text(link)) || null});
  }
  return games;
}

// ── Signs of adult content. ─────────────────────────────────────────────────────────────────────────────────────

const adultTags = new Set(["adult", "erotic", "nsfw", "hentai", "sexual content", "porn", "nudity", "18+", "lewd", "eroge", "adult content"]);

/** What an itch.io game page says: itch's age gate (the developer marked the game as adult), the tags, the languages. */
export function parseItchGame(html) {
  const source = String(html ?? "");
  const root = parseFragment(source);
  const row = name => {
    const cell = findAll(root, node => node.nodeName === "td" && clean(text(node)) === name)[0];
    const value = cell?.parentNode?.childNodes?.filter(node => node.nodeName === "td")[1];
    return value ? findAll(value, node => node.nodeName === "a").map(node => clean(text(node))).filter(Boolean) : [];
  };
  const title = clean(text(findAll(root, node => node.nodeName === "h1" && classes(node).includes("game_title"))[0])) || null;
  const tags = row("Tags");
  const languages = row("Languages");
  const ageGate = /content_warning_widget/.test(source);
  const tagged = tags.filter(tag => adultTags.has(tag.toLowerCase()));
  return {title, tags, languages, signs: [...(ageGate ? ["позначка 18+ на itch.io"] : []), ...(tagged.length ? [`теги: ${tagged.join(", ")}`] : [])]};
}

/** Steam's content descriptors of the game's page: 1 some nudity or sexual content, 3 adult only, 4 frequent nudity. */
const steamDescriptors = {1: "трохи оголеності чи сексуального вмісту", 3: "сексуальний вміст лише для дорослих", 4: "часта оголеність чи сексуальний вміст"};

/** What Steam's app details say: only games, their name, developers, signs of adult content, Ukrainian. */
export function parseSteamApp(data) {
  if (!data || typeof data !== "object") return null;
  const ids = (data.content_descriptors?.ids ?? []).map(Number);
  return {
    type: String(data.type ?? ""),
    title: clean(data.name) || null,
    developers: Array.isArray(data.developers) ? data.developers.map(clean) : [],
    ukrainian: /ukrainian/i.test(String(data.supported_languages ?? "")),
    signs: ids.filter(id => Object.hasOwn(steamDescriptors, id)).map(id => `Steam: ${steamDescriptors[id]}`),
  };
}

// ── «Ігровий пристанок»: whether a game is for adults and looks Ukrainian, and the Steam bundles it is in. ───────

/** The Steam curator «Українські ігри»: its review marks a Ukrainian game. */
export const ukrainianGamesCurator = 43011665;
const flagSet = value => new Set(String(value ?? "").split(",").map(item => item.trim()).filter(Boolean));

/** The catalog's developers by every name of theirs, for the names Steam gives a game. */
export function developerNames(developers) {
  const names = new Map();
  for (const developer of developers) {
    for (const name of [developer.name, ...(developer.aliases ?? []).map(alias => alias.name ?? alias)]) if (name) names.set(nameKey(name), developer);
  }
  return names;
}

/**
 * What «Ігровий пристанок» says about a Steam app: its type and name, Steam's «adult only» mark, signs of Ukrainian
 * origin (a developer the catalog has, КУЛІ, the curator «Українські ігри», a Ukrainian game sold in the Russian
 * region, a developer with Ukrainian games) and the bundles it is in. Null when it does not know the app.
 */
export function prystanokApp(answer, names = new Map()) {
  const steam = answer?.SteamGame;
  if (!steam) return null;
  const developers = (steam.Metadata?.Developers ?? []).map(clean).filter(Boolean);
  const known = [...new Map(developers.map(name => names.get(nameKey(name))).filter(Boolean).map(item => [item.id, item])).values()];
  const reviews = answer.SteamCuratorReviews ?? answer.CuratorReviews ?? [];
  const ukrainianVendors = (steam.Vendors ?? []).filter(vendor => developers.some(name => nameKey(name) === nameKey(vendor.Name))
    && (vendor.UkrainianGamesDeveloped ?? 0) + (vendor.UkrainianGamesPublished ?? 0) > 0);
  const origin = [
    ...(known.length ? [`розробник уже в каталозі (${known.map(item => item.name).join(", ")})`] : []),
    ...(answer.KuliGame?.Origin === "Ukrainian" ? ["КУЛІ: українська гра"] : []),
    ...(reviews.some(review => Number(review.CuratorId) === ukrainianGamesCurator) ? ["відгук куратора «Українські ігри»"] : []),
    ...((answer.SteamBloodyGame ?? answer.BloodyGame) ? ["«Ігровий пристанок»: українська гра (продається в рос. регіоні)"] : []),
    ...(ukrainianVendors.length ? [`«Ігровий пристанок»: у розробника є українські ігри (${ukrainianVendors.map(vendor => `${clean(vendor.Name)} — ${vendor.UkrainianGamesDeveloped + vendor.UkrainianGamesPublished}`).join(", ")})`] : []),
  ];
  const localization = flagSet(steam.Localization);
  return {
    type: String(steam.Type ?? ""), title: clean(steam.Name) || null, developers, developerId: known[0]?.id ?? null, origin,
    signs: flagSet(steam.Descriptor).has("AdultOnly") ? ["Steam: лише для дорослих"] : [],
    ukrainian: localization.has("Text") || localization.has("Audio"),
    bundles: (steam.Bundles ?? []).map(bundle => ({id: bundle.Id, name: clean(bundle.Name), appIds: (bundle.IncludedAppIds ?? []).map(String)})),
  };
}

/** Apps of the Steam bundles of the catalog's games that the catalog does not have: app ID → where it was found. */
export function bundleSeeds(answers, games, known) {
  const seeds = new Map();
  for (const game of games) {
    const appId = game.steam?.appId == null ? null : String(game.steam.appId);
    const app = appId ? prystanokApp(answers.get(appId)) : null;
    for (const bundle of app?.bundles ?? []) {
      for (const id of bundle.appIds) {
        if (known.has(`steam:${id}`) || seeds.has(id)) continue;
        seeds.set(id, `комплект Steam «${bundle.name}» разом із «${game.title || game.originalTitle}» — https://store.steampowered.com/bundle/${bundle.id}/`);
      }
    }
  }
  return seeds;
}

// ── The register and the queue. ─────────────────────────────────────────────────────────────────────────────────

/** Whether a game of a source is to be looked at now: new, or without signs of adult content long enough ago. */
export function dueForCheck(entry, now = new Date()) {
  if (!entry) return true;
  if (entry.decision || entry.candidate || entry.skip) return false;
  return Date.parse(entry.checkedAt) + recheckDays * 86400000 <= now.getTime();
}

/**
 * The register's entry of a looked-at game. A candidate has signs of adult content (signs) and of Ukrainian origin
 * (origin: a developer the catalog has counts); candidates keep their date of being found.
 */
export function seenEntry(previous, {url, title, developerId, developers, via, signs = [], origin = [], ukrainian, skip}, checkedAt) {
  const candidate = !skip && signs.length > 0 && origin.length > 0;
  return {
    url, title, ...(developerId ? {developerId} : {}), ...(developers?.length ? {developers} : {}), ...(via ? {via} : {}), checkedAt,
    // Not a game (a soundtrack, a demo, a DLC, a program): not looked at again.
    ...(skip ? {skip} : {}),
    ...(candidate ? {candidate: true, signs, origin, foundAt: previous?.foundAt ?? checkedAt.slice(0, 10)} : {}),
    ...(ukrainian ? {ukrainian: true} : {}),
    ...(previous?.decision ? {decision: previous.decision} : {}),
  };
}

/** A title without what tells versions and builds apart: «Call of Beyond 0.8» and «Call Of Beyond v0.7 demo» agree. */
export function titleStem(title) {
  return clean(title).toLocaleLowerCase("en")
    .replace(/\b(v(er(sion)?)?\.?\s*)?\d+(\.\d+)+[a-z]?\b/g, " ")
    .replace(/\b(demo|alpha|beta|public build|patreon build|early access|build|update|release)\b/g, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

/**
 * A game of the same developer the found page is likely another page of (a separate page per version is common on
 * itch.io): the same title once versions and builds are left out.
 */
export function relatedGame(title, developerId, games) {
  const stem = titleStem(title);
  if (!stem) return null;
  return games.find(game => (game.developerIds ?? []).includes(developerId)
    && [game.title, game.originalTitle].some(name => name && titleStem(name) === stem)) ?? null;
}

/** Which of two entries of the same game to keep: a decision, then a candidate, then the later check. */
function betterEntry(a, b) {
  if (!a) return b;
  if (!b) return a;
  if (Boolean(a.decision) !== Boolean(b.decision)) return a.decision ? a : b;
  if (Boolean(a.candidate) !== Boolean(b.candidate)) return a.candidate ? a : b;
  return String(a.checkedAt ?? "") >= String(b.checkedAt ?? "") ? a : b;
}

/**
 * The register as text: a version git left with conflict markers (the register changed on two computers, or a local
 * run and a pull met) is merged entry by entry instead of failing. Returns {register, merged}.
 */
export function readRegister(text) {
  const source = String(text ?? "");
  if (!/^<{7}( |$)/m.test(source)) return {register: JSON.parse(source), merged: false};
  const sides = [[], []];
  let state = "both";
  for (const line of source.split(/\r?\n/)) {
    if (/^<{7}( |$)/.test(line)) state = "ours";
    else if (/^\|{7}( |$)/.test(line)) state = "base";
    else if (/^={7}$/.test(line)) state = "theirs";
    else if (/^>{7}( |$)/.test(line)) state = "both";
    else if (state === "both") { sides[0].push(line); sides[1].push(line); }
    else if (state === "ours") sides[0].push(line);
    else if (state === "theirs") sides[1].push(line);
  }
  const [ours, theirs] = sides.map(lines => JSON.parse(lines.join("\n")));
  const entries = {};
  for (const key of new Set([...Object.keys(ours.entries ?? {}), ...Object.keys(theirs.entries ?? {})])) {
    entries[key] = betterEntry(ours.entries?.[key], theirs.entries?.[key]);
  }
  return {register: {schemaVersion: 1, entries}, merged: true};
}

/** The ID of a candidate's message in the queue (its item is «community:<this>»). */
export const messageId = key => `discovery:${key}`;

/** The queue's message about a candidate: «Створити гру» opens the form with its address. */
export function discoveryMessage(key, entry, {developerName = null, related = null} = {}) {
  const platform = key.startsWith("steam:") ? "Steam" : "itch.io";
  const relatedName = related ? related.title || related.originalTitle : null;
  return {
    id: messageId(key), type: inboxType, gameId: related?.id ?? null, developerId: entry.developerId ?? null,
    title: related ? `Інша сторінка гри «${relatedName}»? (${platform}): ${entry.title ?? entry.url}`
      : `Можлива нова гра (${platform}): ${entry.title ?? entry.url}`,
    message: [
      developerName ? `Розробник у каталозі: ${developerName}.` : `Розробник: ${entry.developers?.join(", ") || "невідомо"}.`,
      `Ознаки вмісту для дорослих: ${entry.signs.join("; ")}.`,
      `Ознаки українського походження: ${entry.origin.join("; ")}.`,
      ...(entry.ukrainian ? ["У грі є українська мова."] : []),
      ...(entry.via ? [`Звідки: ${entry.via}`] : []),
      related
        ? `Назва збігається з грою каталогу «${relatedName}» — схоже, це інша її сторінка (версія чи збірка). Та сама гра — додай посилання в «Редагувати картку гри»; окрема — «Створити гру з цим посиланням»; не підходить — відхили.`
        : `Підходить — «Створити гру з цим посиланням» (підтвердження, що розробник з України, — як для пропозицій${developerName ? "; розробник уже в каталозі" : ""}); ні — відхили, і гра більше не з'явиться.`,
    ].join("\n"),
    sourceUrls: [entry.url], submittedAt: `${entry.foundAt}T00:00:00.000Z`,
  };
}

/**
 * The editor's decisions on candidates, from the queue's decisions (data/review/queue-decisions.json): a rejected game
 * stays out for good, an accepted one is in the catalog (or soon will be).
 */
export function withDecisions(entries, decisions) {
  const next = {...entries};
  for (const [key, entry] of Object.entries(entries)) {
    const verdict = decisions?.[`community:${messageId(key)}`]?.verdict;
    if (verdict === "rejected" || verdict === "accepted") next[key] = {...entry, decision: verdict};
  }
  return next;
}
