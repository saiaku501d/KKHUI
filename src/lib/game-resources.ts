// A game's resources as its page shows them: its own links and, for a platform where games are usually offered
// (Patreon and the like) on which the game has no working page of its own, its developers' pages there — named with the
// developer, so they are told apart from the game's. Shared by the game's page, the page of an edit and the local panel.
import { activeLinks, isActiveLink } from '../../scripts/link-status.mjs';
import { developerPlatformsForGames, platformKey, platformName } from './platforms.ts';

type Link = { id: string; platform: string; label?: string; url: string; public?: boolean; inactive?: { since: string; note?: string } };

/** The developers' pages a game's page offers beside its own links. Only working pages count. */
export function developerLinksForGame<L extends Link>(game: { links: L[]; developerIds: string[] },
  developers: { id: string; name: string; links?: L[] }[]): L[] {
  const ownPlatforms = new Set(activeLinks(game.links).map((link: L) => platformKey(link.platform)));
  return game.developerIds.flatMap(id => {
    const developer = developers.find(item => item.id === id);
    return (developer?.links ?? [])
      .filter(link => link.public !== false && isActiveLink(link) && developerPlatformsForGames.has(platformKey(link.platform))
        && !ownPlatforms.has(platformKey(link.platform)))
      .map(link => ({ ...link, id: `developer-${developer!.id}-${link.id}`, label: `${link.label || platformName(link.platform)} · ${developer!.name}` }));
  });
}
