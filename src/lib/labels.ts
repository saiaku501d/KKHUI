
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
