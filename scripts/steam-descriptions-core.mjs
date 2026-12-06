import {parseFragment} from 'parse5';

const ignored = new Set(['script', 'style', 'noscript', 'template', 'iframe', 'svg']);
const blocks = new Set(['p', 'div', 'section', 'article', 'blockquote', 'ul', 'ol', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6']);

export function steamDescriptionText(html) {
  if (typeof html !== 'string' || !html.trim()) return '';
  const parts = [];
  function visit(node) {
    if (node.nodeName === '#text') {
      parts.push(node.value.replace(/\s+/g, ' '));
      return;
    }
    if (ignored.has(node.nodeName)) return;
    if (node.nodeName === 'br') parts.push('\n');
    if (node.nodeName === 'li') parts.push('\n• ');
    if (blocks.has(node.nodeName)) parts.push('\n\n');
    for (const child of node.childNodes ?? []) visit(child);
    if (node.nodeName === 'li') parts.push('\n');
    if (blocks.has(node.nodeName)) parts.push('\n\n');
  }
  visit(parseFragment(html));
  return parts.join('').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

async function fetchStoreDescription(appId, locale, fetcher) {
  const url = new URL('https://store.steampowered.com/api/appdetails');
  url.searchParams.set('appids', String(appId));
  url.searchParams.set('l', locale);
  url.searchParams.set('cc', 'us');
  const response = await fetcher(url, {
    headers: {Accept: 'application/json'},
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) {
    throw Object.assign(new Error(`HTTP ${response.status}`), {status: response.status});
  }
  const item = (await response.json())?.[appId];
  if (item?.success !== true || !item.data) throw Error('Steam не повернув доступних даних');
  return steamDescriptionText(item.data.short_description);
}

export async function fetchSteamDescription(appId, fetcher = fetch) {
  const ukrainian = await fetchStoreDescription(appId, 'ukrainian', fetcher);
  const english = await fetchStoreDescription(appId, 'english', fetcher);

  // Steam can return the English fallback for the Ukrainian storefront request.
  const comparable = text => text.normalize('NFC').replace(/\s+/g, ' ');
  if (ukrainian && comparable(ukrainian) !== comparable(english))
    return {language: 'uk', text: ukrainian};
  return english ? {language: 'en', text: english} : null;
}
