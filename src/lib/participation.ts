// Who took part in a game or a team. Two facts are kept apart: membership in a team or studio, and a credit
// for a particular game; the first does not prove the second. Either names a developer with a page (personId)
// or a person without one (person): a freelancer, or a member known only from the team's own list.
import participationJson from '../data/participation.json' with { type: 'json' };
import { rolesText } from '../../scripts/participation-roles.mjs';

export { rolesText };

export type InlinePerson = { name: string; country?: string | null; url?: string | null };
type Roles = {
  /** Typical role keys (scripts/participation-roles.mjs) or roles written by hand. */
  roles: string[];
  note?: string;
  /** No longer in the team. */
  former?: true;
};
export type Credit = Roles & {
  id: string;
  gameId: string;
  personId?: string;
  person?: InlinePerson;
  organizationId: string | null;
  sourceUrl: string | null;
};
export type Membership = Roles & {
  id: string;
  personId?: string;
  person?: InlinePerson;
  organizationId: string;
  sourceUrl: string | null;
};
export type InlineCredit = Credit & { person: InlinePerson };
export type InlineMembership = Membership & { person: InlinePerson };

// JSON with empty or mixed arrays gives TypeScript narrow types; the data is checked by validate:data.
export const participation = participationJson as unknown as { memberships: Membership[]; credits: Credit[] };

const hasNoPage = <T extends { personId?: string; person?: InlinePerson }>(item: T): item is T & { person: InlinePerson } =>
  !item.personId && Boolean(item.person);
export const isInlineCredit = (credit: Credit): credit is InlineCredit => hasNoPage(credit);

/** Memberships and credits of developers with a page: the inline ones have no record to link to. */
export const pageMemberships = () => participation.memberships.filter(item => item.personId) as (Membership & { personId: string })[];

/** One person without a page, as a row: roles, the source of the fact and, on a developer page, the games. */
export type InlineRow = {
  key: string;
  person: InlinePerson;
  roles: string;
  former: boolean;
  sourceUrl: string | null;
  gameIds: string[];
  /** Teams the person belongs or belonged to; filled for the list of all developers. */
  organizationIds?: string[];
};

const nameKey = (person: InlinePerson) => person.name.trim().toLocaleLowerCase('uk-UA');
const order = (a: InlineRow, b: InlineRow) => Number(a.former) - Number(b.former)
  || a.roles.localeCompare(b.roles, 'uk') || a.person.name.localeCompare(b.person.name, 'uk');

/** People without a page credited for a game. */
type Data = { memberships: Membership[]; credits: Credit[] };

export function inlineRowsOfGame(gameId: string, data: Data = participation): InlineRow[] {
  return data.credits.filter(isInlineCredit).filter(credit => credit.gameId === gameId)
    .map(credit => ({
      key: credit.id, person: credit.person, roles: rolesText(credit, { former: false }), former: Boolean(credit.former),
      sourceUrl: credit.sourceUrl, gameIds: [],
    }))
    .sort(order);
}

/**
 * People without a page who worked with a developer: its members known only from the team's list, and credits made
 * in its team or, when a credit names no team, in its games. A person with both a membership and credits is one row:
 * the roles of the membership and the games of the credits.
 */
export function inlineRowsOfDeveloper(
  developerId: string, games: { id: string; developerIds: string[] }[], data: Data = participation,
): InlineRow[] {
  const own = new Set(games.filter(game => game.developerIds.includes(developerId)).map(game => game.id));
  const rows = new Map<string, InlineRow>();
  for (const membership of data.memberships.filter(hasNoPage)) {
    if (membership.organizationId !== developerId) continue;
    rows.set(nameKey(membership.person), {
      key: membership.id, person: membership.person, roles: rolesText(membership, { former: false }), former: Boolean(membership.former),
      sourceUrl: membership.sourceUrl, gameIds: [],
    });
  }
  const credits = data.credits.filter(isInlineCredit)
    .filter(credit => credit.organizationId === developerId || (credit.organizationId === null && own.has(credit.gameId)));
  for (const credit of credits) {
    const row = rows.get(nameKey(credit.person));
    if (row) {
      if (!row.gameIds.includes(credit.gameId)) row.gameIds.push(credit.gameId);
      row.person = { ...credit.person, ...Object.fromEntries(Object.entries(row.person).filter(([, value]) => value)) } as InlinePerson;
    } else {
      rows.set(nameKey(credit.person), {
        key: credit.id, person: credit.person, roles: rolesText(credit, { former: false }), former: Boolean(credit.former),
        sourceUrl: credit.sourceUrl, gameIds: [credit.gameId],
      });
    }
  }
  return [...rows.values()].sort(order);
}

/**
 * Everyone without a page, for the list of developers: one row per person (same name), with the roles of their
 * first membership (or credit), the teams and the games.
 */
export function allInlineRows(data: Data = participation): InlineRow[] {
  const rows = new Map<string, InlineRow>();
  const records = [...data.memberships.filter(hasNoPage), ...data.credits.filter(isInlineCredit)];
  for (const record of records) {
    const key = nameKey(record.person);
    const row = rows.get(key) ?? {
      key: record.id, person: record.person, roles: rolesText(record, { former: false }), former: Boolean(record.former),
      sourceUrl: record.sourceUrl, gameIds: [], organizationIds: [],
    };
    if ('gameId' in record && !row.gameIds.includes(record.gameId)) row.gameIds.push(record.gameId);
    if (record.organizationId && !row.organizationIds!.includes(record.organizationId)) row.organizationIds!.push(record.organizationId);
    if (!row.person.country && record.person.country) row.person = { ...row.person, country: record.person.country };
    rows.set(key, row);
  }
  return [...rows.values()].sort(order);
}
