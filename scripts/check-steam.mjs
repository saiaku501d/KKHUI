
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as pause } from "node:timers/promises";
import { archiveSteamHistory, writeAtomic } from "./archive-steam.mjs";
import { retrying } from "./steam-curator-core.mjs";

// Steam now and then answers 500–504 or 429 for a moment: such a request is tried again after a pause, so that one
// bad answer does not fail the whole sync.
const steamFetch = retrying(fetch, {
    onRetry: (url, reason, wait, attempt) => console.log(`Steam: ${reason}, повтор ${attempt} за ${wait / 1000} с…`),
});

const root = fileURLToPath(new URL("../", import.meta.url));

const gamesPath = join(root, "src/data/games.json");
const snapshotPath = join(root, "data/external/steam.json");
const reportPath = join(root, "data/reports/steam-changes.json");

// Читаємо попередні дані, якщо файл уже існує.
async function readExisting(path) {
    try {
        return JSON.parse(await readFile(path, "utf8"));
    } catch (error) {
        if (error.code === "ENOENT") {
            return { entries: {} };
        }
        throw error;
    }
}

// Зберігаємо попередній успішний стан до нових запитів.
await archiveSteamHistory();

const games = JSON.parse(await readFile(gamesPath, "utf8"));

// Перевіряємо тільки ігри з відомим SteamID.
const targets = games.filter(
    (game) => game.steam?.appId != null,
);

if (targets.length === 0) {
    console.log(
        "Немає ігор із заповненим steam.appId. Запити не виконувалися.",
    );
} else {
    const previous = await readExisting(snapshotPath);
    const entries = { ...previous.entries };

    const changes = [];
    const errors = [];
    let successful = 0;
    let transportErrors = 0;

    for (const game of targets) {
        const appId = String(game.steam.appId);
        const title = game.title || game.originalTitle || game.id;
        let stop = false;

        try {
            const url = new URL(
                "https://store.steampowered.com/api/appdetails",
            );

            url.searchParams.set("appids", appId);
            url.searchParams.set("l", "english");
            url.searchParams.set("cc", "us");

            const response = await steamFetch(url, {
                headers: { Accept: "application/json" },
                signal: AbortSignal.timeout(15000),
            });
            transportErrors = 0;

            if (!response.ok) {
                stop = [403, 429].includes(response.status);
                throw new Error(`HTTP ${response.status}`);
            }

            const result = await response.json();
            const source = result?.[appId]?.data;

            if (result?.[appId]?.success !== true || !source) {
                throw new Error(
                    "Steam не повернув доступних даних",
                );
            }

            // Вибираємо тільки потрібні характеристики.
            const data = {
                name:
                    typeof source.name === "string"
                        ? source.name : null,

                developers: Array.isArray(source.developers)
                    ? source.developers.filter(
                        (x) => typeof x === "string",
                    )
                    : [],

                publishers: Array.isArray(source.publishers)
                    ? source.publishers.filter(
                        (x) => typeof x === "string",
                    )
                    : [],

                supportedLanguagesRaw:
                    typeof source.supported_languages === "string"
                        ? source.supported_languages : null,

                isFree:
                    typeof source.is_free === "boolean"
                        ? source.is_free : null,

                releaseDate:
                    typeof source.release_date?.date === "string"
                        ? source.release_date.date : null,

                comingSoon:
                    typeof source.release_date?.coming_soon === "boolean"
                        ? source.release_date.coming_soon : null,

                isEarlyAccess: Array.isArray(source.genres)
                    ? source.genres.some(genre => String(genre?.id) === "70")
                    : null,
            };

            // Порівнюємо з попереднім успішним знімком.
            const old = entries[game.id];
            const isNew = !old || String(old.appId) !== appId;

            const fields = Object.keys(data).filter(
                (key) =>
                    isNew ||
                    JSON.stringify(old.data?.[key]) !==
                    JSON.stringify(data[key]),
            );

            if (isNew || fields.length > 0) {
                changes.push({
                    gameId: game.id,
                    title,
                    kind: isNew ? "first_snapshot" : "changed",
                    fields: fields.map((field) => ({
                        field,
                        before: isNew
                            ? null : (old.data?.[field] ?? null),
                        after: data[field],
                    })),
                });

                console.log(
                    `${title}: ${isNew
                        ? "перший знімок"
                        : "змінено " + fields.join(", ")
                    }`,
                );
            } else {
                console.log(`${title}: без змін`);
            }

            entries[game.id] = {
                appId,
                checkedAt: new Date().toISOString(),
                data,
            };

            successful++;
        } catch (error) {
            const transport = error.name === "TimeoutError" ||
                (error instanceof TypeError && error.message === "fetch failed");
            if (transport) transportErrors++;
            stop ||= transportErrors >= 2;
            const message = error.message;
            errors.push({
                gameId: game.id,
                appId,
                message,
            });

            console.error(
                `${title}: помилка — ${message}`,
            );
        }

        // Не продовжуємо запити після блокування Steam.
        if (stop) {
            console.error(
                "Запити до Steam припинено через помилки доступу.",
            );
            break;
        }

        // Інтервал між запитами.
        await pause(1200);
    }

    // Не перезаписуємо старий знімок, якщо всі запити невдалі.
    if (successful > 0) {
        await writeAtomic(
            snapshotPath, {
                provider: "steam",
                query: { cc: "us", l: "english" },
                entries,
            },
        );

        // Зберігаємо новий успішний стан.
        await archiveSteamHistory();
    }


    await writeAtomic(
        reportPath, {
            checkedAt: new Date().toISOString(),
            successful,
            targets: targets.length,
            changes,
            errors,
        },
    );

    console.log(
        `Успішних перевірок: ${successful}. ` +
        `Нових або змінених записів: ${changes.length}. ` +
        `Помилок: ${errors.length}.`,
    );

    if (errors.length) process.exitCode = 1;
}
