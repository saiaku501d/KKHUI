import { z } from "zod";
import { isTypicalRole } from "./participation-roles.mjs";

const text = z.string().trim().min(1);
const sourceUrl = z.httpUrl().nullable();
// Typical role keys (participation-roles.mjs) or, for work they do not cover, a role written by hand.
const roles = z.array(text.max(60)).min(1).max(12)
  .refine(list => new Set(list).size === list.length, "Роль повторюється.");
const note = text.max(200).optional();
const former = z.literal(true).optional();
// Someone without a page of their own: a freelancer or a member known only from the team's list.
const person = z.strictObject({
  name: text.max(120),
  country: text.max(80).nullable().optional(),
  url: z.httpUrl().nullable().optional(),
});
const onePerson = (kind) => [
  record => Boolean(record.personId) !== Boolean(record.person),
  {message: `${kind} має вказувати або розробника (personId), або учасника без сторінки (person).`},
];

export const participationSchema = z.strictObject({
  memberships: z.array(z.strictObject({
    id: z.string().regex(/^mbr-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/),
    personId: text.optional(),
    person: person.optional(),
    organizationId: text,
    roles,
    note,
    former,
    sourceUrl,
  }).refine(...onePerson("Членство"))),
  // A credit names either a developer with a page (personId) or a person without one (person):
  // freelancers and one-off contributors, who would only clutter the list of developers.
  credits: z.array(z.strictObject({
    id: z.string().regex(/^credit-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/),
    gameId: text,
    personId: text.optional(),
    person: person.optional(),
    organizationId: text.nullable(),
    roles,
    note,
    former,
    sourceUrl,
  }).refine(...onePerson("Внесок"))),
});

export function validateParticipation(doc, developers, games) {
  const parsed = participationSchema.safeParse(doc);
  if (!parsed.success) {
    return parsed.error.issues.map(issue =>
      `participation.json → ${issue.path.join(".") || "root"}: ${issue.message}`
    );
  }
  const errors = [];
  const byDev = new Map(developers.map(d => [d.id, d]));
  const gameIds = new Set(games.map(g => g.id));
  const memberships = new Set();
  const memberIds = new Set();
  const creditIds = new Set();
  const creditCombinations = new Set();

  for (const m of doc.memberships) {
    if (memberIds.has(m.id)) errors.push(`Повторюється ID членства ${m.id}`);
    memberIds.add(m.id);
    if (!m.person && byDev.get(m.personId)?.type !== "person") {
      errors.push(`Членство ${m.id}: ${m.personId} не є розробником типу person`);
    }
    if (!["team", "studio"].includes(byDev.get(m.organizationId)?.type)) {
      errors.push(`Членство ${m.id}: ${m.organizationId} не є team/studio`);
    }
    const who = m.personId ?? `name:${m.person.name.toLocaleLowerCase("uk-UA")}`;
    const pair = JSON.stringify([who, m.organizationId]);
    if (memberships.has(pair)) errors.push(`Повторюється зв'язок ${m.personId ?? m.person.name} → ${m.organizationId}`);
    memberships.add(pair);
  }
  for (const c of doc.credits) {
    if (creditIds.has(c.id)) errors.push(`Повторюється ID внеску ${c.id}`);
    creditIds.add(c.id);
    if (!gameIds.has(c.gameId)) errors.push(`Внесок ${c.id}: гру ${c.gameId} не знайдено`);
    if (c.person) {
      if (c.organizationId !== null && !["team", "studio"].includes(byDev.get(c.organizationId)?.type)) {
        errors.push(`Внесок ${c.id}: ${c.organizationId} не є team/studio`);
      }
    } else if (byDev.get(c.personId)?.type !== "person") {
      errors.push(`Внесок ${c.id}: ${c.personId} не є розробником типу person`);
    }
    if (c.personId && c.organizationId !== null) {
      const pair = JSON.stringify([c.personId, c.organizationId]);
      if (!memberships.has(pair)) {
        errors.push(`Внесок ${c.id}: не встановлено членство ${c.personId} у ${c.organizationId}`);
      }
    }
    const who = c.personId ?? `name:${c.person.name.toLocaleLowerCase("uk-UA")}`;
    const roleKey = [...c.roles].map(role => isTypicalRole(role) ? role : role.toLocaleLowerCase("uk-UA")).sort().join("|");
    const key = JSON.stringify([c.gameId, who, c.organizationId, roleKey]);
    if (creditCombinations.has(key)) errors.push(`Дублюється внесок ${c.id}`);
    creditCombinations.add(key);
  }
  return errors;
}
