// Developers of a game as its sources name them: Steam (developers and publishers from the snapshot of
// npm run sync:steam) and itch.io (the account a game page belongs to, with the authors read by
// npm run sync:itch-descriptions). The editor of a game shows them next to the catalog's developers:
// a found developer is linked with one click, a missing one is created from a prefilled form.
// Nothing is created or linked automatically: names on stores differ from the catalog's in small ways,
// and a wrong match would quietly merge two developers.
import {parseFragment} from "parse5";
import {validItchPageUrl} from "./itch-cover-lib.mjs";

/** A name compared without case, spaces, punctuation and the «&»/«and» difference. */
export function developerNameKey(name) {
  return String(name ?? "").normalize("NFKC").toLocaleLowerCase("uk-UA")
    .replace(/&/g, " and ").replace(/[^\p{L}\p{N}]+/gu, "");
}

/** The itch.io account a page or profile URL belongs to, as https://name.itch.io; null for other addresses. */
export function itchProfileOf(url) {
  const page = URL.parse(String(url ?? ""));
  if (!page || !/^https?:$/.test(page.protocol)) return null;
  const host = page.hostname.toLowerCase();
  // The same account rules as a game page: any page path stands in for the profile here.
  return validItchPageUrl(`https://${host}/game`) ? `https://${host}` : null;
}

const itchAccount = profile => profile.slice("https://".length, -".itch.io".length);

/**
 * The developers a game's sources name, merged by name and itch.io account.
 * steamEntry: the game's entry in data/external/steam.json (only when its AppID is the game's);
 * itchEntries: the game's entries in data/external/itch-descriptions.json, by link id.
 * Each candidate: {name, nameKnown, profileUrl?, sources: [{platform: "steam"|"itch", role, url?}]}.
 */
export function developerCandidates(game, {steamEntry, itchEntries} = {}) {
  const candidates = [];
  const add = ({name, nameKnown = true, profileUrl, source}) => {
    const key = developerNameKey(name);
    if (!key) return;
    const same = candidates.find(item => (profileUrl && item.profileUrl === profileUrl) ||
      developerNameKey(item.name) === key);
    if (!same) {
      candidates.push({name, nameKnown, ...(profileUrl ? {profileUrl} : {}), sources: [source]});
      return;
    }
    // A name read from a page is better than one guessed from an itch.io address.
    if (nameKnown && !same.nameKnown) Object.assign(same, {name, nameKnown});
    if (profileUrl && !same.profileUrl) same.profileUrl = profileUrl;
    if (!same.sources.some(item => item.platform === source.platform && item.role === source.role)) same.sources.push(source);
  };

  const steam = String(steamEntry?.appId ?? "") === String(game.steam?.appId ?? "-") ? steamEntry?.data : null;
  for (const role of ["developers", "publishers"]) {
    for (const name of Array.isArray(steam?.[role]) ? steam[role] : []) {
      if (typeof name === "string" && name.trim()) {
        add({name: name.trim(), source: {platform: "steam", role: role === "developers" ? "developer" : "publisher"}});
      }
    }
  }

  for (const link of (game.links ?? []).filter(item => item.platform === "itch")) {
    const authors = itchEntries?.[link.id]?.authors;
    for (const author of Array.isArray(authors) ? authors : []) {
      const profileUrl = itchProfileOf(author?.url);
      if (typeof author?.name === "string" && author.name.trim() && profileUrl) {
        add({name: author.name.trim(), profileUrl, source: {platform: "itch", role: "author", url: link.url}});
      }
    }
    // The page's own account, also before the page was read: its address names it.
    const profileUrl = validItchPageUrl(link.url) ? itchProfileOf(link.url) : null;
    if (profileUrl) {
      add({name: itchAccount(profileUrl), nameKnown: false, profileUrl, source: {platform: "itch", role: "account", url: link.url}});
    }
  }
  return candidates;
}

/**
 * The catalog developer a candidate is: by its itch.io account among the developer's links, then by name or an
 * alternative name. null when nothing matches.
 */
export function matchDeveloper(candidate, developers) {
  if (candidate.profileUrl) {
    const byLink = developers.find(dev => (dev.links ?? []).some(link => itchProfileOf(link.url) === candidate.profileUrl));
    if (byLink) return {developer: byLink, by: "link"};
  }
  const key = developerNameKey(candidate.name);
  const byName = developers.find(dev => developerNameKey(dev.name) === key);
  if (byName) return {developer: byName, by: "name"};
  const byAlias = developers.find(dev => (dev.aliases ?? []).some(alias => developerNameKey(alias.name) === key));
  return byAlias ? {developer: byAlias, by: "alias"} : null;
}

const children = node => node.childNodes ?? [];
const textOf = node => node.nodeName === "#text" ? node.value : children(node).map(textOf).join("");
const attr = (node, name) => node.attrs?.find(item => item.name === name)?.value;

function each(node, visit) {
  visit(node);
  for (const child of children(node)) each(child, visit);
}

/**
 * The authors in the «More information» table of an itch.io game page: [{name, url}] with profile addresses.
 * The table rows are «Author» or «Authors»; links outside itch.io are left out.
 */
export function parseItchAuthors(html) {
  const authors = [];
  each(parseFragment(String(html ?? "")), node => {
    if (node.nodeName !== "tr") return;
    const cells = children(node).filter(child => child.nodeName === "td");
    if (cells.length < 2 || !/^authors?$/i.test(textOf(cells[0]).trim())) return;
    each(cells[1], link => {
      if (link.nodeName !== "a") return;
      const url = itchProfileOf(attr(link, "href"));
      const name = textOf(link).replace(/\s+/g, " ").trim();
      if (url && name && !authors.some(item => item.url === url)) authors.push({name: name.slice(0, 300), url});
    });
  });
  return authors;
}

/** The address of the new-developer form prefilled from a candidate, remembering the game to come back to. */
export function newDeveloperHref(candidate, gameId) {
  const query = new URLSearchParams();
  query.set("name", candidate.name);
  if (candidate.profileUrl) query.set("link", `${candidate.profileUrl}/`);
  if (gameId) query.set("game", gameId);
  return `/developer-editor/new?${query}`;
}
