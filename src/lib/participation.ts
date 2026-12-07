// Who took part in a game: members of teams and studios, and personal credits. A credit names either a developer
// with a page (personId) or a person without one (person), such as a freelancer met in a single game.
import participationJson from '../data/participation.json';
import { rolesText } from '../../scripts/participation-roles.mjs';

export { rolesText };

export type InlinePerson = { name: string; country?: string | null; url?: string | null };
export type Credit = {
  id: string;
  gameId: string;
  personId?: string;
  person?: InlinePerson;
  organizationId: string | null;
  /** Typical role keys (scripts/participation-roles.mjs) or roles written by hand. */
  roles: string[];
  note?: string;
  /** No longer in the team. */
  former?: true;
  sourceUrl: string | null;
};
export type Membership = {
  id: string; personId: string; organizationId: string; roles: string[]; note?: string; former?: true; sourceUrl: string | null;
};
export type InlineCredit = Credit & { person: InlinePerson };

// JSON with empty or mixed arrays gives TypeScript narrow types; the data is checked by validate:data.
export const participation = participationJson as unknown as { memberships: Membership[]; credits: Credit[] };

export const isInlineCredit = (credit: Credit): credit is InlineCredit => !credit.personId && Boolean(credit.person);

// Current members first, then by role and name.
const byRoleAndName = (a: InlineCredit, b: InlineCredit) => Number(Boolean(a.former)) - Number(Boolean(b.former))
  || rolesText(a, { former: false }).localeCompare(rolesText(b, { former: false }), 'uk') || a.person.name.localeCompare(b.person.name, 'uk');

export function inlineCreditsOfGame(gameId: string): InlineCredit[] {
  return participation.credits.filter(isInlineCredit).filter(credit => credit.gameId === gameId).sort(byRoleAndName);
}

/**
 * People without a page who worked with a developer: in its team or studio, or, when the credit names no team,
 * in a game it develops.
 */
export function inlineCreditsOfDeveloper(developerId: string, games: { id: string; developerIds: string[] }[]): InlineCredit[] {
  const own = new Set(games.filter(game => game.developerIds.includes(developerId)).map(game => game.id));
  return participation.credits.filter(isInlineCredit)
    .filter(credit => credit.organizationId === developerId || (credit.organizationId === null && own.has(credit.gameId)))
    .sort(byRoleAndName);
}
