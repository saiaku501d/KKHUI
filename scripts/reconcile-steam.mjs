
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));

const pathOf = (path) => join(root, path);

async function readJson(path) {
    return JSON.parse(
        await readFile(pathOf(path), "utf8")
    );
}

async function saveJson(path, data) {
    const target = pathOf(path);

    await mkdir(dirname(target), {
        recursive: true,
    });

    await writeFile(
        target,
        JSON.stringify(data, null, 2) + "\n",
        "utf8"
    );
}

const games = await readJson("src/data/games.json");

const steam = await readJson(
    "data/derived/steam-facts.json"
);

if (!steam.entries || typeof steam.entries !== "object") {
    throw new Error("У steam-facts.json немає entries");
}

const suggestions = [];
const skipped = [];

const languages = {
    uk: "Українська",
    ru: "Російська",
};

for (const game of games) {
    if (game.steam?.appId == null) continue;

    const fact = steam.entries[game.id];

    if (
        !fact ||
        String(fact.appId) !== String(game.steam.appId)
    ) {
        skipped.push(game.id);
        continue;
    }

    for (const [language, label] of Object.entries(languages)) {
        const current = game.localization[language];
        const observed = fact.states?.[language];

        let kind = null;

        if (observed === "listed") {
            if (
                current === "not_collected" ||
                current === "unknown"
            ) {
                kind = "new_evidence";
            }

            if (current === "unavailable") {
                kind = "disagreement";
            }
        }

        if (
            observed === "not_listed" && fact.languageSource === "storebrowse" &&
            current === "available"
        ) {
            kind = "source_difference";
        }

        if (!kind) continue;

        suggestions.push({
            id: `steam-localization:${game.id}:${language}`,

            source: "steam",
            kind,
            reviewStatus: "needs_review",

            gameId: game.id,
            gameTitle: game.title,

            field: `localization.${language}`,
            fieldLabel: `${label} локалізація`,

            currentValue: current,
            observedValue: observed,

            sourceUrl: fact.sourceUrl,
            checkedAt: fact.checkedAt,
        });
    }
}

const report = {
    generatedAt: new Date().toISOString(),
    suggestions,
    skipped,
};

await saveJson(
    "data/review/steam-suggestions.json",
    report
);

console.log(
    `Пропозицій для перевірки: ${suggestions.length}`
);

console.log(
    `Ігор без відповідних даних Steam: ${skipped.length}`
);

for (const item of suggestions) {
    console.log(
        `[${item.kind}] ${item.gameTitle}: ` +
        `${item.fieldLabel} — ` +
        `${item.currentValue} / Steam: ${item.observedValue}`
    );
}
