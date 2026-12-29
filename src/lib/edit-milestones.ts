// Edits that mean something in the catalog's own story — the first through the public form, the first from someone
// other than the editor: a golden badge on «Долучитися», on the edit's page and a star in the side panel of edits.
// By the suggestion's public number, so every part of it (a game's fields and its description) and every state of it
// (waiting, applied, rejected) carries the badge. src/data/edit-milestones.json, checked by the data check.
import milestones from '../data/edit-milestones.json' with { type: 'json' };

export type Milestone = { ref: string; label: string; about: string };

export const editMilestones = milestones as Milestone[];
const byRef = new Map(editMilestones.map(item => [item.ref, item]));

/** The milestone of a suggestion's number, if it is one. */
export const milestoneOf = (ref?: string | null): Milestone | undefined => (ref ? byRef.get(ref) : undefined);
