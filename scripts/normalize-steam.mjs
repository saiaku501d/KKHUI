
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { writeAtomic } from "./archive-steam.mjs";
import { steamCatalogLanguages } from "./steam-localizations-core.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const pathOf = (path) => join(root, path);

// Читання JSON з можливістю значення за замовчуванням
async function readJson(path, fallback) {
    try {
        return JSON.parse(
            await readFile(pathOf(path), "utf8")
        );
    } catch (error) {
        if (error.code === "ENOENT" && fallback !== undefined) {
            return fallback;
        }

        throw error;
    }
}

// Перетворення HTML-списку мов Steam на масив
function parseSteamLanguages(raw) {
    if (typeof raw !== "string" || !raw.trim()) {
        return null;
    }

    const normalized = raw
        .replace(/<br\s*\/?\s*>/gi, ",")
        .replace(/<[^>]*>/g, "")
        .replace(/&nbsp;|&#160;/gi, " ")
        .replace(/&amp;/gi, "&")
        .replace(/\*/g, "");

    const languages = normalized
        .split(/[,;\n]+/)
        .map((name) => name.trim().toLowerCase())
        .filter(
            (name) =>
                name &&
                !/languages? with full audio support/i.test(name)
        );

    return languages.length
        ? [...new Set(languages)]
        : null;
}

// Завантажуємо дані
const games = await readJson("src/data/games.json");
const steam = await readJson("data/external/steam.json", {query:{l:"english"},entries:{}});
const tables = await readJson("data/external/steam-localizations.json", {provider:"steam-storebrowse",entries:{}});
const regions = await readJson("data/external/steam-regions.json", {provider:"steam-storebrowse",country:"RU",entries:{}});
const regionStates = new Set(["available","unavailable","unknown","not_applicable"]);
// Стан російського регіону зі знімка; без свіжих даних лишається попередній.
function regionFact(appId, old) {
    const entry = regions.provider === "steam-storebrowse" && regions.country === "RU" ? regions.entries?.[appId] : undefined;
    if (entry && Number.isFinite(Date.parse(entry.checkedAt)) &&
        regionStates.has(entry.ru?.access) && regionStates.has(entry.ru?.purchase)) {
        return {ru: {access: entry.ru.access, purchase: entry.ru.purchase}, checkedAt: entry.checkedAt};
    }
    return old?.regions;
}

const previous = await readJson(
    "data/derived/steam-facts.json",
    { entries: {} }
);

// Парсер розрахований на англомовні назви мов
if (steam.query?.l !== "english") {
    throw new Error(
        "Очікується знімок Steam із параметром l=english."
    );
}

const facts = {
    provider: "steam",
    entries: {},
};

const firstSnapshots = [];
const changes = [];
const skipped = [];
const retained = [];
const trackedLanguages = Object.entries(steamCatalogLanguages);

function languageFact(appId, checkedAt, languages, languageSource) {
    return {
        appId, checkedAt, sourceUrl: `https://store.steampowered.com/app/${appId}/`,
        listedLanguages: languages,
        languageSource,
        states: Object.fromEntries(trackedLanguages.map(([code,{name}]) => [code,
            languages.includes(name) ? "listed" : languageSource === "storebrowse" ? "not_listed" : "unknown",
        ])),
    };
}

// Обробляємо кожну гру
for (const game of games) {
    if (game.steam?.appId == null) continue;

    const appId = String(game.steam.appId);
    const title = game.title || game.originalTitle || game.id;
    const entry = steam.entries?.[game.id];
    const old = previous.entries?.[game.id];
    const oldMatches = old && String(old.appId) === appId;
    const table = tables.provider === "steam-storebrowse" && tables.entries?.[appId];
    const validTable = table && Number.isFinite(Date.parse(table.checkedAt)) && Array.isArray(table.languageIds) &&
        table.languageIds.every(id => Number.isInteger(id) && id >= 0);
    const detailMatches = entry && String(entry.appId) === appId;
    const details = detailMatches ? parseSteamLanguages(entry.data?.supportedLanguagesRaw) : null;

    let fact;
    if (validTable) {
        const languages = trackedLanguages.flatMap(([, {id,name}]) => table.languageIds.includes(id) ? [name] : []);
        fact = languageFact(appId,table.checkedAt,languages,"storebrowse");
    } else if (oldMatches && old.languageSource === "storebrowse") {
        fact = old;
        retained.push(game.id);
    } else if (details) {
        fact = languageFact(appId,entry.checkedAt,details,"appdetails");
    } else if (oldMatches) {
        fact = languageFact(appId,old.checkedAt,old.listedLanguages ?? [],"appdetails");
        retained.push(game.id);
        console.warn(`${title}: у свіжій відповіді немає списку мов, збережено попередній.`);
    } else if (detailMatches) {
        fact = languageFact(appId,entry.checkedAt,[],"appdetails");
    } else {
        skipped.push(game.id);
        console.warn(`${title}: немає відповідного знімка Steam`);
        continue;
    }

    const region = regionFact(appId, oldMatches ? old : undefined);
    if (region) fact = {...fact, regions: region};
    facts.entries[game.id] = fact;

    if (!oldMatches) {
        firstSnapshots.push(game.id);
    } else {
        // Порівнюємо саме факти, а не дату перевірки
        for (const language of ["uk", "ru"]) {
            if (
                old.states?.[language] !==
                fact.states[language]
            ) {
                changes.push({
                    gameId: game.id,
                    language,
                    before: old.states?.[language] ?? null,
                    after: fact.states[language],
                });
            }
        }
    }

    console.log(
        `${title}: ` +
        `українська — ${fact.states.uk}, ` +
        `російська — ${fact.states.ru}`
    );
}

// Зберігаємо нормалізовані факти
await writeAtomic(
    pathOf("data/derived/steam-facts.json"),
    facts
);

// Зберігаємо звіт про зміни
await writeAtomic(
    pathOf("data/reports/steam-language-changes.json"),
    {
        generatedAt: new Date().toISOString(),
        firstSnapshots,
        changes,
        skipped,
        retained,
    }
);

console.log(
    `Опрацьовано: ${Object.keys(facts.entries).length}. ` +
    `Змін мовних статусів: ${changes.length}. ` +
    `Пропущено: ${skipped.length}.`
);
