
import { readFile, writeFile, mkdir, rename, rm } from "node:fs/promises";
import { createHash } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const pathOf = (relative) => join(root, relative);
const sourcePath = pathOf("data/external/steam.json");
const historyDir = pathOf("data/history/steam");
const indexPath = join(historyDir, "observations.json");

function canonical(value) {
    if (Array.isArray(value)) return value.map(canonical);
    if (value !== null && typeof value === "object") {
        return Object.fromEntries(
            Object.keys(value).sort().map((key) => [key, canonical(value[key])])
        );
    }
    return value;
}

function hashOf(value) {
    return createHash("sha256")
        .update(JSON.stringify(canonical(value)), "utf8")
        .digest("hex");
}

function validDate(value) {
    return typeof value === "string" &&
        /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(value) &&
        Number.isFinite(Date.parse(value));
}

async function readOptionalJson(path, fallback) {
    try {
        return JSON.parse(await readFile(path, "utf8"));
    } catch (error) {
        if (error.code === "ENOENT") return fallback;
        throw error;
    }
}

export async function writeAtomic(path, value) {
    await mkdir(dirname(path), { recursive: true });
    const tempPath = `${path}.${process.pid}.tmp`;
    try {
        await writeFile(tempPath, JSON.stringify(value, null, 2) + "\n", "utf8");
        await rename(tempPath, path);
    } finally {
        await rm(tempPath, { force: true });
    }
}

async function saveImmutableSnapshot(hash, payload) {
    const target = join(historyDir, "snapshots", `${hash}.json`);
    const document = { sha256: hash, payload };
    await mkdir(dirname(target), { recursive: true });

    try {
        await writeFile(target, JSON.stringify(document, null, 2) + "\n", {
            encoding: "utf8",
            flag: "wx", // Не перезаписувати існуючий знімок.
        });
        return true;
    } catch (error) {
        if (error.code !== "EEXIST") throw error;
        const existing = JSON.parse(await readFile(target, "utf8"));
        if (
            existing.sha256 !== hash ||
            hashOf(existing.payload) !== hash ||
            JSON.stringify(canonical(existing.payload)) !==
            JSON.stringify(canonical(payload))
        ) {
            throw new Error(`Пошкоджений або конфліктний знімок: ${target}`);
        }
        return false;
    }
}

export async function archiveSteamHistory() {
    const source = await readOptionalJson(sourcePath, null);
    if (source === null) {
        console.log("[Steam history] steam.json ще не створено.");
        return { snapshots: 0, observations: 0 };
    }
    if (source.provider !== "steam" ||
        !source.entries || typeof source.entries !== "object" ||
        Array.isArray(source.entries)) {
        throw new Error("[Steam history] Некоректний формат data/external/steam.json");
    }

    const query = { cc: source.query?.cc, l: source.query?.l };
    if (typeof query.cc !== "string" || typeof query.l !== "string") {
        throw new Error("[Steam history] У steam.json немає параметрів запиту cc/l");
    }

    const index = await readOptionalJson(indexPath, {
        version: 1,
        observations: [],
    });

    if (index.version !== 1 || !Array.isArray(index.observations)) {
        throw new Error("[Steam history] Некоректний observations.json");
    }

    const signature = (r) =>
        JSON.stringify([r.gameId, r.appId, r.checkedAt, r.query]);

    const seen = new Map();
    const latest = new Map();

    for (const record of index.observations) {
        if (typeof record.snapshotHash !== "string") {
            throw new Error("[Steam history] Некоректний запис в observations.json");
        }

        const key = signature(record);

        if (seen.has(key) && seen.get(key) !== record.snapshotHash) {
            throw new Error("[Steam history] Конфлікт історичних перевірок");
        }

        seen.set(key, record.snapshotHash);

        const previous = latest.get(record.gameId);

        if (
            !previous ||
            Date.parse(previous.checkedAt) <= Date.parse(record.checkedAt)
        ) {
            latest.set(record.gameId, record);
        }
    }

    let snapshots = 0;
    let observations = 0;

    const entries = Object.entries(source.entries)
        .sort(([a], [b]) => a.localeCompare(b));

    for (const [gameId, entry] of entries) {
        const appId = String(entry?.appId ?? "");

        if (
            !/^\d+$/.test(appId) ||
            !validDate(entry?.checkedAt) ||
            !entry.data ||
            typeof entry.data !== "object" ||
            Array.isArray(entry.data)
        ) {
            throw new Error(`[Steam history] Некоректний запис гри ${gameId}`);
        }

        const payload = {
            version: 1,
            provider: "steam",
            gameId,
            appId,
            query,
            data: entry.data,
        };

        const snapshotHash = hashOf(payload);

        if (await saveImmutableSnapshot(snapshotHash, payload)) {
            snapshots++;
        }

        const record = {
            gameId,
            appId,
            checkedAt: entry.checkedAt,
            query,
            snapshotHash,
            sourceUrl: `https://store.steampowered.com/app/${appId}/`,
        };

        const key = signature(record);
        const knownHash = seen.get(key);

        if (knownHash) {
            if (knownHash !== snapshotHash) {
                throw new Error(
                    `[Steam history] Та сама перевірка має інший вміст: ${gameId}`
                );
            }
            continue;
        }

        const previous = latest.get(gameId);

        record.change = !previous
            ? "first_seen"
            : previous.snapshotHash === snapshotHash
                ? "unchanged"
                : "changed";

        record.previousHash = previous?.snapshotHash ?? null;

        index.observations.push(record);
        seen.set(key, snapshotHash);
        latest.set(gameId, record);
        observations++;
    }

    if (observations > 0) {
        await writeAtomic(indexPath, index);
    }

    console.log(
        `[Steam history] Нових знімків: ${snapshots}; ` +
        `перевірок: ${observations}.`
    );

    return { snapshots, observations };
}

export async function verifySteamHistory() {
    const index = await readOptionalJson(indexPath, {
        version: 1,
        observations: [],
    });

    if (index.version !== 1 || !Array.isArray(index.observations)) {
        throw new Error("[Steam history] Некоректний observations.json");
    }

    const cache = new Map();

    for (const record of index.observations) {
        const hash = record.snapshotHash;

        if (
            typeof hash !== "string" ||
            !/^[a-f0-9]{64}$/.test(hash)
        ) {
            throw new Error(
                "[Steam history] Некоректна контрольна сума в журналі"
            );
        }

        if (!cache.has(hash)) {
            const file = JSON.parse(
                await readFile(
                    join(historyDir, "snapshots", `${hash}.json`),
                    "utf8"
                )
            );

            if (
                file.sha256 !== hash ||
                hashOf(file.payload) !== hash
            ) {
                throw new Error(
                    `[Steam history] Пошкоджено знімок ${hash}`
                );
            }

            cache.set(hash, file.payload);
        }

        const payload = cache.get(hash);

        if (
            payload.gameId !== record.gameId ||
            payload.appId !== record.appId ||
            JSON.stringify(canonical(payload.query)) !==
            JSON.stringify(canonical(record.query))
        ) {
            throw new Error(
                `[Steam history] Запис журналу не відповідає знімку ${hash}`
            );
        }
    }

    console.log(
        `[Steam history] Перевірено ${cache.size} знімків ` +
        `і ${index.observations.length} перевірок.`
    );
}

// Запуск вручну; під час імпорту функція не виконується автоматично.
if (
    process.argv[1] &&
    resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
    if (process.argv[2] === "verify") {
        await verifySteamHistory();
    } else {
        await archiveSteamHistory();
    }
}
