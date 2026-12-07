// Typical roles of people in a team or a game, so that the same work is named the same way everywhere.
// A record stores the keys; a role that is not here can still be written as its own text.
export const roleGroups = {
  lead: "Керування",
  design: "Дизайн",
  code: "Програмування",
  text: "Текст",
  art: "Арт",
  animation: "Анімація",
  sound: "Звук",
  localization: "Локалізація",
  other: "Інше",
};

export const typicalRoles = {
  project_management: {label: "Менеджмент проєкту", group: "lead"},
  producer: {label: "Продюсування", group: "lead"},
  game_design: {label: "Ігровий дизайн", group: "design"},
  level_design: {label: "Дизайн рівнів", group: "design"},
  ui_design: {label: "UI/UX-дизайн", group: "design"},
  programming: {label: "Програмування", group: "code"},
  writing: {label: "Сценарій", group: "text"},
  editing: {label: "Редагування тексту", group: "text"},
  art: {label: "2D-арт", group: "art"},
  art3d: {label: "3D-арт", group: "art"},
  pixel_art: {label: "Піксель-арт", group: "art"},
  character_design: {label: "Дизайн персонажів", group: "art"},
  backgrounds: {label: "Фони", group: "art"},
  ui_art: {label: "UI-арт", group: "art"},
  animation2d: {label: "2D-анімація", group: "animation"},
  animation3d: {label: "3D-анімація", group: "animation"},
  music: {label: "Музика", group: "sound"},
  sound_design: {label: "Звуковий дизайн", group: "sound"},
  voice: {label: "Озвучення", group: "sound"},
  translation: {label: "Переклад і локалізація", group: "localization"},
  testing: {label: "Тестування", group: "other"},
  community: {label: "Маркетинг і спільнота", group: "other"},
};

export const isTypicalRole = role => Object.hasOwn(typicalRoles, role);

/** Label of a stored role: the typical role's name, or the text of a role written by hand. */
export const roleLabel = role => isTypicalRole(role) ? typicalRoles[role].label : String(role ?? "");

/**
 * Readable roles of a membership or credit, e.g. «2D-арт, Дизайн персонажів (дизайн Аделіни)»;
 * a former member is marked as such.
 */
export function rolesText(record, {former = true} = {}) {
  const roles = (record?.roles ?? []).map(roleLabel).join(", ");
  const note = record?.note ? ` (${record.note})` : "";
  return `${roles}${note}${former && record?.former ? " · колишній учасник" : ""}`;
}

/** Hand-written roles from a comma-separated text; typical roles typed by name become their keys. */
export function parseCustomRoles(text) {
  const byLabel = new Map(Object.entries(typicalRoles).map(([key, role]) => [role.label.toLocaleLowerCase("uk-UA"), key]));
  return String(text ?? "").split(",").map(part => part.replace(/\s+/g, " ").trim()).filter(Boolean)
    .map(part => byLabel.get(part.toLocaleLowerCase("uk-UA")) ?? part);
}
