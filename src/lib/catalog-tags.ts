import catalogTagData from '../data/catalog-tags.json';
import games from '../data/games.json';
import steamTags from '../../data/review/steam-tag-preview.json';
import steamMappings from '../../config/steam-tag-map.json';
import { buildApprovedTagCatalog } from '../../scripts/steam-tag-approval-core.mjs';

export interface TagDefinition {
  id: string;
  label: string;
  group: string;
}
export interface GameTagAssignment {
  gameId: string;
  tags: Array<{ id: string; sources: string[] }>;
}

const { next: tags } = buildApprovedTagCatalog({
  vocabulary: catalogTagData, games, preview: steamTags, mappings: steamMappings,
}) as {
  next: { definitions: TagDefinition[]; assignments: GameTagAssignment[] };
};

const labels = new Map(tags.definitions.map(def => [def.id, def]));
const byGame = new Map(tags.assignments.map(entry => [entry.gameId, entry.tags]));

export function getGameTagIds(gameId: string): string[] {
  const entries = byGame.get(gameId) ?? [];
  return [...new Set(entries.map(x => x.id).filter(id => labels.has(id)))];
}

export function getGameDisplayTags(gameId: string): TagDefinition[] {
  return getGameTagIds(gameId).map(id => labels.get(id)!);
}

export function getAvailableTagDefinitions(gameIds: string[]): TagDefinition[] {
  const used = new Set(gameIds.flatMap(getGameTagIds));
  return tags.definitions.filter(tag => used.has(tag.id));
}

export function tagFilterHref(tagId: string): string {
  return `/games/?tag=${encodeURIComponent(tagId)}`;
}

export function genreFilterHref(genre: string): string {
  return `/games/?genre=${encodeURIComponent(genre)}`;
}
