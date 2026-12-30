// Fields an edit may change, with their Ukrainian labels. Shared by the review queue and the public edit history.
export const editableFields = {
  game: {
    title:"Українська назва",originalTitle:"Оригінальна назва",titleTranslation:"Переклад назви",synonyms:"Синоніми",developerIds:"Основні розробники",
    releaseStatus:"Статус релізу",engine:"Рушій",engineVersion:"Версія рушія",year:"Рік виходу",
    "dates.firstKnown":"Перші відомості", "dates.lastActivity":"Остання активність", "dates.releaseMilestone":"Релізний рубіж",
    genres:"Жанри",adultContent:"Вміст",trash:"Треш",covers:"Обкладинка","localization.uk":"Українська локалізація",
    "localization.ru":"Російська локалізація",links:"Посилання",regionalAvailability:"Регіональна доступність",
    sourceDescriptions:"Описи з джерел",steam:"Steam",ratings:"Оцінки з інших джерел",
  },
  developer: {name:"Назва",country:"Країна",type:"Тип",war:"Воєнний контекст",aliases:"Псевдоніми",links:"Посилання",avatar:"Аватар",profile:"Опис каталогу",
    sourceDescriptions:"Описи з джерел"},
  description: {text:"Опис каталогу"},
  steamDescription: {entry:"Короткий опис Steam"},
};

/** Labels of history fields: description edits are stored on their game under their own field names. */
export const historyFieldLabels = {
  ...editableFields.game, ...editableFields.developer,
  catalogDescription: "Опис каталогу", steamDescription: "Короткий опис Steam",
  // Before covers had three sources, a game had a single «cover».
  cover: "Обкладинка",
  // Early edits (restored from the panel's copies): a new record's ID and address, all the dates as one field.
  id: "Ідентифікатор", slug: "Адреса сторінки", dates: "Дати",
  // Early edits changed both localizations as one field.
  localization: "Локалізація",
};

/** Description edits belong to their game; their single field gets a name of its own in the history. */
const historyFieldNames = {description: {text: "catalogDescription"}, steamDescription: {entry: "steamDescription"}};

/** The record an edit changes: description edits change their game. */
export function historySubject(kind, recordId) {
  return {kind: kind === "developer" ? "developer" : "game", id: recordId};
}

/** History name of a field changed by an edit of the given kind. */
export function historyFieldName(kind, field) {
  return historyFieldNames[kind]?.[field] ?? field;
}
