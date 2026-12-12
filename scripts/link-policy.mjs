// Where catalog links may not lead (the link policy in AGENTS.md): file hosts, piracy, forum threads with downloads,
// Russian domains. Plain JS without imports: the same check runs in the materials editor, in the site's Worker
// (visitors' suggestions of links) and in the visitors' form.

/** File hosts and piracy sites. */
const blockedHosts = ["mega.nz", "mega.io", "mediafire.com", "drive.google.com", "docs.google.com", "dropbox.com", "1fichier.com",
  "gofile.io", "pixeldrain.com", "workupload.com", "uploadhaven.com", "anonfiles.com", "krakenfiles.com", "nopy.to",
  "lewdzone.com", "rutracker.org", "thepiratebay.org", "1337x.to", "nyaa.si"];
// Game threads there carry downloads. An unofficial resource may be a thread without them (fan art, discussion):
// the editor checks that.
export const forumWithDownloads = "f95zone.to";

/**
 * Why an address cannot be a link of the catalog; null when it can. `allowForum`: a thread of the forum with
 * downloads may be one (an unofficial resource the editor checks by hand).
 */
export function blockedUrlIssue(value, {allowForum = false} = {}) {
  const url = URL.parse(String(value ?? "").trim());
  if (!url || url.protocol !== "https:" || url.username || url.password) return "Потрібна адреса https без облікових даних.";
  const host = url.hostname.toLowerCase();
  if (/\.(?:ru|su|xn--p1ai)$/.test(host)) return "Російські ресурси не додаються.";
  const blocked = [...blockedHosts, ...(allowForum ? [] : [forumWithDownloads])];
  if (/torrent|crack|leak/.test(host) || blocked.some(item => host === item || host.endsWith(`.${item}`)))
    return "Файлообмінники, теми із завантаженнями, торенти й зламані версії не додаються.";
  return null;
}

/** An address as the catalog compares pages: host without «www.» and case, path without a final slash, the query. */
export function addressKey(value) {
  const url = URL.parse(String(value ?? "").trim());
  return url ? `${url.hostname.toLowerCase().replace(/^www\./, "")}${url.pathname.replace(/\/+$/, "")}${url.search}` : String(value ?? "");
}

/** The Steam AppID in a store address; undefined when it is not one. */
export const steamAppOfUrl = value => /^https:\/\/store\.steampowered\.com\/app\/(\d+)/i.exec(String(value ?? "").trim())?.[1];
