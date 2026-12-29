// Один рушій на гру. Назви, написання й кольори — у scripts/engines.mjs; версія рушія — окреме поле (engineVersion).
// Невідомі значення показуються нейтрально — не вгадуємо рушій за жанром.
import { engineName, engineTone, engineWithVersion } from '../../scripts/engines.mjs';

/** The engine's badge: its name (every version of it one badge) and colour; with the version when asked. */
export function getEngineBadge(value?: string | null, version?: string | null): { label: string; tone: string } | null {
  const name = engineName(value);
  if (!name) return null;
  return { label: version ? engineWithVersion(value, version)! : name, tone: engineTone(value) };
}

/** The engine's name for the catalog's filter: all versions and spellings of an engine are one choice. */
export const engineFilterName = (value?: string | null): string => engineName(value) ?? '';
