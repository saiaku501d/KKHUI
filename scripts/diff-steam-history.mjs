
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { verifySteamHistory, writeAtomic } from "./archive-steam.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const at = (path) => join(root, path);

const indexPath = at("data/history/steam/observations.json");
const snapshotDir = at("data/history/steam/snapshots");
const reportPath = at("data/review/steam-history-changes.json");

const trackedFields = {
    name: "Назва у Steam",
    developers: "Розробники у Steam",
    supportedLanguagesRaw: "Заявлений список мов",
    isFree: "Ознака безкоштовної гри",
    releaseDate: "Дата релізу у Steam",
    comingSoon: "Ознака майбутнього релізу",
    isEarlyAccess: "Ранній доступ у Steam",
};

function stableJson(value) {
    if (Array.isArray(value)) return value.map(stableJson);

    if (value !== null && typeof value === "object") {
        return Object.fromEntries(
            Object.keys(value)
                .sort()
                .map((key) => [key, stableJson(value[key])])
        );
    }

    return value;
}

function same(a, b) {
    return JSON.stringify(stableJson(a)) ===
        JSON.stringify(stableJson(b));
}

function changeCategory(field) {
    if (field === "supportedLanguagesRaw") {
        return "languages";
    }

    if (
        field === "releaseDate" ||
        field === "comingSoon" ||
        field === "isEarlyAccess"
    ) {
        return "release_metadata";
    }

    if (field === "developers") return "developers";
    if (field === "isFree") return "free_status";

    return "title";
}

function fieldChanged(field, before, after) {
    // Старі знімки та відповіді без жанрів не містять відомостей про ранній доступ.
    if (field === "isEarlyAccess" && (typeof before !== "boolean" || typeof after !== "boolean")) return false;
    return !same(before, after);
}

const index = JSON.parse(
    await readFile(indexPath, "utf8")
);

if (
    index.version !== 1 ||
    !Array.isArray(index.observations)
) {
    throw new Error(
        "Некоректний data/history/steam/observations.json"
    );
}

// Перевіряємо контрольні суми перед порівнянням.
await verifySteamHistory();

const snapshotCache = new Map();

async function snapshot(hash) {
    if (!snapshotCache.has(hash)) {
        const file = JSON.parse(
            await readFile(
                join(snapshotDir, `${hash}.json`),
                "utf8"
            )
        );

        snapshotCache.set(hash, file.payload);
    }

    return snapshotCache.get(hash);
}

const candidates = [];
const skipped = [];

for (const observation of index.observations) {
    if (observation.change !== "changed") continue;

    if (
        !observation.previousHash ||
        !observation.snapshotHash
    ) {
        skipped.push({
            gameId: observation.gameId,
            checkedAt: observation.checkedAt,
            reason: "Немає пари історичних знімків",
        });

        continue;
    }

    const before = await snapshot(
        observation.previousHash
    );

    const after = await snapshot(
        observation.snapshotHash
    );

    // Зміна AppID або параметрів запиту
    // не є доказом зміни характеристик гри.
    if (
        before.gameId !== after.gameId ||
        before.appId !== after.appId ||
        !same(before.query, after.query)
    ) {
        skipped.push({
            gameId: observation.gameId,
            checkedAt: observation.checkedAt,
            reason:
                "Змінено AppID або параметри запиту Steam",
        });

        continue;
    }

    const fields = Object.entries(trackedFields)
        .filter(
            ([field]) =>
                fieldChanged(
                    field,
                    before.data?.[field],
                    after.data?.[field]
                )
        )
        .map(([field, label]) => ({
            field,
            label,
            category: changeCategory(field),
            before: before.data?.[field] ?? null,
            after: after.data?.[field] ?? null,
        }));

    const otherFields = [
        ...new Set([
            ...Object.keys(before.data ?? {}),
            ...Object.keys(after.data ?? {}),
        ]),
    ].filter(
        (field) =>
            !(field in trackedFields) &&
            !same(
                before.data?.[field],
                after.data?.[field]
            )
    );

    if (
        fields.length === 0 &&
        otherFields.length === 0
    ) {
        continue;
    }

    const id = createHash("sha256")
        .update(
            JSON.stringify([
                observation.gameId,
                observation.checkedAt,
                observation.previousHash,
                observation.snapshotHash,
            ])
        )
        .digest("hex")
        .slice(0, 20);

    candidates.push({
        id: `steam-change-${id}`,
        gameId: observation.gameId,
        appId: observation.appId,
        sourceUrl: observation.sourceUrl,
        observedAt: observation.checkedAt,
        reviewStatus: "needs_review",
        previousSnapshotHash: observation.previousHash,
        snapshotHash: observation.snapshotHash,
        fields,
        otherChangedFields: otherFields,
    });
}

candidates.sort(
    (a, b) =>
        b.observedAt.localeCompare(a.observedAt) ||
        a.id.localeCompare(b.id)
);

const report = {
    generatedAt: new Date().toISOString(),
    source: "steam-history",
    observationsChecked: index.observations.length,
    candidates,
    skipped,
};

await writeAtomic(reportPath, report);

console.log(
    `Історичних перевірок: ${index.observations.length}`
);

console.log(
    `Виявлено пар змінених знімків: ${candidates.length}`
);

console.log(`Пропущено: ${skipped.length}`);

console.log(
    "Звіт: data/review/steam-history-changes.json"
);

console.log(
    "games.json, evidence.json і catalog-events.json не змінено."
);
