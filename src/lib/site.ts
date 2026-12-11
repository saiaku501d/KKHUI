// The project's two names. «Хтива ігротека» (ХІ) is the main, short one: the header, the end of every page title,
// the first line of a link preview. «Каталог хтивих українських ігор» (КХУІ) is the descriptive one, where the
// purpose of the site needs saying: the home page's heading and title, the footer.
export const siteName = 'Хтива ігротека';
export const siteFullName = 'Каталог хтивих українських ігор';

/**
 * The <title> of a page: its own title and the short name («Cradle — Хтива ігротека»); the home page, which has no
 * title of its own, gives both names («Хтива ігротека — каталог хтивих українських ігор»).
 */
export const documentTitle = (title?: string) =>
  title ? `${title} — ${siteName}` : `${siteName} — ${siteFullName.charAt(0).toLocaleLowerCase('uk')}${siteFullName.slice(1)}`;
