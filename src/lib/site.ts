// The site's name: the end of every page title (browser tab, search results) and og:site_name in link previews.
export const siteName = 'Каталог хтивих українських ігор';

/**
 * The <title> of a page: its own title and the site's name («Cradle — Каталог хтивих українських ігор»); the home
 * page, which has no title of its own, is the site's name alone.
 */
export const documentTitle = (title?: string) => (title ? `${title} — ${siteName}` : siteName);
