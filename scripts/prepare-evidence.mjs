
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const at = (relativePath) => join(root, relativePath);

async function loadJson(relativePath) {
    return JSON.parse(await readFile(at(relativePath), "utf8"));
}

async function saveJson(relativePath, value) {
    const target = at(relativePath);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(
        target,
        JSON.stringify(value, null, 2) + "\n",
        "utf8"
    );
}

function isIsoDateTime(value) {
    return typeof value === "string" &&
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) &&
        Number.isFinite(Date.parse(value));
}

function isSteamUrl(value) {
    try {
        const url = new URL(value);

        return url.protocol === "https:" &&
            url.hostname === "store.steampowered.com" &&
            /^\/app\/\d+(?:\/|$)/.test(url.pathname);
    } catch {
        return false;
    }
}

const audit = await loadJson("data/review/steam-applied.json");
const games = await loadJson("src/data/games.json");

if (!Array.isArray(audit.entries) || !Array.isArray(games)) {
    throw new Error("Некоректний steam-applied.json або games.json");
}

const gameIds = new Set(games.map((game) => game.id));
const draftMap = new Map();
const skipped = [];

for (const entry of audit.entries) {
    const language = /^localization\.(uk|ru)$/
        .exec(entry.field ?? "")?.[1];

    let reason = null;

    if (!language || entry.after !== "available") {
        reason = "Підтримуються лише застосовані записи про наявність мови";
    } else if (!gameIds.has(entry.gameId)) {
        reason = "Гри більше немає у каталозі";
    } else if (!isSteamUrl(entry.sourceUrl)) {
        reason = "Некоректне посилання на сторінку гри Steam";
    } else if (!isIsoDateTime(entry.sourceCheckedAt)) {
        reason = "Немає коректної дати перевірки Steam";
    } else if (!isIsoDateTime(entry.appliedAt)) {
        reason = "Немає коректної дати застосування рішення";
    } else if (!isIsoDateTime(entry.decisionAt)) {
        reason = "Немає коректної дати редакторського рішення";
    }

    if (reason) {
        skipped.push({ id: entry.id ?? null, reason });
        continue;
    }

    const identifier = JSON.stringify([
        entry.gameId,
        entry.field,
        entry.sourceUrl,
        entry.sourceCheckedAt,
    ]);

    const digest = createHash("sha256")
        .update(identifier)
        .digest("hex")
        .slice(0, 16);

    const languageName =
        language === "uk" ? "українську" : "російську";

    const draft = {
        id: `ev-steam-${digest}`,
        gameId: entry.gameId,
        field: entry.field,
        observedValue: "listed",
        source: {
            provider: "steam",
            url: entry.sourceUrl,
            checkedAt: entry.sourceCheckedAt,
        },
        decisionAt: entry.decisionAt,
        appliedAt: entry.appliedAt,
        publicNote:
            `На момент перевірки Steam зазначав ${languageName} ` +
            "мову у списку підтримуваних. " +
            "Це не встановлює дату появи локалізації.",
    };

    draftMap.set(draft.id, draft);
}

const drafts = [...draftMap.values()].sort(
    (a, b) => a.id.localeCompare(b.id)
);

await saveJson("data/review/evidence-drafts.json", {
    generatedAt: new Date().toISOString(),
    drafts,
    skipped,
});

console.log(
    `Підготовлено чернеток: ${drafts.length}. ` +
    `Пропущено: ${skipped.length}.`
);

console.log("Файл: data/review/evidence-drafts.json");
console.log("Основний каталог і src/data/evidence.json не змінено.");
