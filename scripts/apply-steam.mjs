
import { readFile, writeFile, copyFile, rename, rm, mkdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const pathOf = (relative) => join(root, relative);

async function readJson(relative) {
    return JSON.parse(await readFile(pathOf(relative), "utf8"));
}

async function saveJson(relative, data) {
    const target = pathOf(relative);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, JSON.stringify(data, null, 2) + "\n", "utf8");
}

function fingerprint(item) {
    const relevant = {
        source: item.source,
        kind: item.kind,
        gameId: item.gameId,
        field: item.field,
        currentValue: item.currentValue,
        observedValue: item.observedValue,
        sourceUrl: item.sourceUrl,
    };

    return createHash("sha256")
        .update(JSON.stringify(relevant))
        .digest("hex");
}

const games = await readJson("src/data/games.json");
const suggestionsFile = await readJson("data/review/steam-suggestions.json");
const decisionsFile = await readJson("data/review/steam-decisions.json");
const factsFile = await readJson("data/derived/steam-facts.json");

const suggestions = suggestionsFile.suggestions;
if (!Array.isArray(suggestions)) {
    throw new Error("Некоректний файл steam-suggestions.json");
}

function check(item) {
    const decision = decisionsFile.decisions?.[item.id];
    if (decision?.verdict !== "accepted") {
        return { error: "Не прийнято редактором" };
    }

    if (decision.fingerprint !== fingerprint(item)) {
        return { error: "Пропозиція змінилася після прийняття" };
    }

    if (item.source !== "steam" || item.observedValue !== "listed") {
        return {
            error: "Автоматичне перенесення цього типу даних заборонене"
        };
    }

    const match = /^localization\.(uk|ru)$/.exec(item.field);
    if (!match) {
        return { error: "Непідтримуване поле" };
    }

    const language = match[1];

    const game = games.find((entry) => entry.id === item.gameId);
    if (!game) {
        return { error: "Гру не знайдено" };
    }

    if (game.localization?.[language] !== item.currentValue) {
        return {
            error: "Поточні дані гри вже відрізняються від пропозиції"
        };
    }

    if (!["not_collected", "unknown", "unavailable"].includes(item.currentValue)) {
        return {
            error: "Поточний статус не допускає такого застосування"
        };
    }

    const fact = factsFile.entries?.[game.id];

    if (
        !fact ||
        String(fact.appId) !== String(game.steam?.appId) ||
        fact.states?.[language] !== "listed" ||
        fact.sourceUrl !== item.sourceUrl
    ) {
        return {
            error: "Нормалізовані дані Steam не підтверджують пропозицію"
        };
    }

    return {
        game,
        language,
        oldValue: item.currentValue,
        newValue: "available",
        decision
    };
}

const [command = "list", id] = process.argv.slice(2);

if (command === "list") {
    const accepted = suggestions.filter(
        (item) =>
            decisionsFile.decisions?.[item.id]?.verdict === "accepted"
    );

    if (!accepted.length) {
        console.log("Немає активних прийнятих пропозицій.");
    }

    for (const item of accepted) {
        const result = check(item);

        console.log(`\n${item.id}`);

        console.log(
            result.error
                ? `  Заблоковано: ${result.error}`
                : `  Готово до перевірки: ${item.currentValue} → available`
        );
    }

} else if (command === "preview" || command === "write") {
    if (!id) {
        throw new Error("Вкажи ID пропозиції");
    }

    const item = suggestions.find((entry) => entry.id === id);

    if (!item) {
        throw new Error("Пропозицію не знайдено серед актуальних");
    }

    const result = check(item);

    if (result.error) {
        throw new Error(result.error);
    }

    console.log(`Гра: ${result.game.title} (${result.game.id})`);
    console.log(`Поле: localization.${result.language}`);
    console.log(`Зміна: ${result.oldValue} → ${result.newValue}`);
    console.log(`Steam: ${item.sourceUrl}`);
    console.log(`Перевірено: ${item.checkedAt}`);

    console.log(
        "УВАГА: зазначення мови у Steam — це свідчення, " +
        "а не незалежна перевірка локалізації."
    );

    if (command === "preview") {
        console.log(
            `Для свідомого підтвердження: ` +
            `npm run apply:steam -- write ${id}`
        );

    } else {
        const now = new Date().toISOString();
        const stamp = now.replace(/[:.]/g, "-");
        const backupRelative = `data/backups/games-${stamp}.json`;
        const gamesRelative = "src/data/games.json";
        const gamesPath = pathOf(gamesRelative);
        const tempPath = `${gamesPath}.${process.pid}.tmp`;

        await mkdir(
            dirname(pathOf(backupRelative)),
            { recursive: true }
        );

        await copyFile(
            gamesPath,
            pathOf(backupRelative)
        );

        result.game.localization[result.language] = result.newValue;

        try {
            await writeFile(
                tempPath,
                JSON.stringify(games, null, 2) + "\n",
                "utf8"
            );

            await rename(tempPath, gamesPath);
        } finally {
            await rm(tempPath, { force: true });
        }

        const auditRelative = "data/review/steam-applied.json";
        let audit;

        try {
            audit = await readJson(auditRelative);
        } catch (error) {
            if (error.code !== "ENOENT") {
                throw error;
            }

            audit = {
                version: 1,
                entries: []
            };
        }

        audit.entries.push({
            id: item.id,
            gameId: item.gameId,
            field: item.field,
            before: result.oldValue,
            after: result.newValue,
            appliedAt: now,
            sourceUrl: item.sourceUrl,
            sourceCheckedAt: item.checkedAt,
            decisionAt: result.decision.decidedAt,
            note: result.decision.note,
            backup: backupRelative
        });

        await saveJson(auditRelative, audit);

        console.log(
            `Збережено. Резервна копія: ${backupRelative}`
        );
    }

} else {
    throw new Error(
        "Команди: list | preview <id> | write <id>"
    );
}
