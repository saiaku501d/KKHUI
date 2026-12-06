// Fields an edit may change, with their Ukrainian labels. Shared by the review queue and the public edit history.
export const editableFields = {
  game: {
    title:"Українська назва",originalTitle:"Оригінальна назва",developerIds:"Основні розробники",
    releaseStatus:"Статус релізу",engine:"Рушій",year:"Рік виходу",
    "dates.firstKnown":"Перші відомості", "dates.lastActivity":"Остання активність", "dates.releaseMilestone":"Релізний рубіж",
    genres:"Жанри",cover:"Обкладинка","localization.uk":"Українська локалізація",
    "localization.ru":"Російська локалізація",links:"Посилання",regionalAvailability:"Регіональна доступність",
    sourceDescriptions:"Описи з джерел",steam:"Steam",
  },
  developer: {name:"Назва",country:"Країна",type:"Тип",aliases:"Псевдоніми",links:"Посилання",avatar:"Аватар",profile:"Профіль",
    sourceDescriptions:"Описи з джерел"},
  description: {text:"Опис каталогу"},
  steamDescription: {entry:"Короткий опис Steam"},
};

/** Labels of history fields: description edits are stored on their game under their own field names. */
export const historyFieldLabels = {
  ...editableFields.game, ...editableFields.developer,
  catalogDescription: "Опис каталогу", steamDescription: "Короткий опис Steam",
};
