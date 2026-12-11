interface GameName {
    title: string;
    originalTitle: string;
    /** An unofficial translation of the title, for readers (not a Ukrainian title). */
    titleTranslation?: string;
}

const same = (a: string, b: string) => a.toLocaleLowerCase("uk-UA") === b.toLocaleLowerCase("uk-UA");

/**
 * The names a game page shows: the main one (Ukrainian, else original), the original under a Ukrainian one, and
 * the translation of the title only when there is no Ukrainian title — it helps understand the name, it is not one.
 */
export function getGameTitles(game: GameName) {
    const ukrainian = game.title.trim();
    const original = game.originalTitle.trim();
    const translationText = game.titleTranslation?.trim() ?? "";

    const primary = ukrainian || original || "Без назви";

    const secondary = ukrainian && original && !same(ukrainian, original) ? original : null;

    const translation = !ukrainian && translationText && !same(translationText, primary) ? translationText : null;

    return { primary, secondary, translation };
}
