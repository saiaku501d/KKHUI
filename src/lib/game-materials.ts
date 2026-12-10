// Materials about a game by other people (videos, articles), added in the local panel («Матеріали про гру»).
import data from '../data/game-materials.json' with { type: 'json' };
import { materialKinds, materialTypes, materialsSchema, resourceTypes } from '../../scripts/game-materials.mjs';

export type Material = {
  id: string; gameId?: string; developerId?: string; kind: 'video' | 'article' | 'resource'; type: string; url: string; title: string;
  site: string; author?: string; date?: string; language: 'uk' | 'en' | 'other'; note?: string; thumbnail?: string; official?: true; addedAt: string;
};
export { materialKinds, materialTypes, resourceTypes };

const materials = materialsSchema.parse(data) as Material[];

/** How many of each are shown before «Показати всі»: one row of videos, three articles. */
export const materialsShown = 3;

/** What materials are about: a game or a developer. */
export type MaterialSubject = { gameId?: string; developerId?: string };
const about = (item: Material, subject: MaterialSubject) =>
  subject.developerId ? item.developerId === subject.developerId : Boolean(subject.gameId) && item.gameId === subject.gameId;

/** Materials of a game or a developer, newest first (undated ones after the dated, by when added): videos and articles apart. */
export function materialsOf(subject: MaterialSubject) {
  const own = materials.filter(item => about(item, subject))
    .sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '') || b.addedAt.localeCompare(a.addedAt));
  return { videos: own.filter(item => item.kind === 'video'), articles: own.filter(item => item.kind === 'article') };
}

/** A steady tone for a site's badge, so that one site always looks the same. */
export function siteTone(site: string) {
  const tones = ['#27406b', '#4a2f5c', '#1d4a33', '#5a4512', '#5c2a36', '#1f4a55', '#3f3a6b', '#4d3a24'];
  let hash = 0;
  for (const char of site.toLowerCase()) hash = (hash * 31 + char.codePointAt(0)!) >>> 0;
  return tones[hash % tones.length];
}

export const materialsOfGame = (gameId: string) => materialsOf({ gameId });

/** Unofficial resources of a game or a developer (fan wiki, community, fan-art thread), in the order they were added. */
export function resourcesOf(subject: MaterialSubject) {
  return materials.filter(item => about(item, subject) && item.kind === 'resource').sort((a, b) => a.addedAt.localeCompare(b.addedAt));
}
