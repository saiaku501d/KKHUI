import { isAllowedDeveloperAvatar } from "./avatar-url.mjs";
import { DATE_TYPES, isValidPartialDate } from "./game-dates.mjs";
import {
    duplicatesSyncedLanguage, standardsIssues, syncedLanguageSourceMessage,
    warningClaimItemSchema, warningClaimSchemaFor, warningStandardSchema,
} from "./warning-claims-core.mjs";

import { readFileSync } from "node:fs";
import { z } from "zod";
import { manualNewsSchema } from "./telegram-news.mjs";
import { materialsSchema } from "./game-materials.mjs";
import { catalogNewsIssues, catalogNewsPath, catalogNewsSchema } from "./catalog-news-core.mjs";
import { pendingEditsPath, pendingEditsSchema } from "./pending-edits.mjs";

import {
    releaseLabels,
    availabilityLabels,
    linkRoleLabels,
    regionalStatusLabels,
    accessModelLabels,
    adultContentLabels,
    developerTypeLabels,
} from "../src/lib/labels.ts";

import {
    validateParticipation
} from "./participation-validation.mjs";

import { coverSources, coversIssues } from "./covers-core.mjs";
import { manualRatingIssues, manualRatingSchema } from "./game-ratings-core.mjs";
import { steamAppIdsOfLinks } from "./steam-cover-lib.mjs";
import { isKnownPlatform } from "../src/lib/platforms.ts";
import { sourceDescriptionIssues, sourceDescriptionLimit } from "./source-descriptions.mjs";
import { descriptionLanguages } from "./language-detect.js";
import { engineVersionLimit, hasVersionInName } from "./engines.mjs";
import { explanationLimit } from "./decision-explanation.mjs";
import { addressPattern } from "./rejected-edits.mjs";

// Використовуємо вже створені словники
const releaseStatus = z.enum(Object.keys(releaseLabels));
const availability = z.enum(Object.keys(availabilityLabels));
const linkRole = z.enum(Object.keys(linkRoleLabels));

const regionalStatus = z.enum(
    Object.keys(regionalStatusLabels)
);

const accessModel = z.enum(
    Object.keys(accessModelLabels)
);

const text = z.string().trim().min(1);

const slug = z.string().regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    "Slug повинен містити лише латинські літери, цифри та дефіси"
);

// Структура одного посилання. Платформа — ключ зі спільного довідника src/lib/platforms.ts.
const linkSchema = z.strictObject({
    id: text,
    platform: text.refine(isKnownPlatform, "Невідома платформа: обери її зі списку редактора або додай до довідника платформ"),
    roles: z.array(linkRole),
    label: text,
    url: z.httpUrl(),
    public: z.boolean(),
    // The link no longer works: since when (a year, a month or a day) and, optionally, what happened.
    inactive: z.strictObject({
        since: z.string().refine(isValidPartialDate, "Некоректна дата (YYYY, YYYY-MM або YYYY-MM-DD)"),
        note: z.string().trim().min(1).max(200).optional(),
    }).optional(),
});

// Опис, узятий з ресурсу самої гри чи розробника; джерело — одне з посилань запису.
const sourceDescriptionSchema = z.strictObject({
    linkId: text,
    language: z.enum(Object.keys(descriptionLanguages)),
    text: z.string().trim().min(1).max(sourceDescriptionLimit),
    observedOn: z.iso.date(),
});

// Структура розробника
const developerAliasSchema = z.strictObject({
    name: text,
    platform: text,
    sourceUrl: z.httpUrl().optional(),
});

// DEVELOPER_PROFILE_V1

// Застереження зберігаються як твердження в src/data/warning-claims.json.
const developerProfileSchema = z.strictObject({
  about: z.string().trim().max(5000),
});

const developerSchema = z.strictObject({
    id: text,
    createdAt: z.iso.date().optional(),
    updatedAt: z.iso.date().optional(),
    slug,
    name: text,
    profile: developerProfileSchema.optional(),
    // DEVELOPER_AVATAR_INTEGRATION_V1
    avatar: z.string().trim().refine(isAllowedDeveloperAvatar, { message: "Некоректний URL аватара розробника" }).nullable().optional(),

    // The same types as the editor and the visitors' form (src/lib/labels.ts).
    type: z.enum(Object.keys(developerTypeLabels)),

    country: text,

    // Воєнний контекст: служба у війську, загибель чи інша шкода; unconfirmed — відомості не підтверджено.
    war: z.strictObject({
        status: z.enum(["military", "fallen", "affected"]),
        unconfirmed: z.literal(true).optional(),
        sourceUrl: z.httpUrl().optional(),
        note: z.string().trim().min(1).max(300).optional(),
    }).optional(),

    aliases: z.array(developerAliasSchema),

    links: z.array(linkSchema),

    sourceDescriptions: z.array(sourceDescriptionSchema).min(1).optional(),
});

// Обкладинки з трьох джерел: локальна, Steam, itch.io; адреси перевіряються разом із грою (coversIssues).
const coversShapeSchema = z.strictObject({
    local: z.string().optional(),
    steam: z.string().optional(),
    itch: z.string().optional(),
    use: z.enum(coverSources).optional(),
    frames: z.record(z.string(), z.strictObject({ x: z.number(), y: z.number(), zoom: z.number() })).optional(),
});

// Структура гри

const gameDateUrlSchema = z.httpUrl().refine(
  (value) => value.startsWith("https://"),
  { message: "Джерело дати повинне використовувати HTTPS" }
);
const gameDateSlotSchema = (types) => z.strictObject({
  date: z.string().refine(isValidPartialDate, "Некоректна дата (YYYY, YYYY-MM або YYYY-MM-DD)"),
  kind: z.enum(types),
  sourceUrl: gameDateUrlSchema.optional(),
});
// What may have happened on each date: the same list as in the editor and the visitors' form (DATE_TYPES).
const gameDatesSchema = z.strictObject(Object.fromEntries(Object.entries(DATE_TYPES).map(([slot, kinds]) =>
  [slot, gameDateSlotSchema(Object.keys(kinds)).optional()])));

const gameSchema = z.strictObject({
  dates: gameDatesSchema.optional(),
    id: text,
    slug,
    title: z.string().trim(),
    originalTitle: z.string().trim(),
    // An unofficial translation of the title, for readers: shown only when the game has no Ukrainian title.
    titleTranslation: z.string().trim().min(1).max(300).optional(),
    // Other names of the game, for the search: unofficial Ukrainian names, short forms. The moderator adds them.
    synonyms: z.array(z.string().trim().min(1).max(200)).min(1).max(20)
        .refine(names => new Set(names.map(name => name.toLocaleLowerCase("uk"))).size === names.length, "Синоніми не повторюються")
        .optional(),
    developerIds: z.array(text),


    engine: z.string()
        .trim()
        .min(1)
        .max(80)
        .refine(name => !hasVersionInName(name), "Версію рушія вказують окремим полем (engineVersion): «Unreal Engine» і «4.27»")
        .nullable()
        .optional(),
    // The engine's version, when known: «4.27», «5», «MZ». Shown on the game's page, not in the filter.
    engineVersion: z.string().trim().min(1).max(engineVersionLimit).optional(),

    releaseStatus,
    year: z.number().int().nullable(),
    genres: z.array(text),

    covers: coversShapeSchema.optional(),
    // Відверта чи еротична гра; unconfirmed — джерела не кажуть цього однозначно.
    adultContent: z.strictObject({
        level: z.enum(Object.keys(adultContentLabels)),
        unconfirmed: z.literal(true).optional(),
    }),
    // Треш: зроблена абияк заради хайпу чи продажу; у каталозі прихована за замовчуванням.
    trash: z.literal(true).optional(),

    localization: z.strictObject({
        uk: availability,
        ru: availability,
    }),

    regionalAvailability: z.array(
        z.strictObject({
            linkId: text,
            accessModel,
            regions: z.strictObject({
                ru: z.strictObject({
                    access: availability,
                    purchase: regionalStatus,
                }),
            }),
        }),
    ),


    steam: z.strictObject({
        appId: z.union([
            z.number().int().positive(),
            z.string().regex(/^\d+$/),
            z.null(),
        ]),
        listingStatus: z.enum([
            "present",
            "absent",
            "unknown",
            "not_collected",
        ]),
    }),

    links: z.array(linkSchema),

    sourceDescriptions: z.array(sourceDescriptionSchema).min(1).optional(),

    // Ratings added by hand (F95zone, small stores); Steam, itch.io, DLsite and F95zone threads are also read automatically.
    ratings: z.array(manualRatingSchema).min(1).max(20).optional(),

    createdAt: z.iso.date().optional(),

    updatedAt: z.iso.date().optional(),

    // When the game was proposed to the catalog: in the public table «Ігри від українців»
    // (npm run sheet:proposals). Its history shows it as «Запропоновано до каталогу».
    proposal: z.strictObject({
        at: z.iso.datetime(),
        source: z.enum(["sheet"]),
    }).optional(),
}).refine(
    game => Boolean(game.title || game.originalTitle),
    {
        message: "Потрібна хоча б одна назва гри",
        path: ["title"],
    }
).superRefine((game, ctx) => {
    if (game.engineVersion && !game.engine) ctx.addIssue({ code: "custom", path: ["engineVersion"], message: "Версія рушія без рушія: вкажи рушій або прибери версію" });
    for (const message of coversIssues(game.covers, game)) ctx.addIssue({ code: "custom", path: ["covers"], message });
    for (const message of manualRatingIssues(game.ratings)) ctx.addIssue({ code: "custom", path: ["ratings"], message });
    for (const [index, rating] of (game.ratings ?? []).entries()) {
        if (rating.platform && !isKnownPlatform(rating.platform)) {
            ctx.addIssue({ code: "custom", path: ["ratings", index, "platform"], message: `Невідома платформа оцінки: ${rating.platform}` });
        }
    }
});


const catalogEventSchema = z.strictObject({
    id: text,

    type: z.enum([
        "game_added",
        "game_updated",
        "developer_added",
        "developer_updated",
    ]),

    entityId: text,

    occurredAt: z.iso.datetime({
        offset: true,
    }),

    title: text,
    summary: text,

    sourceUrl: z.httpUrl().nullable(),
});

const evidenceSourceSchema = z.strictObject({
    provider: z.enum([
        "steam",
        "itch",
        "developer",
        "other",
    ]),

    url: z.httpUrl(),

    checkedAt: z.iso.datetime({
        offset: true,
    }),

    // Посилання на архівну копію, якщо вона існує.
    archiveUrl: z.httpUrl().optional(),
});

const evidenceBaseSchema = z.strictObject({
    id: text,
    gameId: text,

    source: evidenceSourceSchema,

    decisionAt: z.iso.datetime({
        offset: true,
    }).nullable(),

    appliedAt: z.iso.datetime({
        offset: true,
    }).nullable(),

    publicNote: text,
});

const verificationMethod = z.enum([
    "official_statement",
    "platform_listing",
    "manual_check",
    "other",
]);

const evidenceSchema = z.discriminatedUnion("field", [
    // Старі записи про локалізацію.
    evidenceBaseSchema.extend({
        field: z.enum([
            "localization.uk",
            "localization.ru",
        ]),

        observedValue: z.enum([
            "listed",
            "not_listed",
            "unknown",
        ]),
    }),

    // Можливість отримати гру з РФ.
    evidenceBaseSchema.extend({
        field: z.literal(
            "regionalAvailability.ru.access"
        ),

        linkId: text,
        verificationMethod,

        observedValue: z.enum([
            "available",
            "unavailable",
            "unknown",
        ]),

        decisionAt: z.iso.datetime({
            offset: true,
        }),
    }),

    // Можливість придбати гру з РФ.
    evidenceBaseSchema.extend({
        field: z.literal(
            "regionalAvailability.ru.purchase"
        ),

        linkId: text,
        verificationMethod,

        observedValue: z.enum([
            "available",
            "unavailable",
            "unknown",
            "not_applicable",
        ]),

        decisionAt: z.iso.datetime({
            offset: true,
        }),
    }),
]);


let errorCount = 0;
let legacyUrlCount = 0;
const editorSave = process.argv.includes("--editor-save");

function report(message) {
    console.error(`ПОМИЛКА: ${message}`);
    errorCount++;
}

function legacyUrl(data, issue) {
    if (issue.code !== "invalid_format" || issue.format !== "url") return null;
    const [recordIndex, section, itemKey, field] = issue.path;
    const record = data?.[recordIndex];
    if (typeof record?.id !== "string" || issue.path.length !== 4) return null;
    const parent = record[section]?.[itemKey];
    const value = parent?.[field];
    if (typeof value !== "string" || !value.startsWith("https://gamesite/")) return null;

    let owner;
    if (section === "dates" && field === "sourceUrl") owner = [itemKey];
    if (section === "links" && field === "url" && typeof parent.id === "string")
        owner = [parent.id, parent.platform, parent.public];
    if (section === "aliases" && field === "sourceUrl" && typeof parent.name === "string")
        owner = [parent.name, parent.platform];
    if (!owner) return null;
    return { key: JSON.stringify([record.id, section, ...owner, field, value]), path: issue.path, value };
}

function setUrl(data, path, value) {
    const [recordIndex, section, itemKey, field] = path;
    data[recordIndex][section][itemKey][field] = value;
}

function parseEditorData(data, schema, baselineFile, issues) {
    const baseline = JSON.parse(readFileSync(baselineFile, "utf8"));
    const earlier = schema.safeParse(baseline);
    if (earlier.success) return null;
    const remaining = new Map();
    for (const issue of earlier.error.issues) {
        const url = legacyUrl(baseline, issue);
        if (url) remaining.set(url.key, (remaining.get(url.key) ?? 0) + 1);
    }
    const sameUrls = [];
    for (const issue of issues) {
        const url = legacyUrl(data, issue);
        const left = url ? remaining.get(url.key) ?? 0 : 0;
        if (!left) continue;
        remaining.set(url.key, left - 1);
        sameUrls.push(url);
    }
    if (!sameUrls.length) return null;

    // Use a temporary stand-in only to run the full schema and catalog integrity checks.
    const copy = structuredClone(data);
    for (const url of sameUrls) setUrl(copy, url.path, "https://validation-only.invalid/");
    const result = schema.safeParse(copy);
    if (result.success) {
        for (const url of sameUrls) setUrl(result.data, url.path, url.value);
    }
    legacyUrlCount += sameUrls.length;
    return result;
}

// Завантаження та перевірка JSON
function loadData(file, itemSchema, baselineFile) {
    let data;

    try {
        data = JSON.parse(readFileSync(file, "utf8"));
    } catch (error) {
        report(`${file}: ${error.message}`);
        return null;
    }

    const schema = z.array(itemSchema);
    let result = schema.safeParse(data);
    if (!result.success && editorSave && baselineFile) {
        try {
            result = parseEditorData(data, schema, baselineFile, result.error.issues) ?? result;
        } catch (error) {
            report(`${baselineFile}: ${error.message}`);
            return null;
        }
    }

    if (!result.success) {
        for (const issue of result.error.issues) {
            report(
                `${file} → ${issue.path.join(".") || "root"}: ` +
                issue.message
            );
        }
        return null;
    }

    return result.data;
}

// Перевірка унікальності поля
function checkUnique(items, field, file) {
    const seen = new Set();

    for (const item of items) {
        if (seen.has(item[field])) {
            report(
                `${file}: повторюється ${field} "${item[field]}"`
            );
        }

        seen.add(item[field]);
    }
}

const gamesFile = "src/data/games.json";
const developersFile = "src/data/developers.json";
const games = loadData(process.env.GAMES_JSON_PATH ?? gamesFile, gameSchema, gamesFile);

const developers = loadData(
    process.env.DEVELOPERS_JSON_PATH ?? developersFile,
    developerSchema, developersFile
);
const warningStandards = loadData("src/data/warning-standards.json", warningStandardSchema);
if (warningStandards) {
    for (const issue of standardsIssues(warningStandards)) report(issue);
}
const warningClaims = loadData(
    "src/data/warning-claims.json",
    warningStandards ? warningClaimSchemaFor(warningStandards) : warningClaimItemSchema
);
if (warningClaims) {
    checkUnique(warningClaims, "id", "warning claims");
    for (const claim of warningClaims) {
        const subjects = claim.kind === "game" ? games : developers;
        if (subjects && !subjects.some(subject => subject.id === claim.subjectId))
            report(`Твердження "${claim.id}" посилається на відсутній запис "${claim.subjectId}"`);
        if (claim.kind === "game" && duplicatesSyncedLanguage(claim, games?.find(game => game.id === claim.subjectId)))
            report(`Твердження "${claim.id}": ${syncedLanguageSourceMessage}`);
    }
}

const projectLinks = loadData(
    "src/data/project-links.json",
    linkSchema
);

// Публічна історія правок: застосовані правки черги з полями «було / стало».
const editHistory = loadData("src/data/edit-history.json", z.strictObject({
    id: text,
    proposalId: text.nullable(),
    subject: z.strictObject({ kind: z.enum(["game", "developer"]), id: text }),
    appliedAt: z.iso.datetime(),
    // When the edit was made (saved in the editor, sent by a visitor, seen by a sync), when it differs from appliedAt.
    submittedAt: z.iso.datetime().optional(),
    origin: text,
    action: z.enum(["created", "updated"]),
    sourceUrl: z.httpUrl().optional(),
    // A visitor's suggestion: the optional signature and the public number.
    author: z.string().trim().min(1).max(60).optional(),
    ref: z.string().regex(/^[0-9A-Z]{8}$/).optional(),
    // The moderator's public word on the decision: why the edit was changed, say.
    explanation: z.string().trim().min(1).max(explanationLimit).optional(),
    fieldsOnly: z.literal(true).optional(),
    // Accepted with changes: the moderator changed the proposed values before applying them.
    adjusted: z.literal(true).optional(),
    // The edits of one form of the editor (the game's fields and its description): their pages link to each other.
    group: z.string().trim().min(1).max(80).optional(),
    // An early edit whose «after» was restored from a later copy of the file (npm run history:restore -- --approximate).
    valuesApproximate: z.literal(true).optional(),
    changes: z.array(z.strictObject({ field: text, before: z.unknown().optional(), after: z.unknown().optional() })).min(1),
}));
if (editHistory) checkUnique(editHistory, "id", "edit history");

// Rejected visitors' suggestions (scripts/rejected-edits.mjs): a proposed value only where the moderator published it,
// an address in it only as its site — a whole address there is an error.
const rejectedEdits = loadData("src/data/rejected-edits.json", z.strictObject({
    id: z.string().regex(/^rejected-[0-9a-f-]{36}$/),
    proposalId: text,
    subject: z.strictObject({ kind: z.enum(["game", "developer"]), id: text }),
    decidedAt: z.iso.datetime(),
    submittedAt: z.iso.datetime().optional(),
    origin: z.literal("community"),
    action: z.enum(["created", "updated"]),
    ref: z.string().regex(/^[0-9A-Z]{8}$/).optional(),
    explanation: z.string().trim().min(1).max(explanationLimit).optional(),
    group: z.string().trim().min(1).max(80).optional(),
    changes: z.array(z.strictObject({
        field: text,
        before: z.unknown().optional(),
        proposed: z.unknown().optional(),
        // Not published: the moderator left the value unticked (or it held an address the link rules forbid).
        hidden: z.literal(true).optional(),
        // The moderator cleaned the value before publishing it.
        edited: z.literal(true).optional(),
    }).refine(change => !(change.hidden && (change.proposed !== undefined || change.edited)),
        "Неопубліковане значення не має ні значення, ні позначки «відредаговано»")).min(1),
}));
if (rejectedEdits) {
    checkUnique(rejectedEdits, "id", "src/data/rejected-edits.json");
    checkUnique(rejectedEdits, "proposalId", "src/data/rejected-edits.json");
    const historyIds = new Set((editHistory ?? []).map(entry => entry.id));
    for (const entry of rejectedEdits) {
        if (historyIds.has(entry.id)) report(`src/data/rejected-edits.json: ${entry.id} є і серед застосованих правок`);
        for (const change of entry.changes) {
            if (change.proposed !== undefined && new RegExp(addressPattern.source, "i").test(JSON.stringify(change.proposed)))
                report(`src/data/rejected-edits.json: ${entry.id}, «${change.field}» — повна адреса; публікується лише сайт`);
        }
    }
}

// Milestones of the catalog's story among the edits (src/lib/edit-milestones.ts): a visitor's suggestion by its number,
// or one applied edit by its ID in the history — one of the two.
const editMilestones = loadData("src/data/edit-milestones.json", z.strictObject({
    ref: z.string().regex(/^[0-9A-Z]{8}$/).optional(),
    edit: text.optional(),
    label: z.string().trim().min(1).max(40),
    about: z.string().trim().min(1).max(200),
}).refine(item => Boolean(item.ref) !== Boolean(item.edit), "Віха називає або номер пропозиції (ref), або правку з історії (edit)"));
if (editMilestones) {
    const historyIds = new Set((editHistory ?? []).map(entry => entry.id));
    const seen = new Set();
    for (const item of editMilestones) {
        const key = item.ref ?? item.edit;
        if (seen.has(key)) report(`src/data/edit-milestones.json: повторна віха ${key}`);
        seen.add(key);
        if (item.edit && editHistory && !historyIds.has(item.edit)) report(`src/data/edit-milestones.json: правки ${item.edit} немає в історії`);
    }
}

// Hand-picked Telegram news: the schema of the panel, and each one about a known game.
{
    const file = "src/data/game-news-manual.json";
    try {
        const parsed = manualNewsSchema.safeParse(JSON.parse(readFileSync(file, "utf8")));
        if (!parsed.success) for (const issue of parsed.error.issues) report(`${file} → ${issue.path.join(".")}: ${issue.message}`);
        else for (const item of parsed.data) {
            if (games && !games.some(game => game.id === item.gameId)) report(`${file}: гру ${item.gameId} не знайдено`);
        }
    } catch (error) {
        // No file yet means no hand-picked news.
        if (error.code !== "ENOENT") report(`${file}: ${error.message}`);
    }
}

// Materials about games and developers (local panel «Матеріали»): the panel's schema, a known game or developer,
// one material per address for each.
{
    const file = "src/data/game-materials.json";
    try {
        const parsed = materialsSchema.safeParse(JSON.parse(readFileSync(file, "utf8")));
        if (!parsed.success) for (const issue of parsed.error.issues) report(`${file} → ${issue.path.join(".")}: ${issue.message}`);
        else {
            checkUnique(parsed.data, "id", "game materials");
            const seen = new Set();
            for (const item of parsed.data) {
                if (item.gameId && games && !games.some(game => game.id === item.gameId)) report(`${file}: гру ${item.gameId} не знайдено`);
                if (item.developerId && developers && !developers.some(developer => developer.id === item.developerId))
                    report(`${file}: розробника ${item.developerId} не знайдено`);
                const subject = item.gameId ? `гри ${item.gameId}` : `розробника ${item.developerId}`;
                const key = `${subject} ${item.url}`;
                if (seen.has(key)) report(`${file}: матеріал ${item.url} повторюється для ${subject}`);
                seen.add(key);
            }
        }
    } catch (error) {
        // No file yet means no materials.
        if (error.code !== "ENOENT") report(`${file}: ${error.message}`);
    }
}

// News of the catalog itself (local panel «Новини каталогу»): the panel's schema, unique IDs and addresses, allowed links.
{
    try {
        const parsed = catalogNewsSchema.safeParse(JSON.parse(readFileSync(catalogNewsPath, "utf8")));
        if (!parsed.success) for (const issue of parsed.error.issues) report(`${catalogNewsPath} → ${issue.path.join(".")}: ${issue.message}`);
        else for (const issue of catalogNewsIssues(parsed.data)) report(`${catalogNewsPath}: ${issue}`);
    } catch (error) {
        if (error.code !== "ENOENT") report(`${catalogNewsPath}: ${error.message}`);
    }
}

// The public list of edits waiting for review (written with the queue): only record, fields, origin and time.
{
    try {
        const parsed = pendingEditsSchema.safeParse(JSON.parse(readFileSync(pendingEditsPath, "utf8")));
        if (!parsed.success) for (const issue of parsed.error.issues) report(`${pendingEditsPath} → ${issue.path.join(".")}: ${issue.message}`);
    } catch (error) {
        if (error.code !== "ENOENT") report(`${pendingEditsPath}: ${error.message}`);
    }
}

const catalogEvents = loadData(
    "src/data/catalog-events.json",
    catalogEventSchema
);


const evidence = loadData(
    "src/data/evidence.json",
    evidenceSchema
);

if (
    games &&
    developers &&
    projectLinks &&
    catalogEvents &&
    evidence
) {
    // Унікальність ID та slug
    for (const [file, items] of [
        ["games.json", games],
        ["developers.json", developers],
    ]) {
        checkUnique(items, "id", file);
        checkUnique(items, "slug", file);
    }

    checkUnique(catalogEvents, "id", "catalog events");

    const gameIds = new Set(games.map(game => game.id));

    const developerIds = new Set(
        developers.map(developer => developer.id)
    );

    // Перевіряємо унікальність свідчень.
    checkUnique(evidence, "id", "evidence");

    for (const event of catalogEvents) {
        const isGameEvent = event.type.startsWith("game_");

        const exists = isGameEvent
            ? gameIds.has(event.entityId)
            : developerIds.has(event.entityId);

        if (!exists) {
            report(
                `Подія "${event.id}" посилається на ` +
                `неіснуючий запис "${event.entityId}"`
            );
        }
    }

    for (const [kind, records] of [["game", games], ["developer", developers]]) {
        for (const record of records) {
            for (const issue of sourceDescriptionIssues(record, kind, developers ?? [])) {
                report(`${kind === "game" ? "Гра" : "Розробник"} "${record.title || record.originalTitle || record.name}": ${issue}`);
            }
        }
    }

    // Без AppID гра випадає із синхронізації Steam: обкладинки, мови, дати й регіон для неї не оновлюються.
    const ownedAppIds = new Set(games.filter(game => game.steam?.appId != null).map(game => String(game.steam.appId)));
    for (const game of games) {
        if (game.steam?.appId != null) continue;
        const unowned = steamAppIdsOfLinks(game.links).filter(id => !ownedAppIds.has(id));
        if (unowned.length) {
            report(`Гра "${game.title || game.originalTitle}": є посилання на сторінку Steam (AppID ${unowned.join(", ")}), ` +
                `але Steam AppID не заповнено. Збережи гру в редакторі — AppID візьметься з посилання.`);
        }
    }

    for (const game of games) {
        const usedIds = new Set();

        for (const id of game.developerIds) {
            if (!developerIds.has(id)) {
                report(
                    `Гра "${game.title}": ` +
                    `неіснуючий розробник "${id}"`
                );
            }

            if (usedIds.has(id)) {
                report(
                    `Гра "${game.title}": ` +
                    `розробник "${id}" повторюється`
                );
            }

            usedIds.add(id);
        }

        // Джерела, на які посилаються застереження
        const gameLinkIds = new Set(
            game.links.map(link => link.id)
        );

        const usedRegionalLinks = new Set();

        for (const entry of game.regionalAvailability) {
            if (!gameLinkIds.has(entry.linkId)) {
                report(
                    `Гра "${game.title}": ` +
                    `невідоме посилання регіональної доступності ` +
                    `"${entry.linkId}"`
                );
            }

            if (usedRegionalLinks.has(entry.linkId)) {
                report(
                    `Гра "${game.title}": ` +
                    `повторюється регіональний запис для ` +
                    `"${entry.linkId}"`
                );
            }

            usedRegionalLinks.add(entry.linkId);
        }

    }

    const evidenceGameIds = new Set(
        games.map((game) => game.id)
    );


    for (const item of evidence) {
        const ownerGame = games.find(
            game => game.id === item.gameId
        );

        if (!ownerGame) {
            report(
                `Свідчення "${item.id}" посилається на ` +
                `неіснуючу гру "${item.gameId}"`
            );

            continue;
        }

        // Регіональні свідчення повинні мати
        // посилання на ресурс саме своєї гри.
        if ("linkId" in item) {
            const linkExists = ownerGame.links.some(
                link => link.id === item.linkId
            );

            if (!linkExists) {
                report(
                    `Свідчення "${item.id}": ` +
                    `ресурс "${item.linkId}" не знайдено ` +
                    `у грі "${ownerGame.title}"`
                );
            }
        }
    }


    // Унікальність ідентифікаторів посилань
    const allLinks = [
        ...games.flatMap(game => game.links),
        ...developers.flatMap(dev => dev.links),
        ...projectLinks,
    ];

    checkUnique(allLinks, "id", "links");
}

const allDataLoaded =
    games !== null &&
    developers !== null &&
    projectLinks !== null &&
    catalogEvents !== null &&
    evidence !== null;


if (games && developers) {
    const participationPath =
        process.env.PARTICIPATION_JSON_PATH ??
        "src/data/participation.json";

    try {
        const participation = JSON.parse(
            readFileSync(participationPath, "utf8")
        );

        for (
            const message of validateParticipation(
                participation,
                developers,
                games
            )
        ) {
            report(message);
        }
    } catch (error) {
        report(`${participationPath}: ${error.message}`);
    }
}

if (legacyUrlCount > 0) {
    console.warn(`Редактор: незмінені старі URL gamesite (${legacyUrlCount}) залишено для окремого виправлення.`);
}

if (errorCount > 0 || !allDataLoaded) {
    console.error(
        `\nПеревірка не пройдена. Помилок: ${errorCount}`
    );

    process.exitCode = 1;
} else {
    console.log(
        `Дані перевірено: ${games.length} ігор, ` +
        `${developers.length} розробників, ` +
        `${catalogEvents.length} подій, ` +
        `${evidence.length} свідчень. ` +
        (legacyUrlCount > 0 ? "Інших помилок немає." : "Помилок немає.")
    );
}

