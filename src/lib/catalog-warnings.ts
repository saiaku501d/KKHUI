import { z } from 'zod';
import claims from '../data/warning-claims.json';
import standards from '../data/warning-standards.json';
import games from '../data/games.json';
import developers from '../data/developers.json';
import evidence from '../data/evidence.json';
import steam from '../../data/derived/steam-facts.json';
import curatorReviews from '../../data/external/steam-curator.json';
import { curatorSnapshotSchema } from '../../scripts/steam-curator-core.mjs';
import { standardsIssues, warningClaimSchemaFor, warningStandardSchema } from '../../scripts/warning-claims-core.mjs';
import { scoreWarnings } from './warning-scores';
import { kuliPages } from './kuli';
import { pageMemberships } from './participation';
import type { CuratorReview } from './warning-scores';

export const warningStandards = z.array(warningStandardSchema).parse(standards);
const issues = standardsIssues(warningStandards);
if (issues.length) throw new Error(issues.join('\n'));

const validatedClaims = z.array(warningClaimSchemaFor(warningStandards)).parse(claims);
export const catalogWarnings = scoreWarnings(
  games, developers, validatedClaims, warningStandards, steam.entries, evidence, pageMemberships(),
  // The schema checks the ratings against the curator's review types.
  curatorSnapshotSchema.parse(curatorReviews) as { checkedAt: string | null; entries: Record<string, CuratorReview> },
  kuliPages,
);
