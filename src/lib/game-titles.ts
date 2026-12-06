
interface GameName {
    title: string;
    originalTitle: string;
}

export function getGameTitles(game: GameName) {
    const ukrainian = game.title.trim();
    const original = game.originalTitle.trim();

    const primary = ukrainian || original || "Без назви";

    const secondary =
        ukrainian &&
            original &&
            ukrainian.toLocaleLowerCase("uk-UA") !==
            original.toLocaleLowerCase("uk-UA")
            ? original
            : null;

    return { primary, secondary };
}
