// Pages of catalog games and developers on GRAVK, a Ukrainian service for tracking games (npm run sync:gravk →
// data/external/gravk.json). Shown among «Неофіційні ресурси».
import snapshot from '../../data/external/gravk.json' with { type: 'json' };
import { gravkDeveloperUrl, gravkGameUrl, gravkSnapshotSchema } from '../../scripts/gravk-core.mjs';

const gravk = gravkSnapshotSchema.parse(snapshot);

/** The GRAVK page of a game or a developer, when the sync found one. */
export function gravkPageOf(subject: { gameId?: string; developerId?: string }): string | null {
  if (subject.gameId) {
    const slug = Object.hasOwn(gravk.games, subject.gameId) ? gravk.games[subject.gameId].slug : null;
    return slug ? gravkGameUrl(slug) : null;
  }
  if (subject.developerId) {
    const slug = Object.hasOwn(gravk.developers, subject.developerId) ? gravk.developers[subject.developerId].slug : null;
    return slug ? gravkDeveloperUrl(slug) : null;
  }
  return null;
}
