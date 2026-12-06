import { createHash } from 'node:crypto';

export const sha256 = (value) => createHash('sha256').update(value).digest('hex');
export const CDN_ORIGIN = 'https://shared.akamai.steamstatic.com';
const ASSET_ROOT = '/store_item_assets/';
const STEAM_API = 'https://api.steampowered.com/IStoreBrowseService/GetItems/v1/';

export function normalizeAppId(value) {
  const raw = String(value ?? '').trim();
  if (!/^[1-9]\d{0,11}$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

export function makeSteamRequestUrl(appIds, dataRequest = { include_assets: true }, { country = 'US' } = {}) {
  const ids = [...new Set(appIds.map(normalizeAppId))];
  if (ids.length === 0 || ids.some(id => id === null) || ids.length > 20) {
    throw new Error('Для Steam потрібні 1–20 коректних AppID.');
  }
  const url = new URL(STEAM_API);
  url.searchParams.set('input_json', JSON.stringify({
    ids: ids.map(appid => ({ appid })),
    context: { language: 'english', country_code: country, steam_realm: 1 },
    data_request: dataRequest,
  }));
  return url.toString();
}

export function resolveSteamImage(item, appId) {
  const id = normalizeAppId(appId);
  if (!id || !item || Number(item.appid) !== id || item.success === 0) return null;
  const assets = item.assets;
  if (!assets || typeof assets !== 'object') return null;

  // Steam іноді додає версію ресурсу: steam/apps/123/${FILENAME}?t=1234567890.
  // Приймаємо лише передбачений шаблон і один числовий параметр t.
  const format = assets.asset_url_format;
  const token = `steam/apps/${id}/` + '${FILENAME}';
  if (typeof format !== 'string' || !format.startsWith(token)) return null;
  const suffix = format.slice(token.length);
  if (suffix && !/^\?t=\d{1,16}$/.test(suffix)) return null;

  for (const key of ['library_capsule_2x', 'library_capsule']) {
    const filename = assets[key];
    if (typeof filename !== 'string' || !/^[a-zA-Z0-9_./-]+\.(jpe?g|png)$/i.test(filename)) continue;
    if (filename.split('/').some(x => x === '..' || x === '.' || x === '')) continue;
    const relative = format.replace('${FILENAME}', filename);
    const sourceUrl = `${CDN_ORIGIN}${ASSET_ROOT}${relative}`;
    if (!validSourceUrl(sourceUrl, id)) continue;
    return { sourceUrl, assetKey: key };
  }
  return null;
}

export function explainMissingSteamImage(item, appId) {
  const id = normalizeAppId(appId);
  if (!item) return `Steam не повернув AppID ${id}. Перевір доступність гри та відповідь API.`;
  if (typeof item.success === 'number' && item.success !== 1) {
    return `Steam повернув success=${item.success} для AppID ${id}; дані про зображення можуть бути недоступними.`;
  }
  const assets = item.assets;
  if (!assets || typeof assets !== 'object') return 'Steam не повернув блок assets.';
  if (!assets.library_capsule && !assets.library_capsule_2x) return 'У відповіді Steam немає library_capsule та library_capsule_2x.';
  return 'Steam надав вертикальне зображення, але формат адреси не пройшов перевірку. Перевір asset_url_format у відповіді API.';
}

/**
 * Same Steam image file: Steam's «?t=» only marks when the file was republished, and the CDN serves the
 * current file for any value, so a new stamp alone is not a new cover.
 */
export function sameSteamImage(a, b) {
  if (a === b) return true;
  const left = URL.parse(a ?? ''), right = URL.parse(b ?? '');
  return Boolean(left && right) && left.origin === CDN_ORIGIN && right.origin === CDN_ORIGIN
    && left.pathname === right.pathname;
}

/** AppIDs of the Steam store pages a record links to, e.g. https://store.steampowered.com/app/123/Name/. */
export function steamAppIdsOfLinks(links = []) {
  const ids = links.map(link => URL.parse(link?.url ?? ''))
    .filter(page => page?.hostname === 'store.steampowered.com')
    .map(page => page.pathname.match(/^\/app\/([1-9]\d*)(?:\/|$)/)?.[1])
    .filter(Boolean);
  return [...new Set(ids)];
}

/**
 * The AppID a game gets from its own Steam link: the single linked store page no other catalog game owns.
 * A link to another game's page (e.g. an original pointing to its remake) does not count.
 */
export function steamAppIdFromLinks(links, games = [], selfId = null) {
  const ids = steamAppIdsOfLinks(links).filter(id =>
    !games.some(game => game.id !== selfId && String(game.steam?.appId ?? '') === id));
  return ids.length === 1 ? ids[0] : null;
}

export function validSourceUrl(url, appId) {
  const id = normalizeAppId(appId);
  if (!id) return false;
  try {
    const parsed = new URL(url);
    if (parsed.origin !== CDN_ORIGIN || parsed.hash || parsed.username || parsed.password) return false;
    const prefix = `${ASSET_ROOT}steam/apps/${id}/`;
    if (!parsed.pathname.startsWith(prefix)) return false;
    const tail = parsed.pathname.slice(prefix.length);
    if (!/^[a-zA-Z0-9_./-]+\.(jpe?g|png)$/i.test(tail)) return false;
    if (tail.split('/').some(part => !part || part === '.' || part === '..')) return false;
    // Єдиний допустимий параметр — версія Steam "t" (одне ціле число).
    if (parsed.search) {
      if (parsed.searchParams.size !== 1 || parsed.searchParams.getAll('t').length !== 1) return false;
      if (!/^\d{1,16}$/.test(parsed.searchParams.get('t') ?? '')) return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function imageInfo(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 32) throw new Error('Неповне зображення.');
  if (buffer.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) {
    if (buffer.toString('ascii', 12, 16) !== 'IHDR') throw new Error('Некоректний PNG.');
    return { ext: 'png', mime: 'image/png', width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
  }
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    let offset = 2;
    const sof = new Set([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf]);
    while (offset + 4 <= buffer.length) {
      if (buffer[offset] !== 0xff) { offset += 1; continue; }
      while (buffer[offset] === 0xff) offset++;
      const marker = buffer[offset++];
      if (marker === 0xd9 || marker === 0xda) break;
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      if (offset + 2 > buffer.length) break;
      const length = buffer.readUInt16BE(offset);
      if (length < 2 || offset + length > buffer.length) break;
      if (sof.has(marker)) {
        if (length < 7) break;
        return { ext: 'jpg', mime: 'image/jpeg', height: buffer.readUInt16BE(offset + 3), width: buffer.readUInt16BE(offset + 5) };
      }
      offset += length;
    }
    throw new Error('Не вдалося визначити розміри JPEG.');
  }
  throw new Error('Отриманий файл не є JPEG або PNG.');
}

export function checkCapsule(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length > 6 * 1024 * 1024) throw new Error('Обкладинка завелика (ліміт 6 МБ).');
  const info = imageInfo(buffer);
  const ratio = info.width / info.height;
  if (info.width < 280 || info.width > 2400 || info.height < 420 || info.height > 3600 || Math.abs(ratio - 2/3) > 0.055) {
    throw new Error(`Неочікувані розміри обкладинки: ${info.width}×${info.height}. Потрібен вертикальний формат близький до 2:3.`);
  }
  return info;
}

export async function limitedImageFetch(url, fetchImpl = fetch) {
  const response = await fetchImpl(url, {
    redirect: 'error',
    headers: { 'accept': 'image/jpeg,image/png' },
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const mime = String(response.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
  if (mime !== 'image/jpeg' && mime !== 'image/png' && mime !== 'application/octet-stream') {
    throw new Error(`Неприпустимий Content-Type: ${mime || '(порожній)'}`);
  }
  const limit = 6 * 1024 * 1024;
  const advertised = Number(response.headers.get('content-length') || 0);
  if (advertised > limit) throw new Error('Файл перевищує 6 МБ.');
  if (!response.body) throw new Error('Відсутнє тіло відповіді.');
  const reader = response.body.getReader();
  let size = 0;
  const chunks = [];
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) throw new Error('Файл перевищує 6 МБ.');
      chunks.push(Buffer.from(value));
    }
  } finally { reader.releaseLock(); }
  const buffer = Buffer.concat(chunks);
  const info = checkCapsule(buffer);
  if (mime.startsWith('image/') && mime !== info.mime) throw new Error('Content-Type не відповідає вмісту зображення.');
  return { buffer, ...info };
}

export const esc = (value) => String(value ?? '').replace(/[&<>"']/g, c => ({
  '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;',
}[c]));
