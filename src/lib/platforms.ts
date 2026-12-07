/**
 * Shared platform registry: display names, icons and the fixed order of links.
 * Links are shown in one list: stores, link hubs, official site, support, communities,
 * social networks, everything else. Within a group the registry order applies.
 */
export type PlatformGroup = 'store' | 'hub' | 'site' | 'support' | 'community' | 'social' | 'other';

type Platform = { name: string; group: PlatformGroup; icon?: string; hosts?: string[] };

const groupOrder: PlatformGroup[] = ['store', 'hub', 'site', 'support', 'community', 'social', 'other'];

const platforms: Record<string, Platform> = {
  steam: { name: 'Steam', group: 'store', icon: 'steam', hosts: ['store.steampowered.com', 'steamcommunity.com'] },
  gog: { name: 'GOG', group: 'store', icon: 'gogdotcom', hosts: ['gog.com'] },
  itch: { name: 'itch.io', group: 'store', icon: 'itchdotio', hosts: ['itch.io'] },
  epic: { name: 'Epic Games Store', group: 'store', hosts: ['store.epicgames.com'] },
  dlsite: { name: 'DLsite', group: 'store', hosts: ['dlsite.com'] },
  erobits: { name: 'EroBits', group: 'store', hosts: ['erobits.com'] },
  gamejolt: { name: 'Game Jolt', group: 'store', hosts: ['gamejolt.com'] },
  newgrounds: { name: 'Newgrounds', group: 'store', hosts: ['newgrounds.com'] },
  gumroad: { name: 'Gumroad', group: 'store', hosts: ['gumroad.com'] },
  linktree: { name: 'LinkTree', group: 'hub', hosts: ['linktr.ee'] },
  carrd: { name: 'Carrd', group: 'hub', hosts: ['carrd.co'] },
  website: { name: 'Офіційний сайт', group: 'site' },
  patreon: { name: 'Patreon', group: 'support', hosts: ['patreon.com'] },
  subscribestar: { name: 'SubscribeStar', group: 'support', hosts: ['subscribestar.adult', 'subscribestar.com'] },
  boosty: { name: 'Boosty', group: 'support', hosts: ['boosty.to'] },
  kofi: { name: 'Ko-fi', group: 'support', hosts: ['ko-fi.com'] },
  kickstarter: { name: 'Kickstarter', group: 'support', hosts: ['kickstarter.com'] },
  buymeacoffee: { name: 'Buy Me a Coffee', group: 'support', hosts: ['buymeacoffee.com'] },
  fanbox: { name: 'Fanbox', group: 'support', hosts: ['fanbox.cc'] },
  fantia: { name: 'Fantia', group: 'support', hosts: ['fantia.jp'] },
  discord: { name: 'Discord', group: 'community', hosts: ['discord.gg', 'discord.com'] },
  telegram: { name: 'Telegram', group: 'community', hosts: ['t.me', 'telegram.me'] },
  reddit: { name: 'Reddit', group: 'community', hosts: ['reddit.com'] },
  twitter: { name: 'Twitter', group: 'social', hosts: ['x.com', 'twitter.com'] },
  bluesky: { name: 'Bluesky', group: 'social', hosts: ['bsky.app', 'bsky.social'] },
  instagram: { name: 'Instagram', group: 'social', hosts: ['instagram.com'] },
  youtube: { name: 'YouTube', group: 'social', hosts: ['youtube.com', 'youtu.be'] },
  pixiv: { name: 'Pixiv', group: 'social', hosts: ['pixiv.net'] },
  furaffinity: { name: 'Fur Affinity', group: 'social', hosts: ['furaffinity.net'] },
  vgen: { name: 'VGen', group: 'social', hosts: ['vgen.co'] },
  deviantart: { name: 'DeviantArt', group: 'social', hosts: ['deviantart.com'] },
  artstation: { name: 'ArtStation', group: 'social', hosts: ['artstation.com'] },
  tiktok: { name: 'TikTok', group: 'social', hosts: ['tiktok.com'] },
  tumblr: { name: 'Tumblr', group: 'social', hosts: ['tumblr.com'] },
  twitch: { name: 'Twitch', group: 'social', hosts: ['twitch.tv'] },
  facebook: { name: 'Facebook', group: 'social', hosts: ['facebook.com', 'fb.com'] },
  vk: { name: 'VK', group: 'social', hosts: ['vk.com', 'vk.ru'] },
  f95zone: { name: 'F95Zone', group: 'other', hosts: ['f95zone.to'] },
  redbubble: { name: 'Redbubble', group: 'other', hosts: ['redbubble.com'] },
  imdb: { name: 'IMDb', group: 'other', hosts: ['imdb.com'] },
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

type OrderedLink = { platform: string; roles?: string[]; label?: string; url: string };

function rank(link: OrderedLink) {
  const key = platformKey(link.platform);
  const known = Object.hasOwn(platforms, key) ? platforms[key] : undefined;
  const group = known?.group ?? roleGroups.find(([role]) => link.roles?.includes(role))?.[1] ?? 'other';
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
