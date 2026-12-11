/**
 * Shared platform registry: display names, icons and the fixed order of links.
 * Links are shown in one list: stores, link hubs, official site, support, communities,
 * social networks, everything else. Within a group the registry order applies.
 */
export type PlatformGroup = 'store' | 'hub' | 'site' | 'support' | 'community' | 'social' | 'other';

/**
 * icon: a file in public/platform-icons (Simple Icons, CC0); color: the brand colour, lightened where it is too dark
 * for the site's dark background. Platforms without an icon show their first letter in that colour.
 */
type Platform = { name: string; group: PlatformGroup; icon?: string; color?: string; hosts?: string[] };

const groupOrder: PlatformGroup[] = ['store', 'hub', 'site', 'support', 'community', 'social', 'other'];

const platforms: Record<string, Platform> = {
  steam: { name: 'Steam', group: 'store', icon: 'steam', color: '#c7d5e0', hosts: ['store.steampowered.com', 'steamcommunity.com'] },
  gog: { name: 'GOG', group: 'store', icon: 'gogdotcom', color: '#b56bb3', hosts: ['gog.com'] },
  itch: { name: 'itch.io', group: 'store', icon: 'itchdotio', color: '#fa5c5c', hosts: ['itch.io'] },
  epic: { name: 'Epic Games Store', group: 'store', icon: 'epicgames', color: '#e6e6e6', hosts: ['store.epicgames.com'] },
  dlsite: { name: 'DLsite', group: 'store', color: '#2f7be0', hosts: ['dlsite.com'] },
  erobits: { name: 'EroBits', group: 'store', color: '#e64980', hosts: ['erobits.com'] },
  gamejolt: { name: 'Game Jolt', group: 'store', icon: 'gamejolt', color: '#ccff00', hosts: ['gamejolt.com'] },
  newgrounds: { name: 'Newgrounds', group: 'store', icon: 'newgrounds', color: '#fda238', hosts: ['newgrounds.com'] },
  cults: { name: 'Cults3D', group: 'store', color: '#23d2a0', hosts: ['cults3d.com'] },
  gumroad: { name: 'Gumroad', group: 'store', icon: 'gumroad', color: '#ff90e8', hosts: ['gumroad.com'] },
  linktree: { name: 'LinkTree', group: 'hub', icon: 'linktree', color: '#43e55e', hosts: ['linktr.ee'] },
  carrd: { name: 'Carrd', group: 'hub', icon: 'carrd', color: '#8f9ee0', hosts: ['carrd.co'] },
  website: { name: 'Офіційний сайт', group: 'site' },
  patreon: { name: 'Patreon', group: 'support', icon: 'patreon', color: '#ff424d', hosts: ['patreon.com'] },
  subscribestar: { name: 'SubscribeStar', group: 'support', color: '#f5b301', hosts: ['subscribestar.adult', 'subscribestar.com'] },
  boosty: { name: 'Boosty', group: 'support', icon: 'boosty', color: '#f15f2c', hosts: ['boosty.to'] },
  kofi: { name: 'Ko-fi', group: 'support', icon: 'kofi', color: '#ff6433', hosts: ['ko-fi.com'] },
  kickstarter: { name: 'Kickstarter', group: 'support', icon: 'kickstarter', color: '#05ce78', hosts: ['kickstarter.com'] },
  buymeacoffee: { name: 'Buy Me a Coffee', group: 'support', icon: 'buymeacoffee', color: '#ffdd00', hosts: ['buymeacoffee.com'] },
  fanbox: { name: 'Fanbox', group: 'support', color: '#fdc52c', hosts: ['fanbox.cc'] },
  ych: { name: 'YCH.commishes', group: 'support', color: '#ff7a59', hosts: ['ych.commishes.com'] },
  fantia: { name: 'Fantia', group: 'support', color: '#ea4c89', hosts: ['fantia.jp'] },
  discord: { name: 'Discord', group: 'community', icon: 'discord', color: '#7984f5', hosts: ['discord.gg', 'discord.com'] },
  telegram: { name: 'Telegram', group: 'community', icon: 'telegram', color: '#26a5e4', hosts: ['t.me', 'telegram.me'] },
  reddit: { name: 'Reddit', group: 'community', icon: 'reddit', color: '#ff4500', hosts: ['reddit.com'] },
  twitter: { name: 'Twitter', group: 'social', icon: 'x', color: '#e7e9ea', hosts: ['x.com', 'twitter.com'] },
  bluesky: { name: 'Bluesky', group: 'social', icon: 'bluesky', color: '#3b9bff', hosts: ['bsky.app', 'bsky.social'] },
  instagram: { name: 'Instagram', group: 'social', icon: 'instagram', color: '#ff3d8a', hosts: ['instagram.com'] },
  youtube: { name: 'YouTube', group: 'social', icon: 'youtube', color: '#ff3b3b', hosts: ['youtube.com', 'youtu.be'] },
  pixiv: { name: 'Pixiv', group: 'social', icon: 'pixiv', color: '#3aa9ff', hosts: ['pixiv.net'] },
  furaffinity: { name: 'Fur Affinity', group: 'social', icon: 'furaffinity', color: '#faaf3a', hosts: ['furaffinity.net'] },
  vgen: { name: 'VGen', group: 'social', color: '#5ed69a', hosts: ['vgen.co'] },
  deviantart: { name: 'DeviantArt', group: 'social', icon: 'deviantart', color: '#05cc47', hosts: ['deviantart.com'] },
  artstation: { name: 'ArtStation', group: 'social', icon: 'artstation', color: '#13aff0', hosts: ['artstation.com'] },
  tiktok: { name: 'TikTok', group: 'social', icon: 'tiktok', color: '#ff2d6f', hosts: ['tiktok.com'] },
  tumblr: { name: 'Tumblr', group: 'social', icon: 'tumblr', color: '#9fb6d6', hosts: ['tumblr.com'] },
  twitch: { name: 'Twitch', group: 'social', icon: 'twitch', color: '#a970ff', hosts: ['twitch.tv'] },
  facebook: { name: 'Facebook', group: 'social', icon: 'facebook', color: '#3b8bff', hosts: ['facebook.com', 'fb.com'] },
  vk: { name: 'VK', group: 'social', icon: 'vk', color: '#3d8bff', hosts: ['vk.com', 'vk.ru'] },
  f95zone: { name: 'F95Zone', group: 'other', color: '#d9534f', hosts: ['f95zone.to'] },
  github: { name: 'GitHub', group: 'other', icon: 'github', color: '#e6edf3', hosts: ['github.com'] },
  redbubble: { name: 'Redbubble', group: 'other', icon: 'redbubble', color: '#ff4b4b', hosts: ['redbubble.com'] },
  imdb: { name: 'IMDb', group: 'other', icon: 'imdb', color: '#f5c518', hosts: ['imdb.com'] },
  // Reference sites: mostly for unofficial resources (a fan wiki, an article about a game or a studio).
  wikipedia: { name: 'Вікіпедія', group: 'other', icon: 'wikipedia', color: '#c8ccd1', hosts: ['wikipedia.org'] },
  fandom: { name: 'Fandom', group: 'other', icon: 'fandom', color: '#fa005a', hosts: ['fandom.com', 'wikia.com'] },
  other: { name: 'Інший ресурс', group: 'other' },
};

const aliases: Record<string, string> = {
  'itch.io': 'itch', tg: 'telegram', bsky: 'bluesky', yt: 'youtube', x: 'twitter',
  'ko-fi': 'kofi', official: 'website', site: 'website',
};

export const platformGroupLabels: Record<PlatformGroup, string> = {
  store: 'Магазини', hub: 'Збірки посилань', site: 'Сайт', support: 'Підтримка',
  community: 'Спільноти', social: 'Соцмережі', other: 'Інше',
};

/** The role a link of this group gets in the data; only «distribution» and «official» are used further. */
const groupRoles: Record<PlatformGroup, string> = {
  store: 'distribution', hub: 'hub', site: 'official', support: 'support',
  community: 'community', social: 'other', other: 'other',
};

/** Groups for platforms the registry does not know, taken from the link roles. */
const roleGroups: [string, PlatformGroup][] = [
  ['distribution', 'store'], ['hub', 'hub'], ['official', 'site'], ['support', 'support'], ['community', 'community'],
];

/**
 * Platforms where a developer nearly always offers its games: their developer pages are also shown on the page
 * of a game that has no page of its own there (many games live only on the team's Patreon).
 */
export const developerPlatformsForGames = new Set(['patreon', 'subscribestar', 'boosty', 'fanbox', 'fantia']);

export function platformKey(platform: string | null | undefined) {
  const key = String(platform ?? '').trim().toLowerCase();
  return aliases[key] ?? key;
}

export function platformName(platform: string | null | undefined) {
  const key = platformKey(platform);
  return Object.hasOwn(platforms, key) ? platforms[key].name : String(platform ?? '').trim();
}

export function platformIcon(platform: string | null | undefined) {
  const key = platformKey(platform);
  return (Object.hasOwn(platforms, key) && platforms[key].icon) || 'link';
}

/** Whether the platform has its own icon; without one it is shown by its first letter. */
export function platformHasIcon(platform: string | null | undefined) {
  const key = platformKey(platform);
  return Object.hasOwn(platforms, key) && Boolean(platforms[key].icon);
}

const neutralColor = '#aab6c8';

/** Brand colour of a platform; the site, «other» and unknown platforms get a neutral one. */
export function platformColor(platform: string | null | undefined) {
  const key = platformKey(platform);
  return (Object.hasOwn(platforms, key) && platforms[key].color) || neutralColor;
}

/** Group of a link: by its platform, or by its roles when the platform is unknown. */
export function platformGroup(link: { platform: string; roles?: string[] }): PlatformGroup {
  const key = platformKey(link.platform);
  return (Object.hasOwn(platforms, key) ? platforms[key].group : undefined)
    ?? roleGroups.find(([role]) => link.roles?.includes(role))?.[1] ?? 'other';
}

type OrderedLink = { platform: string; roles?: string[]; label?: string; url: string };

function rank(link: OrderedLink) {
  const key = platformKey(link.platform);
  const known = Object.hasOwn(platforms, key) ? platforms[key] : undefined;
  const group = platformGroup(link);
  const keys = Object.keys(platforms);
  return [groupOrder.indexOf(group), known ? keys.indexOf(key) : keys.length];
}

/** Stable display and storage order of links; the input array is not changed. */
export function sortLinks<T extends OrderedLink>(links: readonly T[]): T[] {
  return links
    .map((link, index) => ({ link, index, rank: rank(link) }))
    .sort((a, b) => a.rank[0] - b.rank[0] || a.rank[1] - b.rank[1]
      || (a.link.label ?? '').localeCompare(b.link.label ?? '', 'uk') || a.link.url.localeCompare(b.link.url)
      || a.index - b.index)
    .map(({ link }) => link);
}

export function isKnownPlatform(platform: string | null | undefined) {
  return Object.hasOwn(platforms, platformKey(platform));
}

/** Platforms for editor selects and the URL autofill in the browser. */
export function platformChoices() {
  return Object.entries(platforms).map(([key, platform]) => ({
    key, name: platform.name, group: platform.group, hosts: platform.hosts ?? [],
  }));
}

/** Platform of a URL by its host, e.g. «creator.itch.io» → «itch». */
export function platformFromUrl(url: string) {
  const host = URL.parse(url)?.hostname.toLowerCase().replace(/^www\./, '');
  if (!host) return undefined;
  return Object.entries(platforms).find(([, platform]) =>
    platform.hosts?.some(item => host === item || host.endsWith(`.${item}`)))?.[0];
}

/**
 * Link roles follow from the platform. Games add a choice whether the game can be obtained there:
 * true or false sets «distribution» explicitly, undefined (developers) keeps the platform default.
 */
export function linkRoles(platform: string, distribution?: boolean) {
  const key = platformKey(platform);
  const group = Object.hasOwn(platforms, key) ? platforms[key].group : 'other';
  const base = groupRoles[group];
  if (distribution === undefined) return [base];
  if (distribution) return base === 'distribution' ? ['distribution'] : ['distribution', base];
  return base === 'distribution' ? ['other'] : [base];
}
