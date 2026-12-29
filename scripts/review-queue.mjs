import { readFile, writeFile, mkdir, rename, rm } from "node:fs/promises";
import { pendingEditsPath, writePendingEdits } from "./pending-edits.mjs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {alreadyModerated, catalogEditFingerprint, decideCatalogEdit, editableFields, loadCatalogEdits} from "./catalog-edits.mjs";
import {coverEdits, steamLanguageEdit, steamRegionEdit, steamReleaseEdit} from "./catalog-import-edits.mjs";
import {cleanExplanation, explanationLimit} from "./decision-explanation.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const at = (path) => join(root, path);

const paths = {
    steam: "data/review/steam-suggestions.json",
    steamDecisions: "data/review/steam-decisions.json",
    history: "data/review/steam-history-changes.json",
    community: "data/inbox/community-submissions.json",
    decisions: "data/review/queue-decisions.json",
    queue: "data/review/unified-queue.json",
};

async function readOptional(path, fallback) {
    try {
        return JSON.parse(await readFile(at(path), "utf8"));
    } catch (error) {
        if (error.code === "ENOENT") {
            console.warn(`Немає ${path}; джерело поки пропущено.`);
            return fallback;
        }
        throw error;
    }
}

async function writeJson(path, value) {
    const target = at(path);
    const temp = `${target}.${process.pid}.tmp`;
    await mkdir(dirname(target), { recursive: true });
    try {
        await writeFile(temp, JSON.stringify(value, null, 2) + "\n", "utf8");
        await rename(temp, target);
    } finally {
        await rm(temp, { force: true });
    }
}

function digest(value) {
    return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

// Ідентичний алгоритм із review-steam.mjs та apply-steam.mjs.
// Не змінювати його без міграції вже прийнятих рішень Steam.
function steamFingerprint(item) {
    return digest({
        source: item.source,
        kind: item.kind,
        gameId: item.gameId,
        field: item.field,
        currentValue: item.currentValue,
        observedValue: item.observedValue,
        sourceUrl: item.sourceUrl,
    });
}

function statusOf(item, decision) {
    if (!decision) return "needs_review";
    if (decision.fingerprint !== item.fingerprint) return "changed";
    if (["accepted", "rejected"].includes(decision.verdict)) {
        return decision.verdict;
    }
    return "needs_review";
}

function assertArray(value, description) {
    if (!Array.isArray(value)) {
        throw new Error(`${description}: очікується масив`);
    }
    return value;
}

const validCommunityTypes = new Set([
    "new_game", "game_update", "developer_update", "correction", "news", "claim", "claim_dispute", "material", "new_developer", "discovered_game", "other",
]);

async function loadQueue() {
    const [steam, history, community, steamStore, queueStore, games, facts, snapshots, steamCovers, itchCovers, {store:edits}] = await Promise.all([
        readOptional(paths.steam, { suggestions: [] }),
        readOptional(paths.history, { candidates: [] }),
        readOptional(paths.community, []),
        readOptional(paths.steamDecisions, { version: 1, decisions: {} }),
        readOptional(paths.decisions, { version: 1, decisions: {} }),
        readOptional("src/data/games.json", []),
        readOptional("data/derived/steam-facts.json", {entries:{}}),
        readOptional("data/external/steam.json", {entries:{}}),
        readOptional("data/review/steam-cover-candidates.json", {entries:[]}),
        readOptional("data/review/itch-cover-candidates.json", {entries:[]}),
        loadCatalogEdits(),
    ]);

    if (!steamStore.decisions || typeof steamStore.decisions !== "object" ||
        !queueStore.decisions || typeof queueStore.decisions !== "object") {
        throw new Error("Некоректна структура файлу редакторських рішень");
    }

    const items = [];
    const ids = new Set();

    function add(item) {
        if (!item.id || ids.has(item.id)) {
            throw new Error(`Порожній або повторюваний ID пропозиції: ${item.id}`);
        }
        ids.add(item.id);
        const store = item.origin === "steam_localization" ? steamStore : queueStore;
        const decision = store.decisions[item.id];
        const status = item.origin === "steam_history" ? "observed" : statusOf(item, decision);
        // The public explanation of the decision, shown back in the panel.
        const explanation = ["accepted", "rejected"].includes(status) ? decision.explanation : undefined;
        items.push({ ...item, status, ...(explanation ? { explanation } : {}) });
    }
    function addEdit(candidate, legacy) {
        if (ids.has(candidate.id)) throw new Error(`Повторюваний ID пропозиції: ${candidate.id}`);
        const saved = edits.entries[candidate.id];
        const decision = saved?.decision;
        const edit = decision?.verdict === "applying" || alreadyModerated(candidate,saved) ? saved.edit : candidate;
        const fingerprint = catalogEditFingerprint(edit);
        const matching = decision?.fingerprint === fingerprint;
        const fields = edit.changes.map(({field}) => editableFields[edit.kind][field]);
        ids.add(edit.id);
        items.push({
            id:edit.id, origin:`catalog_${edit.origin}`, edit, fingerprint,
            status:matching && ["accepted","rejected"].includes(decision.verdict) ? decision.verdict :
                decision && !matching ? "changed" : "needs_review",
            applying:matching && decision.verdict === "applying",
            appliedChanges:matching && ["accepted","applying"].includes(decision.verdict) ? decision.changes : undefined,
            previousDecision:legacy?.verdict, note:matching ? decision.note : undefined,
            explanation:matching ? decision.explanation : undefined,
            gameId:edit.kind === "developer" ? null : edit.recordId,
            developerId:edit.kind === "developer" ? edit.recordId : null,
            title:edit.create ? `Новий запис · ${edit.title}` : edit.title,
            summary:fields.join(" · "), sourceUrl:edit.sourceUrl, observedAt:edit.observedAt,
        });
    }
    const gameById = new Map(games.map(game=>[game.id,game]));

    for (const s of assertArray(steam.suggestions, "steam-suggestions.json / suggestions")) {
        if (typeof s.id !== "string" || typeof s.gameId !== "string" ||
            typeof s.field !== "string") {
            throw new Error("Некоректна пропозиція Steam: бракує id/gameId/field");
        }
        const edit = steamLanguageEdit(gameById.get(s.gameId),s,facts.entries?.[s.gameId]);
        if (edit) {
            const legacy = steamStore.decisions[s.id];
            addEdit(edit,legacy?.fingerprint === steamFingerprint(s) ? legacy : undefined);
            continue;
        }
        if (s.observedValue === "listed") continue;
        add({
            id: s.id,
            origin: "steam_localization",
            gameId: s.gameId,
            developerId: null,
            title: `${s.gameTitle ?? s.gameId}: ${s.fieldLabel ?? s.field}`,
            summary: `Каталог: ${s.currentValue}; Steam: ${s.observedValue}`,
            sourceUrl: s.sourceUrl ?? null,
            observedAt: s.checkedAt ?? null,
            fingerprint: steamFingerprint(s),
            details: s,
        });
    }

    for (const game of games) {
        const edit = steamReleaseEdit(game,snapshots.entries?.[game.id]);
        if (edit) addEdit(edit);
        const region = steamRegionEdit(game,facts.entries?.[game.id]);
        if (region) addEdit(region);
    }
    for (const edit of coverEdits(games,steamCovers,itchCovers)) addEdit(edit);
    for (const {edit} of Object.values(edits.entries)) if (!ids.has(edit.id)) addEdit(edit);

    for (const h of assertArray(history.candidates, "steam-history-changes.json / candidates")) {
        if (typeof h.id !== "string" || typeof h.gameId !== "string" ||
            !Array.isArray(h.fields) || !Array.isArray(h.otherChangedFields)) {
            throw new Error("Некоректний запис історичних змін Steam");
        }
        const labels = [
            ...h.fields.map((f) => f.label ?? f.field),
            ...h.otherChangedFields,
        ];
        const game = gameById.get(h.gameId);
        add({
            id: `history:${h.id}`,
            origin: "steam_history",
            gameId: h.gameId,
            developerId: null,
            title: game?.title || game?.originalTitle || h.gameId,
            summary: labels.join(", ") || "Змінені характеристики Steam",
            sourceUrl: h.sourceUrl ?? null,
            observedAt: h.observedAt ?? null,
            fingerprint: digest({
                gameId: h.gameId,
                appId: h.appId,
                previousSnapshotHash: h.previousSnapshotHash,
                snapshotHash: h.snapshotHash,
                fields: h.fields,
                otherChangedFields: h.otherChangedFields,
            }),
            details: h,
        });
    }

    for (const c of assertArray(community, "community-submissions.json")) {
        if (typeof c.id !== "string" || !c.id.trim() ||
            !validCommunityTypes.has(c.type) ||
            typeof c.title !== "string" || !c.title.trim() ||
            (c.message != null && typeof c.message !== "string") ||
            !Array.isArray(c.sourceUrls) ||
            c.sourceUrls.some((url) => {
                try { return !["http:", "https:"].includes(new URL(url).protocol); }
                catch { return true; }
            })) {
            throw new Error(`Некоректна заявка спільноти: ${c?.id ?? "без ID"}`);
        }
        add({
            id: `community:${c.id}`,
            origin: "community",
            gameId: c.gameId ?? null,
            developerId: c.developerId ?? null,
            title: c.title,
            summary: c.message ?? "Повідомлення спільноти",
            sourceUrl: c.sourceUrls[0] ?? null,
            observedAt: c.submittedAt ?? null,
            fingerprint: digest({
                type: c.type,
                gameId: c.gameId ?? null,
                developerId: c.developerId ?? null,
                title: c.title,
                message: c.message ?? null,
                sourceUrls: c.sourceUrls,
                submittedAt: c.submittedAt ?? null,
            }),
            details: c,
        });
    }

    const rank = { changed: 0, needs_review: 1, accepted: 2, rejected: 3, observed: 4 };
    items.sort((a, b) =>
        rank[a.status] - rank[b.status] ||
        String(b.observedAt ?? "").localeCompare(String(a.observedAt ?? "")) ||
        a.id.localeCompare(b.id)
    );

    return { items, steamStore, queueStore };
}

function shortText(value, limit = 130) {
    const clean = String(value ?? "").replace(/[\x00-\x1f\x7f]+/g, " ").trim();
    return clean.length > limit ? `${clean.slice(0, limit)}…` : clean;
}

async function main() {
    // --explanation=<text>: the public explanation of the decision (the panel's «Пояснення для сайту»).
    const args = process.argv.slice(2);
    const explanation = cleanExplanation(args.find(arg => arg.startsWith("--explanation="))?.slice("--explanation=".length));
    if (explanation.length > explanationLimit) throw new Error(`Пояснення — не довше ${explanationLimit} символів.`);
    // --mine: an edit the editor sent through the public form — the history names it the editor's.
    const mine = args.includes("--mine");
    const [command = "list", id, ...noteWords] = args.filter(arg => !arg.startsWith("--explanation=") && arg !== "--mine");
    const { items, steamStore, queueStore } = await loadQueue();

    if (command === "list") {
        const mode = id ?? "pending";
        const filtered = items.filter((item) =>
            mode === "all" ||
            (mode === "pending" && ["needs_review", "changed"].includes(item.status)) ||
            item.status === mode
        );
        if (!filtered.length) console.log("Пропозицій для цього фільтра немає.");
        for (const item of filtered) {
            console.log(`[${item.status}] ${item.id} — ${shortText(item.title)}`);
        }
        console.log(`Показано ${filtered.length} із ${items.length}.`);
        return;
    }

    if (command === "build") {
        const counts = Object.fromEntries(
            ["needs_review", "changed", "accepted", "rejected", "observed"].map(
                (status) => [status, items.filter((item) => item.status === status).length]
            )
        );
        // The public part: which records wait for review, without any values (src/data/pending-edits.json).
        await writePendingEdits(items, at(pendingEditsPath));
        await writeJson(paths.queue, {
            version: 1,
            generatedAt: new Date().toISOString(),
            counts,
            items,
        });
        console.log(`Записано ${items.length} елементів: ${paths.queue}`);
        return;
    }

    const item = items.find((entry) => entry.id === id);
    if (!item) throw new Error(`Не знайдено активну пропозицію: ${id ?? "(без ID)"}`);

    if (command === "show") {
        console.log(JSON.stringify(item, null, 2));
        return;
    }

    if (!["accept", "reject", "reset"].includes(command)) {
        throw new Error("Команди: list [pending|all|changed|accepted|rejected|observed], build, show <id>, accept <id> [примітка], reject <id> [примітка], reset <id>");
    }
    if (item.origin === "steam_history") throw new Error("Історію Steam можна переглядати як довідку.");
    if (item.edit) {
        const result = await decideCatalogEdit(item.edit,command,noteWords.join(" ") || null,undefined,explanation,{mine});
        console.log(`${id} · ${result === "applied" ? "застосовано до каталогу" : "рішення збережено"}.`);
        return;
    }

    const isSteam = item.origin === "steam_localization";
    const store = isSteam ? steamStore : queueStore;
    const file = isSteam ? paths.steamDecisions : paths.decisions;

    if (command === "reset") {
        if (!store.decisions[id]) throw new Error(`Рішення для ${id} відсутнє`);
        delete store.decisions[id];
    } else {
        store.decisions[id] = {
            verdict: command === "accept" ? "accepted" : "rejected",
            fingerprint: item.fingerprint,
            decidedAt: new Date().toISOString(),
            note: noteWords.join(" ") || null,
            ...(explanation ? { explanation } : {}),
        };
    }

    await writeJson(file, store);
    console.log(`${id}: ${command === "reset" ? "скинуто" : "збережено"}.`);
    console.log("Рішення не змінює games.json і не публікує новин.");
}

main().catch((error) => {
    console.error(`ПОМИЛКА: ${error.message}`);
    process.exitCode = 1;
});
