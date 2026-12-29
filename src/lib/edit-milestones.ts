// Edits that mean something in the catalog's own story — the very first, the first through the public form, the first
// from someone other than the editor: a golden badge on «Долучитися», on the edit's page and a star in the side panel
// of edits. A milestone names a visitor's suggestion by its public number (`ref`: every part of it and every state of
// it — waiting, applied, rejected — carries the badge) or one applied edit by its ID in the history (`edit`).
// src/data/edit-milestones.json, checked by the data check.
import milestones from '../data/edit-milestones.json' with { type: 'json' };

export type Milestone = { ref?: string; edit?: string; label: string; about: string };

export const editMilestones = milestones as Milestone[];
const byRef = new Map(editMilestones.flatMap(item => (item.ref ? [[item.ref, item] as const] : [])));
const byEdit = new Map(editMilestones.flatMap(item => (item.edit ? [[item.edit, item] as const] : [])));

/** The milestone of a suggestion's number, if it is one. */
export const milestoneOf = (ref?: string | null): Milestone | undefined => (ref ? byRef.get(ref) : undefined);

/** The milestone of an applied edit: its own, or its suggestion's. */
export const milestoneFor = (entry: { id?: string; ref?: string | null }): Milestone | undefined =>
  (entry.id ? byEdit.get(entry.id) : undefined) ?? milestoneOf(entry.ref);
