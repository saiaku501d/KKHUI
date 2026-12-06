/** Shared, evidence-first display rules for cards and game details. */
import type { GameDates } from './game-dates';

/** A partial date means a time interval, not an invented exact day. */
function range(date: string): { start: number; end: number } | null {
  if (!/^\d{4}(?:-\d{2}(?:-\d{2})?)?$/.test(date)) return null;
  const [year, month, day] = date.split('-').map(Number);
  if (year < 1900 || year > 2199 || (month !== undefined && (month < 1 || month > 12))) return null;
  const last = month === undefined ? 12 : month;
  const firstMonth = month ?? 1;
  const maxDay = new Date(Date.UTC(year, last, 0)).getUTCDate();
  if (day !== undefined && (day < 1 || day > maxDay)) return null;
  const start = Date.UTC(year, firstMonth - 1, day ?? 1);
  const end = Date.UTC(year, last - 1, day ?? maxDay);
  return { start, end };
}

export interface GameActivity {
  dates?: GameDates | null;
  releaseStatus?: string;
  year?: number | null;
}

/** True only for a verified game update definitely after a full release. */
export function hasUpdateAfterRelease(game: GameActivity): boolean {
  const update = game.dates?.lastActivity;
  if (!update || update.kind !== 'game_update') return false;
  const milestone = game.dates?.releaseMilestone;
  const releaseDate = milestone?.kind === 'full_release'
    ? milestone.date
    : (game.releaseStatus === 'released' && game.year != null ? String(game.year) : null);
  if (!releaseDate) return false;
  const newer = range(update.date);
  const older = range(releaseDate);
  return Boolean(newer && older && newer.start > older.end);
}
