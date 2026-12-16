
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
/** What a developer of the catalog is. */
export const developerTypeLabels: Record<string, string> = {
  person: 'Окремий розробник',
  studio: 'Студія',
  team: 'Команда',
  unknown: 'Не встановлено',
};

export const adultContentLabels: Record<string, string> = {
  explicit: 'Відверта',
  erotic: 'Еротична',
};
/**
 * A game made with the least effort for hype or a quick sale (field trash): stock assets, little game, a meme or a
 * provocation as its wrapper. The catalog keeps it, but hides it by default.
 */
export const trashLabel = 'Треш';
export const trashDescription = 'Зроблена абияк — заради хайпу чи швидкого продажу: шаблонні ассети, мінімум гри, мем чи провокація замість змісту. У каталозі прихована за замовчуванням.';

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
 * (wounded, in captivity, lost home or loved ones). Named by the state, not the person, so that the words have no
 * gender. Shown on the developer's page and in «Пам'ять і вдячність» on the home page.
 */
export const warStatusLabels: Record<string, string> = {
  military: 'У лавах Сил оборони',
  fallen: 'Вічна пам\'ять',
  affected: 'Поранення чи втрати',
};
