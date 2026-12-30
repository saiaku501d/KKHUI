import { defaultClaimPoints, polarityOf } from '../../scripts/warning-claims-core.mjs';

export type WarningStandard = {
  id: string;
  label: string;
  description: string;
  assessment: string;
  points: number;
  /** A warning about how the developer works: it reaches the other games of the developers of a game that has it. */
  spreadsToDeveloperGames?: true;
};

type ClaimContent = {
  reason: string;
  assessment: string;
  points?: number;
  summary?: string;
  description: string;
  sourceUrl: string;
  observedOn: string;
  origin: string;
  unproven?: boolean;
};
type Claim = ClaimContent & { kind: string; subjectId: string; status: string };

type RegionField = 'access' | 'purchase';
type Language = 'uk' | 'ru';
type Game = {
  id: string;
  slug: string;
  title: string | null;
  originalTitle: string | null;
  developerIds: string[];
  releaseStatus: string;
  year: number | null;
  dates?: { releaseMilestone?: { date: string; kind: string } | null } | null;
  localization?: Partial<Record<Language, string>>;
  steam?: { appId: string | number | null };
  links?: { id: string; label: string; roles: string[]; public: boolean; url: string; inactive?: { since: string; note?: string } }[];
  regionalAvailability?: { linkId: string; regions: { ru: Record<RegionField, string> } }[];
};
type Evidence = {
  gameId: string;
  field: string;
  observedValue: string;
  linkId?: string;
  decisionAt: string | null;
  appliedAt: string | null;
  source: { provider: string; url: string; checkedAt: string };
};
type SteamFact = {
  appId: string;
  checkedAt: string;
  sourceUrl: string;
  states: Record<Language, string>;
  languageSource?: string;
  /** Russian-region availability from Steam sync; see scripts/steam-regions-core.mjs. */
  regions?: { ru: Record<RegionField, string>; checkedAt: string };
};

/** A review of the curator «Кривавий GameDev» for a catalog game; see scripts/steam-curator-core.mjs. */
export type CuratorReview = {
  appId: string;
  rating: 'recommended' | 'informational' | 'not_recommended';
  reviewedOn: string | null;
  text: string;
  sourceUrl: string;
  /** The full review, when the curator links one; it is also visible without a Steam login. */
  reviewUrl?: string;
};
/** A game's page in КУЛІ (the catalog of Ukrainian localizations) the site shows; see src/lib/kuli.ts. */
type KuliPage = { url: string; summary: string };
type KuliPages = { checkedAt?: string | null; entries: Record<string, KuliPage> };

const curatorStatements = {
  recommended: { reason: 'curator_positive', assessment: 'positive' },
  informational: { reason: 'curator_neutral', assessment: 'neutral' },
  not_recommended: { reason: 'curator_negative', assessment: 'warning' },
} as const;

type ClaimObservation = Pick<ClaimContent, 'summary' | 'description' | 'observedOn' | 'origin' | 'unproven'>;
type ClaimSource = { url: string; observations: ClaimObservation[] };
export type WarningRow = {
  reason: string;
  assessment: string;
  summary: string;
  /** Points this row adds. Rows without evidence keep 0 until an editor proves them. */
  points: number;
  /** True when no source of the row is proven yet. */
  unproven: boolean;
  /** False when the same statement is already counted elsewhere for this entity. */
  counted: boolean;
  sources: ClaimSource[];
};
export type Severity = 'warning' | 'critical';
export type RelatedWarnings = {
  kind: 'game' | 'developer' | 'member'; id: string; title: string; slug: string; rows: WarningRow[];
  /** For another game of the same developers: the developers it is shared with. */
  via?: { id: string; title: string; slug: string }[];
};
export type WarningRating = {
  rows: WarningRow[];
  related: RelatedWarnings[];
  positivePoints: number;
  negativePoints: number;
  balance: number;
  severity: Severity | null;
};

/** Negative points from which an entity is no longer just informed about, but not recommended. */
export const criticalPoints = 5;
export const severityLabels: Record<Severity, string> = {
  warning: 'Застереження',
  critical: 'Не рекомендовано',
};

/**
 * Which statements of related entities are pulled in. Every entity keeps its own statements;
 * related ones are shown separately and the same standard statement is counted once.
 */
const relatedPolarities = {
  developerToGame: new Set(['positive', 'negative']),
  gameToDeveloper: new Set(['negative']),
  memberToStudio: new Set(['positive', 'negative']),
};
type Membership = { personId: string; organizationId: string };

const releaseCutoff = '2022-02-24';

export function isReleaseAfterCutoff(game: Pick<Game, 'dates' | 'year' | 'releaseStatus'>) {
  const milestone = game.dates?.releaseMilestone;
  if (milestone?.kind === 'full_release') {
    const earliest = (milestone.date + '-01-01').slice(0, 10);
    return earliest > releaseCutoff;
  }
  return game.releaseStatus === 'released' && game.year !== null && game.year > 2022;
}

/** Games still being made: whatever languages they have, they support them now, after 24.02.2022. */
const unreleasedStatuses = new Set(['announced', 'in_development', 'early_access']);

/**
 * Whether a Russian localization counts as a warning: the game came out after 24.02.2022 or has not come out
 * yet. A game released earlier keeps its pre-war translation without a warning.
 */
export function countsRussianLocalization(game: Pick<Game, 'dates' | 'year' | 'releaseStatus'>) {
  return isReleaseAfterCutoff(game) || unreleasedStatuses.has(game.releaseStatus);
}

export function matchesSteamApp(url: string, expectedAppId: string | number | null | undefined) {
  const source = URL.parse(url);
  return expectedAppId != null && source?.origin === 'https://store.steampowered.com'
    && source.pathname.match(/^\/app\/(\d+)(?:\/|$)/)?.[1] === String(expectedAppId);
}

type SteamVerdict = { state: string; checkedAt: string; sourceUrl: string };

/**
 * What synced Steam data currently says about a language: the newer of the applied Steam evidence
 * and a verified snapshot (a "listed" language, or a full "storebrowse" list without it).
 * Expects evidence sorted from newest to oldest.
 */
export function steamLanguageVerdict(
  game: Pick<Game, 'steam'>, language: Language, snapshot: SteamFact | undefined, evidence: Evidence[],
): SteamVerdict | undefined {
  const appId = game.steam?.appId?.toString();
  const steam = snapshot && appId && snapshot.appId === appId && matchesSteamApp(snapshot.sourceUrl, appId)
    ? snapshot : undefined;
  const steamEvidence = evidence.find(item => item.field === `localization.${language}`
    && item.appliedAt && item.decisionAt && item.source.provider === 'steam'
    && matchesSteamApp(item.source.url, appId) && item.observedValue !== 'unknown');
  const steamState = steam?.states[language];
  const steamVerified = steamState === 'listed' || (steamState === 'not_listed' && steam?.languageSource === 'storebrowse');
  if (steamEvidence && (!steamVerified || !steam
      || Date.parse(steamEvidence.source.checkedAt) > Date.parse(steam.checkedAt))) {
    const { observedValue: state, source: { checkedAt, url: sourceUrl } } = steamEvidence;
    return { state, checkedAt, sourceUrl };
  }
  if (steam && steamVerified) return { state: steamState, checkedAt: steam.checkedAt, sourceUrl: steam.sourceUrl };
}

function languageFact(game: Game, language: Language, snapshot: SteamFact | undefined, evidence: Evidence[]) {
  if (game.localization?.[language] !== 'available') return;

  const steam = steamLanguageVerdict(game, language, snapshot, evidence);
  if (steam?.state === 'listed') {
    return { sourceUrl: steam.sourceUrl, observedOn: steam.checkedAt.slice(0, 10), provider: 'Steam' };
  }

  const other = evidence.find(item => item.field === `localization.${language}`
    && item.appliedAt && item.decisionAt && item.source.provider !== 'steam');
  if (other?.observedValue === 'listed') {
    return { sourceUrl: other.source.url, observedOn: other.source.checkedAt.slice(0, 10), provider: 'джерело каталогу' };
  }
}

function automaticClaims(
  game: Game, snapshot: SteamFact | undefined, evidence: Evidence[], review?: CuratorReview, curatorCheckedAt?: string | null,
  kuli?: KuliPage, kuliCheckedAt?: string | null,
): ClaimContent[] {
  const claims: ClaimContent[] = [];
  // The curator's review counts only while it is about the game's current Steam app.
  if (review && game.steam?.appId != null && review.appId === String(game.steam.appId)) {
    claims.push({
      ...curatorStatements[review.rating],
      description: review.text || 'Куратор залишив оцінку без тексту.',
      sourceUrl: review.reviewUrl ?? review.sourceUrl,
      observedOn: review.reviewedOn ?? curatorCheckedAt?.slice(0, 10) ?? '',
      origin: 'automatic',
    });
  }
  for (const language of ['uk', 'ru'] as const) {
    const fact = languageFact(game, language, snapshot, evidence);
    if (!fact) continue;
    claims.push({
      reason: `${language}_localization`, assessment: language === 'uk' ? 'positive' : 'warning',
      description: `Підтверджено підтримку мови. Джерело · ${fact.provider}.`,
      sourceUrl: fact.sourceUrl, observedOn: fact.observedOn, origin: 'automatic',
    });
  }
  // КУЛІ adds a second source to the same statement and says more about the translation; it confirms only
  // a localization the catalog already has.
  if (kuli && kuliCheckedAt && game.localization?.uk === 'available') {
    claims.push({
      reason: 'uk_localization', assessment: 'positive',
      description: `${kuli.summary}. Джерело · КУЛІ.`,
      sourceUrl: kuli.url, observedOn: kuliCheckedAt.slice(0, 10), origin: 'automatic',
    });
  }
  for (const region of game.regionalAvailability ?? []) {
    // A store page that no longer works says nothing about the game's availability now.
    const link = game.links?.find(item => item.id === region.linkId && item.public && !item.inactive && item.roles.includes('distribution'));
    if (!link) continue;
    for (const key of ['access', 'purchase'] as const) {
      const status = region.regions.ru[key];
      if (status !== 'available' && status !== 'unavailable') continue;
      const match = evidence.find(item =>
        item.field === `regionalAvailability.ru.${key}` && item.linkId === link.id && item.decisionAt
      );
      // A decided observation wins; without one, a fresh Steam check of this game's own Steam page confirms.
      const appId = game.steam?.appId?.toString();
      const steamRegion = !match && snapshot?.regions && appId && snapshot.appId === appId
        && matchesSteamApp(snapshot.sourceUrl, appId) && matchesSteamApp(link.url, appId)
        && snapshot.regions.ru[key] === status ? snapshot.regions : undefined;
      const source = match?.observedValue === status ? { url: match.source.url, checkedAt: match.source.checkedAt }
        : steamRegion ? { url: snapshot!.sourceUrl, checkedAt: steamRegion.checkedAt } : undefined;
      if (!source) continue;
      const available = status === 'available';
      claims.push({
        reason: available ? 'ru_region_available' : 'ru_region_unavailable',
        assessment: available ? 'warning' : 'positive',
        summary: `${key === 'access' ? 'Доступ' : 'Придбання'} · ${link.label}`,
        description: available ? 'Доступно в російському регіоні.' : 'Недоступно в російському регіоні.',
        sourceUrl: source.url, observedOn: source.checkedAt.slice(0, 10), origin: 'automatic',
      });
    }
  }
  return claims;
}

function claimSourceKey(reason: string, url: string) {
  if (reason === 'uk_localization' || reason === 'ru_localization') {
    const link = URL.parse(url);
    // Steam links to the same language table with or without the title in the URL.
    if (link?.origin === 'https://store.steampowered.com') {
      const appId = link.pathname.match(/^\/app\/(\d+)(?:\/[^/]+)?\/?$/)?.[1];
      if (appId) return `${link.origin}/app/${appId}/${link.search}${link.hash}`;
    }
  }
  return url;
}

function addClaimSource(row: WarningRow, claim: ClaimContent) {
  const key = claimSourceKey(row.reason, claim.sourceUrl);
  let source = row.sources.find(item => claimSourceKey(row.reason, item.url) === key);
  if (!source) {
    source = { url: claim.sourceUrl, observations: [] };
    row.sources.push(source);
  }
  const summary = claim.summary === row.summary ? undefined : claim.summary;
  const { description, observedOn, origin } = claim;
  const unproven = claim.unproven || undefined;
  if (!source.observations.some(item => item.summary === summary && item.description === description
      && item.observedOn === observedOn && item.origin === origin && item.unproven === unproven)) {
    source.observations.push({ summary, description, observedOn, origin, ...(unproven ? { unproven } : {}) });
  }
}

export function scoreWarnings(
  games: Game[],
  developers: { id: string; name?: string; slug?: string }[],
  claims: Claim[],
  standards: WarningStandard[],
  steam: Record<string, SteamFact> = {},
  evidence: Evidence[] = [],
  memberships: Membership[] = [],
  curator: { checkedAt?: string | null; entries: Record<string, CuratorReview> } = { entries: {} },
  kuli: KuliPages = { entries: {} },
) {
  const standardById = new Map(standards.map(standard => [standard.id, standard]));
  const confirmed = new Map<string, Claim[]>();
  for (const claim of claims) {
    if (claim.status !== 'confirmed') continue;
    const key = `${claim.kind}:${claim.subjectId}`;
    const list = confirmed.get(key) ?? [];
    list.push(claim);
    confirmed.set(key, list);
  }

  function ownRows(entries: ClaimContent[]): WarningRow[] {
    const rows: WarningRow[] = [];
    const byStandard = new Map<string, WarningRow>();
    const fullPoints = new Map<WarningRow, number>();
    for (const entry of entries) {
      const standard = standardById.get(entry.reason);
      if (entry.reason !== 'other' && !standard) continue;
      const existing = byStandard.get(entry.reason);
      if (existing) {
        addClaimSource(existing, entry);
        if (!entry.unproven) existing.unproven = false;
        continue;
      }
      const assessment = standard?.assessment ?? entry.assessment;
      const points = standard?.points ?? entry.points
        ?? (defaultClaimPoints as Record<string, number>)[assessment] ?? 0;
      const row: WarningRow = {
        reason: entry.reason, assessment, points: 0, unproven: Boolean(entry.unproven), counted: true,
        summary: standard?.label ?? entry.summary ?? '', sources: [],
      };
      fullPoints.set(row, points);
      addClaimSource(row, entry);
      if (standard) byStandard.set(entry.reason, row);
      rows.push(row);
    }
    for (const row of rows) row.points = row.unproven ? 0 : fullPoints.get(row)!;
    rows.sort((a, b) => b.points - a.points);
    return rows;
  }

  function relatedRows(rows: WarningRow[], polarities: Set<string>) {
    return rows.filter(row => polarities.has(polarityOf(row.assessment))).map(row => ({ ...row }));
  }

  function buildRating(rows: WarningRow[], related: RelatedWarnings[]): WarningRating {
    // The same standard statement adds its points once: the first row with the most points counts.
    const all = [...rows, ...related.flatMap(item => item.rows)];
    const winners = new Map<string, WarningRow>();
    all.forEach((row, index) => {
      const key = row.reason === 'other' ? `other:${index}` : row.reason;
      const best = winners.get(key);
      if (!best || row.points > best.points) winners.set(key, row);
    });
    const counted = new Set(winners.values());
    let positivePoints = 0;
    let negativePoints = 0;
    for (const row of all) {
      row.counted = counted.has(row);
      if (!row.counted) continue;
      const polarity = polarityOf(row.assessment);
      if (polarity === 'positive') positivePoints += row.points;
      else if (polarity === 'negative') negativePoints += row.points;
    }
    const severity = negativePoints >= criticalPoints ? 'critical'
      : all.some(row => polarityOf(row.assessment) === 'negative') ? 'warning' : null;
    return { rows, related, positivePoints, negativePoints, balance: positivePoints - negativePoints, severity };
  }

  const evidenceByGame = new Map<string, Evidence[]>();
  for (const item of [...evidence].sort((a, b) => Date.parse(b.source.checkedAt) - Date.parse(a.source.checkedAt))) {
    const list = evidenceByGame.get(item.gameId) ?? [];
    list.push(item);
    evidenceByGame.set(item.gameId, list);
  }

  const gameRows = new Map<string, WarningRow[]>();
  const confirmedGameReasons = new Map<string, Set<string>>();
  for (const game of games) {
    const manual = confirmed.get(`game:${game.id}`) ?? [];
    const review = Object.hasOwn(curator.entries, game.id) ? curator.entries[game.id] : undefined;
    const kuliPage = Object.hasOwn(kuli.entries, game.id) ? kuli.entries[game.id] : undefined;
    const facts = automaticClaims(
      game, steam[game.id], evidenceByGame.get(game.id) ?? [], review, curator.checkedAt, kuliPage, kuli.checkedAt,
    );
    const statements = [...manual, ...facts];
    confirmedGameReasons.set(game.id, new Set(statements.map(row => row.reason)));
    const russianCounts = countsRussianLocalization(game);
    gameRows.set(game.id, ownRows(statements.filter(row => row.reason !== 'ru_localization' || russianCounts)));
  }
  const developerRows = new Map(developers.map(developer =>
    [developer.id, ownRows(confirmed.get(`developer:${developer.id}`) ?? [])]));

  const byGame = new Map<string, WarningRating>();
  for (const game of games) {
    const related: RelatedWarnings[] = [];
    for (const id of new Set(game.developerIds)) {
      const developer = developers.find(item => item.id === id);
      const rows = relatedRows(developerRows.get(id) ?? [], relatedPolarities.developerToGame);
      if (developer && rows.length) {
        related.push({ kind: 'developer', id, title: developer.name ?? id, slug: developer.slug ?? id, rows });
      }
    }
    // Warnings about how the developer works, found on its other games (one step: game → developer → its games).
    const siblings = new Map<string, RelatedWarnings>();
    for (const id of new Set(game.developerIds)) {
      const developer = developers.find(item => item.id === id);
      if (!developer) continue;
      for (const other of games) {
        if (other.id === game.id || !other.developerIds.includes(id)) continue;
        const rows = gameRows.get(other.id)!.filter(row => polarityOf(row.assessment) === 'negative'
          && standardById.get(row.reason)?.spreadsToDeveloperGames).map(row => ({ ...row }));
        if (!rows.length) continue;
        const via = { id, title: developer.name ?? id, slug: developer.slug ?? id };
        const known = siblings.get(other.id);
        if (known) known.via!.push(via);
        else siblings.set(other.id, {
          kind: 'game', id: other.id, title: other.title || other.originalTitle || other.slug, slug: other.slug, rows, via: [via],
        });
      }
    }
    related.push(...siblings.values());
    byGame.set(game.id, buildRating(gameRows.get(game.id)!.map(row => ({ ...row })), related));
  }

  const byDeveloper = new Map<string, WarningRating>();
  for (const developer of developers) {
    const related: RelatedWarnings[] = [];
    const memberIds = new Set(memberships.filter(item => item.organizationId === developer.id).map(item => item.personId));
    for (const id of memberIds) {
      const member = developers.find(item => item.id === id);
      const rows = relatedRows(developerRows.get(id) ?? [], relatedPolarities.memberToStudio);
      if (member && rows.length) {
        related.push({ kind: 'member', id, title: member.name ?? id, slug: member.slug ?? id, rows });
      }
    }
    for (const game of games) {
      if (!game.developerIds.includes(developer.id)) continue;
      const rows = relatedRows(gameRows.get(game.id)!, relatedPolarities.gameToDeveloper);
      if (rows.length) {
        related.push({
          kind: 'game', id: game.id, title: game.title || game.originalTitle || game.slug, slug: game.slug, rows,
        });
      }
    }
    byDeveloper.set(developer.id, buildRating(developerRows.get(developer.id)!.map(row => ({ ...row })), related));
  }
  return { byGame, byDeveloper, confirmedGameReasons };
}

export function getUkrainianLocalization(status: string | undefined, rating: WarningRating | undefined) {
  const claim = rating?.rows.find(row => row.reason === 'uk_localization');
  return { status: claim ? 'available' : status ?? 'not_collected', claim };
}
