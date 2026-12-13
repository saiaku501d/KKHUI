// Telegram addresses as the catalog reads them: a channel and a post of it. Plain JS without imports: the same rules
// run in the news editor, in the site's Worker (visitors' news) and in the visitors' form.

/** A post address: https://t.me/<channel>/<number> (also t.me/s/…); null for anything else. */
export function parseTelegramPost(value) {
  const url = URL.parse(String(value ?? "").trim());
  if (!url || url.protocol !== "https:" || !["t.me", "telegram.me"].includes(url.hostname) || url.username || url.password) return null;
  const match = /^\/(?:s\/)?([A-Za-z][A-Za-z0-9_]{3,31})\/(\d{1,9})\/?$/.exec(url.pathname);
  return match ? {channel: match[1], post: match[2], url: `https://t.me/${match[1]}/${match[2]}`} : null;
}

/** The channel name of a Telegram link (t.me/<channel>), lower-cased; null when it is not a channel link. */
export function telegramChannelOf(value) {
  const url = URL.parse(String(value ?? "").trim());
  if (!url || !["t.me", "telegram.me"].includes(url.hostname)) return null;
  return /^\/(?:s\/)?([A-Za-z][A-Za-z0-9_]{3,31})(?:\/|$)/.exec(url.pathname)?.[1].toLowerCase() ?? null;
}
