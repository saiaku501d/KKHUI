import { createHash } from 'node:crypto';

export const sha256 = (value) => createHash('sha256').update(value).digest('hex');
export const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (ch) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[ch]));

/** Only public game pages on a creator's itch.io subdomain. */
export function validItchPageUrl(value) {
  if (typeof value !== 'string' || value.length > 2048) return false;
  try {
    const u = new URL(value);
    if (u.protocol !== 'https:' || u.username || u.password || u.port || u.hash) return false;
    if (!u.hostname.endsWith('.itch.io')) return false;
    const sub = u.hostname.slice(0, -'.itch.io'.length);
    if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(sub)) return false;
    if (['www','api','itch','static','img','admin','docs'].includes(sub)) return false;
    // Do not fetch root, API, embeds, search or user pages.
    if (!/^\/[a-zA-Z0-9][a-zA-Z0-9_~.%-]*(?:\/[a-zA-Z0-9_~.%-]+)*\/?$/.test(u.pathname)) return false;
    if (u.search && [...u.searchParams.keys()].some(k => !['ref', 'utm_source', 'utm_medium', 'utm_campaign'].includes(k))) return false;
    return true;
  } catch { return false; }
}

/**
 * Public image assets on the itch.io CDN.
 *
 * Avoid rejecting legitimate og:image links just because the image URL has
 * a harmless revision parameter or a percent-encoded slash in an opaque CDN
 * identifier. Still reject other hosts, unsafe paths, URL redirects and
 * non-image extensions.
 *
 * Returns null on success or a human-readable Ukrainian reason for failure.
 */
export function itchCoverUrlIssue(value) {
  if (typeof value !== 'string' || !value || value.length > 4096) {
    return 'Порожній або надто довгий URL.';
  }
  if (/[\u0000-\u001f\u007f]/.test(value)) {
    return 'URL містить приховані керівні символи.';
  }
  let u;
  try { u = new URL(value); }
  catch { return 'URL не вдалося розібрати.'; }

  if (u.protocol !== 'https:' || u.username || u.password || u.port || u.hash) {
    return 'Потрібен HTTPS без логіна, порту та фрагмента #.';
  }
  if (!['img.itch.zone', 'img.itch.io'].includes(u.hostname)) {
    return `Непідтримуваний домен: ${u.hostname}. Потрібен img.itch.zone.`;
  }
  if (!u.pathname || u.pathname.length > 3500 || u.pathname.includes('//')) {
    return 'Некоректний шлях до зображення.';
  }
  // Percentage encoding is expected in real itch CDN image IDs.
  if (!/^\/[A-Za-z0-9%=_~.+\-/]+$/.test(u.pathname) || /%(?![0-9a-f]{2})/i.test(u.pathname)) {
    return 'Шлях зображення містить некоректні символи.';
  }
  let decoded;
  try { decoded = decodeURIComponent(u.pathname); }
  catch { return 'У шляху зображення некоректне %-кодування.'; }
  if (/[\u0000-\u001f\u007f\\]/.test(decoded) ||
      decoded.split('/').some(segment => segment === '.' || segment === '..')) {
    return 'Небезпечна структура шляху до зображення.';
  }
  if (!/\.(?:png|jpe?g|webp|gif)$/i.test(u.pathname)) {
    return 'Шлях зображення не закінчується на .jpg, .jpeg, .png, .webp або .gif.';
  }

  if (u.search) {
    if (u.search.length > 512) return 'Надто довгі параметри URL.';
    // Only simple cache/version params; never accept an image URL redirect.
    const allowed = new Set(['t', 'v', 'version', 'updated', 'cache', 'cb', '_']);
    for (const [key, data] of u.searchParams) {
      if (!allowed.has(key) || !/^[A-Za-z0-9._~-]{0,80}$/.test(data)) {
        return `Непідтримуваний параметр URL: ${key || '(без назви)'}.`;
      }
    }
  }
  return null;
}

export function validItchCoverUrl(value) {
  return itchCoverUrlIssue(value) === null;
}

function decodeHtml(value) {
  return value.replace(/&(?:amp|quot|apos|lt|gt|#(?:x[0-9a-f]+|[0-9]+));/gi, (entity) => {
    const key = entity.slice(1,-1).toLowerCase();
    const entities = { amp:'&', quot:'"', apos:"'", lt:'<', gt:'>' };
    if (Object.hasOwn(entities, key)) return entities[key];
    const cp = key.startsWith('#x') ? Number.parseInt(key.slice(2),16) : Number.parseInt(key.slice(1),10);
    return Number.isSafeInteger(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : entity;
  });
}

function parseAttributes(tag) {
  const attrs = new Map();
  const rx = /([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g;
  for (const found of tag.matchAll(rx)) {
    attrs.set(found[1].toLowerCase(), decodeHtml(found[2] ?? found[3] ?? found[4]));
  }
  return attrs;
}

/** Returns null if public page metadata lacks a safe itch CDN cover. */
export function extractItchCover(html, pageUrl) {
  if (!validItchPageUrl(pageUrl) || typeof html !== 'string') return null;
  const candidates = [];
  for (const match of html.matchAll(/<meta\b[^>]*>/gi)) {
    const attrs = parseAttributes(match[0]);
    const name = (attrs.get('property') ?? attrs.get('name') ?? '').toLowerCase();
    if (!['og:image','og:image:url','twitter:image','twitter:image:src'].includes(name)) continue;
    const raw = attrs.get('content');
    if (!raw) continue;
    let url;
    try { url = new URL(raw, pageUrl).toString(); } catch { continue; }
    if (validItchCoverUrl(url)) {
      candidates.push({ sourceUrl:url, metadataKey:name });
    }
  }
  for (const key of ['og:image','og:image:url','twitter:image','twitter:image:src']) {
    const candidate = candidates.find(c => c.metadataKey === key);
    if (candidate) return candidate;
  }
  return null;
}

export function canonicalPageUrl(pageUrl) {
  const u = new URL(pageUrl);
  u.hash = '';
  u.search = '';
  u.pathname = u.pathname.replace(/\/$/,'');
  return u.toString();
}

/** The game's itch.io pages that still work: where the cover pipeline looks for a cover. */
export function activeItchLinks(game) {
  return itchLinks({...game, links: (game.links ?? []).filter(link => !link?.inactive)});
}

// Every itch.io page of the game, working or not: an itch.io cover stays valid while the game has such a page.
export function itchLinks(game) {
  return [...new Set((game.links ?? [])
    .filter(l => l && l.public !== false && validItchPageUrl(l.url) &&
      (l.platform === 'itch' || l.platform === 'itch.io' || new URL(l.url).hostname.endsWith('.itch.io')))
    .map(l => canonicalPageUrl(l.url)))];
}
