
export const releaseLabels: Record<string, string> = {
    released: "Вийшла",
    in_development: "У розробці",
    announced: "Анонсована",
    early_access: "Ранній доступ",
    cancelled: "Скасована",
    unknown: "Невідомо",
    not_collected: "Не перевірено",
};

export const availabilityLabels: Record<string, string> = {
    available: "Є",
    unavailable: "Немає",
    unknown: "Невідомо",
    not_collected: "Не перевірено",
};

export const linkRoleLabels: Record<string, string> = {
    distribution: "Майданчики",
    support: "Підтримка",
    community: "Спільноти",
    official: "Офіційні ресурси",
    hub: "Збірки посилань",
    reference: "Джерела",
    other: "Інше",
};

export const regionalStatusLabels: Record<string, string> = {
    available: "Доступно",
    unavailable: "Недоступно",
    unknown: "Невідомо",
    not_collected: "Не перевірено",
    not_applicable: "Не застосовується",
};

export const accessModelLabels: Record<string, string> = {
    free: "Безкоштовно",
    purchase: "Придбання",
    donation: "Добровільна оплата",
    subscription: "Підписка",
    unknown: "Спосіб отримання невідомий",
};

/** What kind of adult game it is (field adultContent.level). */
export const adultContentLabels: Record<string, string> = {
  explicit: 'Відверта',
  erotic: 'Еротична',
};
/** adultContent.unconfirmed: the sources do not say clearly how explicit the game is. */
export const adultUnconfirmedLabel = 'Не підтверджено';

/**
 * How a game is classed (docs/decisions.md): first by what it shows, as age ratings and Steam's content survey do
 * («Adult Only Sexual Content» vs «Some / Frequent Nudity or Sexual Content»), then by how central it is.
 * Short texts for the badge's hint, the catalog filter and the editor.
 */
export const adultContentDescriptions: Record<string, string> = {
  explicit: 'Відверто показує статеві акти; сексуальні сцени — суть гри: до них ведуть сюжет, прогрес чи нагороди.',
  erotic: 'Оголеність, сексуальні теми й натяки або завуальовані сцени (кадр, затемнення, цензура); гра зосереджена на іншому — сюжеті чи ґеймплеї.',
};
export const adultUnconfirmedDescription = 'Джерела (часто описи в крамницях) не кажуть однозначно, наскільки відвертий вміст гри: позначку може бути змінено.';

/**
 * A developer in the context of the war (field war.status): serving in the military, fallen, or otherwise harmed
 * (wounded, in captivity, lost home). The home page will honour them in a block of its own.
 */
export const warStatusLabels: Record<string, string> = {
  military: 'Військовий / військова',
  fallen: 'Загиблий / загибла',
  affected: 'Постраждалий / постраждала',
};
