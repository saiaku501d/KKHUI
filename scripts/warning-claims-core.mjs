import {z} from "zod";

export const standardRules = {
  ru_localization: {assessment: "warning", kind: "game", verifiedFact: true},
  uk_localization: {assessment: "positive", kind: "game", verifiedFact: true},
  ru_region_available: {assessment: "warning", kind: "game", verifiedFact: true},
  ru_region_unavailable: {assessment: "positive", kind: "game", verifiedFact: true},
  // Reviews of the curator «Кривавий GameDev», collected by npm run sync:steam-curator.
  curator_positive: {assessment: "positive", kind: "game", verifiedFact: true},
  curator_neutral: {assessment: "neutral", kind: "game", verifiedFact: true},
  curator_negative: {assessment: "warning", kind: "game", verifiedFact: true},
  pro_ukrainian_stance: {kind: "developer"},
};

export function standardRule(id) {
  return Object.hasOwn(standardRules, id) ? standardRules[id] : undefined;
}

// Languages on a game's own Steam page come from Steam sync, so a manual claim must cite another source.
export const syncedLanguageReasons = new Set(["uk_localization", "ru_localization"]);
export const syncedLanguageSourceMessage =
  "Мову на сторінці Steam цієї гри підтверджує синхронізація зі Steam. Для ручного твердження вкажи інше джерело: сайт, Patreon, саму гру тощо.";

export function steamAppIdOf(url) {
  const page = URL.parse(url);
  return page?.origin === "https://store.steampowered.com" ? page.pathname.match(/^\/app\/(\d+)(?:\/|$)/)?.[1] : undefined;
}

export function duplicatesSyncedLanguage(claim, game) {
  return claim.kind === "game" && claim.origin === "manual" && claim.status !== "rejected"
    && syncedLanguageReasons.has(claim.reason) && game?.steam?.appId != null
    && steamAppIdOf(claim.sourceUrl) === String(game.steam.appId);
}

export const claimAssessments = {
  positive: "Позитивне твердження",
  neutral: "Нейтральне твердження",
  warning: "Застереження",
  critical: "Серйозне застереження",
};
export const defaultClaimPoints = {positive: 1, neutral: 0, warning: 1, critical: 5};

/**
 * Where a statement goes: positive ones add positive points, negative ones (warnings) add negative points and
 * give the «Є застереження» mark. Neutral ones are information only: no points and no mark.
 */
export const claimPolarities = {positive: "Позитивні", neutral: "Нейтральні", negative: "Застереження"};
export function polarityOf(assessment) {
  return assessment === "positive" ? "positive" : assessment === "neutral" ? "neutral" : "negative";
}
const assessment = z.enum(Object.keys(claimAssessments));
const reason = z.string().regex(/^[a-z][a-z0-9_-]{0,79}$/);
const points = z.int().nonnegative();

export const warningStandardSchema = z.strictObject({
  id: reason,
  label: z.string().trim().min(1).max(180),
  description: z.string().trim().min(1).max(2000),
  assessment,
  points,
  /**
   * A warning about how the developer works rather than about one game (Russian localization, a Russian publisher):
   * when a game has it, the other games of its developers get it too.
   */
  spreadsToDeveloperGames: z.literal(true).optional(),
}).superRefine((standard, ctx) => {
  const rule = standardRule(standard.id);
  if (standard.spreadsToDeveloperGames && polarityOf(standard.assessment) !== "negative")
    ctx.addIssue({code:"custom", path:["spreadsToDeveloperGames"], message:"На інші ігри розробника переходять лише застереження."});
  if (standard.spreadsToDeveloperGames && rule?.kind === "developer")
    ctx.addIssue({code:"custom", path:["spreadsToDeveloperGames"], message:"Твердження про розробника й так стосується всіх його ігор."});
  if (standard.id === "other")
    ctx.addIssue({code:"custom", path:["id"], message:"Цей ідентифікатор зарезервовано для власних тверджень."});
  if (rule?.assessment && standard.assessment !== rule.assessment)
    ctx.addIssue({code:"custom", path:["assessment"], message:"Тип автоматичного твердження фіксований."});
  if (standard.assessment === "neutral" && standard.points !== 0)
    ctx.addIssue({code:"custom", path:["points"], message:"Нейтральне твердження не дає балів."});
});

export const warningClaimItemSchema = z.strictObject({
  id: z.uuid(),
  kind: z.enum(["game", "developer"]),
  subjectId: z.string().trim().min(1),
  reason,
  assessment,
  points: points.optional(),
  summary: z.string().trim().min(1).max(180).optional(),
  description: z.string().trim().min(1).max(2000),
  sourceUrl: z.httpUrl().refine(value => {
    const url = URL.parse(value);
    return !!url && !url.username && !url.password;
  }, "Посилання на джерело має бути HTTP(S) без облікових даних."),
  observedOn: z.iso.date(),
  origin: z.enum(["manual", "automatic"]),
  // A statement without proof is shown as a warning but adds no points until it is proven.
  unproven: z.literal(true).optional(),
  status: z.enum(["pending", "confirmed", "rejected"]),
  review: z.strictObject({
    by: z.enum(["editor", "verified_fact"]),
    at: z.iso.datetime(),
    note: z.string().trim().max(500),
  }).optional(),
}).superRefine((claim, ctx) => {
  const rule = standardRule(claim.reason);
  if (claim.reason === "other" && !claim.summary)
    ctx.addIssue({code:"custom", path:["summary"], message:"Для власного твердження потрібен короткий підпис."});
  if (rule?.kind && claim.kind !== rule.kind)
    ctx.addIssue({code:"custom", path:["kind"], message:"Ця причина недоступна для цього типу запису."});
  if (claim.assessment === "neutral" && claim.points)
    ctx.addIssue({code:"custom", path:["points"], message:"Нейтральне твердження не дає балів."});
  if (claim.reason !== "other" && claim.points !== undefined)
    ctx.addIssue({code:"custom", path:["points"], message:"Бали стандартного твердження задаються в загальних налаштуваннях."});
  if ((claim.status === "pending") === Boolean(claim.review))
    ctx.addIssue({code:"custom", path:["review"], message:"Стан твердження не відповідає рішенню."});
  if (claim.review?.by === "verified_fact" &&
      (!rule?.verifiedFact || claim.origin !== "automatic" || claim.status !== "confirmed" || claim.unproven))
    ctx.addIssue({code:"custom", path:["review"], message:"Автоматичне підтвердження дозволене лише для перевірених фактів про мови, регіон і відгуки куратора."});
});

export function warningClaimSchemaFor(standards) {
  const ids = new Set(standards.map(standard => standard.id));
  return warningClaimItemSchema.superRefine((claim, ctx) => {
    if (claim.reason !== "other" && !ids.has(claim.reason))
      ctx.addIssue({code:"custom", path:["reason"], message:"Вибране стандартне твердження не знайдено."});
    const fixedAssessment = standardRule(claim.reason)?.assessment;
    if (fixedAssessment && claim.assessment !== fixedAssessment)
      ctx.addIssue({code:"custom", path:["assessment"], message:"Оцінка не відповідає вибраній причині."});
  });
}

export function standardsIssues(standards) {
  const ids = standards.map(standard => standard.id);
  const issues = [];
  if (new Set(ids).size !== ids.length) issues.push("Ідентифікатори стандартних тверджень мають бути унікальними.");
  for (const id of Object.keys(standardRules)) {
    if (!ids.includes(id)) issues.push(`Відсутнє стандартне твердження ${id}.`);
  }
  return issues;
}
