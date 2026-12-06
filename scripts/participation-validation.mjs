import { z } from "zod";

const text = z.string().trim().min(1);
const sourceUrl = z.httpUrl().nullable();

export const participationSchema = z.strictObject({
  memberships: z.array(z.strictObject({
    id: z.string().regex(/^mbr-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/),
    personId: text,
    organizationId: text,
    role: text,
    sourceUrl,
  })),
  credits: z.array(z.strictObject({
    id: z.string().regex(/^credit-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/),
    gameId: text,
    personId: text,
    organizationId: text.nullable(),
    role: text,
    sourceUrl,
  })),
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
    if (byDev.get(m.personId)?.type !== "person") {
      errors.push(`Членство ${m.id}: ${m.personId} не є розробником типу person`);
    }
    if (!["team", "studio"].includes(byDev.get(m.organizationId)?.type)) {
      errors.push(`Членство ${m.id}: ${m.organizationId} не є team/studio`);
    }
    const pair = JSON.stringify([m.personId, m.organizationId]);
    if (memberships.has(pair)) errors.push(`Повторюється зв'язок ${m.personId} → ${m.organizationId}`);
    memberships.add(pair);
  }
  for (const c of doc.credits) {
    if (creditIds.has(c.id)) errors.push(`Повторюється ID внеску ${c.id}`);
    creditIds.add(c.id);
    if (!gameIds.has(c.gameId)) errors.push(`Внесок ${c.id}: гру ${c.gameId} не знайдено`);
    if (byDev.get(c.personId)?.type !== "person") {
      errors.push(`Внесок ${c.id}: ${c.personId} не є розробником типу person`);
    }
    if (c.organizationId !== null) {
      const pair = JSON.stringify([c.personId, c.organizationId]);
      if (!memberships.has(pair)) {
        errors.push(`Внесок ${c.id}: не встановлено членство ${c.personId} у ${c.organizationId}`);
      }
    }
    const key = JSON.stringify([c.gameId, c.personId, c.organizationId, c.role.toLocaleLowerCase("uk-UA")]);
    if (creditCombinations.has(key)) errors.push(`Дублюється внесок ${c.id}`);
    creditCombinations.add(key);
  }
  return errors;
}
