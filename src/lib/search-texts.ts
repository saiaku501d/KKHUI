// What of a game, a developer or a person the catalogs' search looks through (catalog-search.ts). The catalog of games,
// the page of developers and the export take it from here, so that one query finds the same records everywhere.
import { searchIndex, searchRank, type SearchIndex, type SearchTexts, type parseSearch } from './catalog-search.ts';

type Link = { url: string; public?: boolean };

/** The record's public addresses without the protocol, for a pasted link: «store.steampowered.com/app/1/name». */
const addresses = (links: readonly Link[] = []) => [...new Set(links.filter(link => link.public !== false)
  .map(link => link.url.replace(/^https?:\/\/(www\.)?/, '').replace(/[/#]+$/, '')))].join(' ');

type Game = {
  title: string; originalTitle: string; titleTranslation?: string; synonyms?: string[]; genres?: string[];
  engine?: string | null; engineVersion?: string; links?: Link[];
};

/**
 * A game: its names first (Ukrainian, original, the translation, synonyms), then its developers, genres, tags and engine.
 * `developers` and `tags` are names, `engine` is how the catalog shows the engine.
 */
export function gameSearchTexts(game: Game, { developers = [], tags = [], engine = '' }: { developers?: string[]; tags?: string[]; engine?: string } = {}): SearchTexts {
  return {
    names: [game.title, game.originalTitle, game.titleTranslation ?? '', ...(game.synonyms ?? [])].filter(Boolean).join(' '),
    about: [...developers, ...(game.genres ?? []), ...tags, engine, game.engine ?? '', game.engineVersion ?? ''].filter(Boolean).join(' '),
    links: addresses(game.links),
  };
}

/** A developer: the name and other names (aliases). */
export function developerSearchTexts(developer: { name: string; aliases?: { name: string }[]; links?: Link[] }): SearchTexts {
  return { names: [developer.name, ...(developer.aliases ?? []).map(alias => alias.name)].join(' '), about: '', links: addresses(developer.links) };
}

/** A person without a page of their own: the name. */
export const personSearchTexts = (person: { name: string }): SearchTexts => ({ names: person.name, about: '', links: '' });

/** The texts, as a page keeps them in `data-search` of a card. */
export const searchData = (texts: SearchTexts) => JSON.stringify(texts);

const indexes = new WeakMap<object, SearchIndex>();
/** Whether a card (its `data-search`) or an export row answers the query; each is spelled out once, at the first search. */
export function foundBySearch(holder: HTMLElement | { search?: SearchTexts }, terms: ReturnType<typeof parseSearch>): boolean {
  if (!terms.length) return true;
  let index = indexes.get(holder);
  if (!index) {
    const texts = 'dataset' in holder ? JSON.parse(holder.dataset.search || '{"names":"","about":"","links":""}') as SearchTexts : holder.search;
    indexes.set(holder, index = searchIndex(texts ?? { names: '', about: '', links: '' }));
  }
  return searchRank(index, terms) !== null;
}
