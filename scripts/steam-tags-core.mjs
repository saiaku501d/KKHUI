/** Pure adapters for Steam store tag previews. No catalog modifications. */
export function readSteamTagId(tag) {
  const rawId = typeof tag === 'number' ? tag : tag?.tagid ?? tag?.tag_id ?? tag?.id;
  const id = Number(rawId);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

export function extractSteamTagIds(storeItem) {
  if (!storeItem || !Array.isArray(storeItem.tags)) return [];
  const seen = new Set();
  const result = [];
  for (const tag of storeItem.tags) {
    const id = readSteamTagId(tag);
    if (id === null || seen.has(id)) continue;
    seen.add(id);
    const name = typeof tag?.name === 'string' ? tag.name.trim() : '';
    result.push({ steamTagId: id, name: name || null });
  }
  return result;
}
export function extractStoreItem(body, appId) {
  const items = body?.response?.store_items;
  return Array.isArray(items) ? items.find(x => Number(x?.appid) === Number(appId)) ?? null : null;
}
export function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, x => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
}
export function validAppId(value) {
  const appId = Number(value);
  return Number.isSafeInteger(appId) && appId > 0 && appId < 2_147_483_647;
}
export function createSteamTagsURL(appId, key = '') {
  if (!validAppId(appId)) throw new Error('Invalid AppID');
  const url = new URL('https://api.steampowered.com/IStoreBrowseService/GetItems/v1/');
  const request = {
    ids: [{appid: Number(appId)}],
    context: {language: 'ukrainian', country_code: 'US'},
    data_request: {include_tag_count: 20},
  };
  url.searchParams.set('input_json', JSON.stringify(request));
  if (key) url.searchParams.set('key', key);
  return url.toString();
}
export function readGameAppId(game) {
  const appId = game?.steam?.appId;
  return validAppId(appId) ? Number(appId) : null;
}

export function mergeSteamTagPreview(previous, rows, games, checkedAt) {
  const byGame = new Map(previous.rows.map(row => [
    row.gameId,{...row,observedAt:row.observedAt ?? previous.checkedAt},
  ]));
  for (const row of rows) {
    const old = byGame.get(row.gameId);
    if (old && Number(old.appId) === row.appId && old.status === 'ready' && row.status !== 'ready') {
      byGame.set(row.gameId,{
        ...old, lastAttemptStatus:row.status, reason:row.reason,
      });
    } else {
      byGame.set(row.gameId,{...row,observedAt:checkedAt});
    }
  }
  return {
    schemaVersion:1, checkedAt,
    rows:games.flatMap(game => {
      const row = byGame.get(game.id);
      return row && Number(row.appId) === readGameAppId(game) ? [row] : [];
    }),
  };
}
