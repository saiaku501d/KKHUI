
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const suggestionsPath = fileURLToPath(
    new URL("../data/review/steam-suggestions.json", import.meta.url),
);

const decisionsPath = fileURLToPath(
    new URL("../data/review/steam-decisions.json", import.meta.url),
);

async function readJson(path, fallback) {
    try {
        return JSON.parse(await readFile(path, "utf8"));
    } catch (error) {
        if (error.code === "ENOENT" && fallback !== undefined) {
            return fallback;
        }
        throw error;
    }
}

async function saveJson(path, value) {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(
        path,
        JSON.stringify(value, null, 2) + "\n",
        "utf8",
    );
}

// Ідентифікатор конкретного стану пропозиції.
// Дата перевірки не впливає на нього.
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

// Читаємо актуальні пропозиції
const source = await readJson(suggestionsPath);

if (!Array.isArray(source.suggestions)) {
    throw new Error(
        "steam-suggestions.json: очікується масив suggestions",
    );
}

// Читаємо раніше збережені рішення
const stored = await readJson(decisionsPath, {
    version: 1,
    decisions: {},
});

const suggestions = new Map(
    source.suggestions.map((item) => [item.id, item]),
);

const [command = "list", id, ...noteParts] =
    process.argv.slice(2);

// Визначаємо поточний стан пропозиції
function stateFor(item) {
    const decision = stored.decisions[item.id];

    if (!decision) {
        return "Очікує перевірки";
    }

    if (decision.fingerprint !== fingerprint(item)) {
        return "ПОТРІБНА ПОВТОРНА ПЕРЕВІРКА";
    }

    return decision.verdict === "accepted"
        ? "Прийнято"
        : "Відхилено";
}

// Список пропозицій
if (command === "list") {
    if (source.suggestions.length === 0) {
        console.log("Пропозицій наразі немає.");
    }

    for (const item of source.suggestions) {
        console.log(`\n[${stateFor(item)}] ${item.id}`);
        console.log(
            `  ${item.gameTitle} — ${item.fieldLabel}`,
        );
        console.log(
            `  Каталог: ${item.currentValue}; ` +
            `Steam: ${item.observedValue}`,
        );
    }
}

// Прийняття, відхилення та скидання
else if (
    ["accept", "reject", "reset"].includes(command)
) {
    if (command === "reset") {
        if (!id || !stored.decisions[id]) {
            throw new Error("Немає такого збереженого рішення.");
        }

        delete stored.decisions[id];
    } else {
        const item = suggestions.get(id);

        if (!item) {
            throw new Error(
                `Не знайдено активну пропозицію: ${id ?? "(ID не вказано)"}`,
            );
        }

        stored.decisions[id] = {
            verdict:
                command === "accept"
                    ? "accepted"
                    : "rejected",

            fingerprint: fingerprint(item),
            decidedAt: new Date().toISOString(),
            note: noteParts.join(" ") || null,
        };
    }

    await saveJson(decisionsPath, stored);

    console.log(
        `${id}: рішення ${command === "reset" ? "скинуто" : "збережено"
        }.`,
    );
} else {
    console.log(
        "Команди: list | accept <id> [примітка] | " +
        "reject <id> [примітка] | reset <id>",
    );

    process.exitCode = 1;
}
