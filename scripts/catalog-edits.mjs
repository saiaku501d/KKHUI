import {createHash, randomUUID} from "node:crypto";
import {execFile} from "node:child_process";
import {appendFile, copyFile, mkdir, readFile, rename, rm, writeFile} from "node:fs/promises";
import {dirname, join} from "node:path";
import {fileURLToPath} from "node:url";
import {isDeepStrictEqual as equal, promisify} from "node:util";
import {DATE_TYPES, readGameDatesFromForm, resolveReleaseYear} from "./game-dates.mjs";
import {itchLinks} from "./itch-cover-lib.mjs";
import {coverSourceOf, coversIssues, withCoverSource} from "./covers-core.mjs";
import {sortLinks} from "../src/lib/platforms.ts";
import {editableFields} from "./edit-fields.mjs";
import {appendHistory, historyEntry} from "./edit-history.mjs";
import {publishRejected, publishedOrigins, rejectedEntry, withdrawRejected} from "./rejected-edits.mjs";
import {hasVersionInName, splitEngine} from "./engines.mjs";

const run = promisify(execFile);
const root = fileURLToPath(new URL("../",import.meta.url));
const at = path => join(root,path);
const editFile = "data/review/catalog-edits.json";
const files = {
  game: ["src/data/games.json","GAMES_JSON_PATH","data/review/manual-edits.jsonl"],
  developer: ["src/data/developers.json","DEVELOPERS_JSON_PATH","data/review/developer-edits.jsonl"],
  description: ["src/data/game-descriptions.json"],
  steamDescription: ["data/external/steam-descriptions.json"],
};
const textFields = new Set(["text","name","country","type","avatar","title","originalTitle","releaseStatus","engine","engineVersion","localization.uk","localization.ru"]);
const nullableTextFields = new Set(["engine","avatar"]);
// Text fields a record goes without when empty.
const optionalTextFields = new Set(["engineVersion"]);

export {editableFields};

const hash = text => createHash("sha256").update(text).digest("hex");
const json = value => JSON.stringify(value,null,2)+"\n";
const plain = value => JSON.parse(JSON.stringify(value));
const read = key => readFile(at(key),"utf8");
const label = record => record?.title || record?.originalTitle || record?.name || record.id;
function problem(message,status=422) { return Object.assign(new Error(message),{status}); }
function valueOf(record,field) {
  const [key,child] = field.split(".");
  return child ? record?.[key]?.[child] : record?.[key];
}

function setValue(record,field,value) {
  const [key,child] = field.split(".");
  if (child) {
    record[key] ??= {};
    if (value === undefined) delete record[key][child];
    else record[key][child] = value;
    if (!Object.keys(record[key]).length) delete record[key];
  } else if (value === undefined) delete record[key];
  else record[key] = value;
}

/**
 * One edit of the queue. `group` — the edits of one form (the game's fields and its catalog description, saved
 * together): its pages link to each other. A visitor's suggestion is grouped by its number (`ref`).
 */
export function makeCatalogEdit({id,origin="editor",kind,recordId,before,after,title,sourceUrl,observedAt,appId,create=false,group}) {
  const fields = Object.keys(editableFields[kind]);
  const changes = fields.flatMap(field => {
    const old = valueOf(before,field);
    const next = valueOf(after,field);
    return equal(old,next) ? [] : [{field,before:old,after:next}];
  });
  if (!changes.length && !create) return null;
  return plain({id:id ?? `catalog:${randomUUID()}`,origin,kind,recordId,title,sourceUrl,observedAt,group,
    appId,changes,create:create ? after : undefined});
}

export function catalogEditFingerprint(edit) {
  return hash(JSON.stringify([edit.kind,edit.recordId,edit.appId,edit.sourceUrl,edit.create,edit.changes]));
}

export function alreadyModerated(edit, previous) {
  return previous?.decision?.verdict === "accepted" && edit.appId === previous.edit.appId &&
    edit.sourceUrl === previous.edit.sourceUrl && edit.changes.every(change =>
      previous.edit.changes.some(old => old.field === change.field && equal(old.after,change.after)) &&
      previous.decision.changes.some(applied => applied.field === change.field && equal(applied.after,change.before)));
}

export async function loadCatalogEdits() {
  let raw;
  try { raw = await read(editFile); }
  catch (error) {
    if (error.code !== "ENOENT") throw error;
    return {raw:null,store:{version:1,entries:{}}};
  }
  const store = JSON.parse(raw);
  if (store.version !== 1 || !store.entries || Array.isArray(store.entries)) throw problem("Некоректний файл редакторських правок.",500);
  return {raw,store};
}

async function saveStore(store,expectedRaw) {
  const path = at(editFile);
  const tmp = path+"."+randomUUID()+".tmp";
  await mkdir(dirname(path),{recursive:true});
  try {
    await writeFile(tmp,json(store),{flag:"wx"});
    if ((await loadCatalogEdits()).raw !== expectedRaw) throw problem("Черга щойно змінилася. Онови сторінку.",409);
    await rename(tmp,path);
  } finally { await rm(tmp,{force:true}); }
  return json(store);
}

function changesFor(edit, form) {
  if (!form) return edit.changes;
  return edit.changes.map((change,index) => {
    const prefix = `change.${index}`;
    if (change.field.startsWith("dates.") && form.has(prefix+".date")) {
      const slot = change.field.split(".")[1];
      const dateForm = new URLSearchParams();
      for (const key of Object.keys(DATE_TYPES)) {
        for (const part of ["date","kind","sourceUrl"]) {
          const values = key === slot ? form.getAll(prefix+"."+part) : [""];
          for (const value of values) dateForm.append(`dates.${key}.${part}`,value);
        }
      }
      return {...change,after:readGameDatesFromForm(dateForm)?.[slot]};
    }
    if (change.field === "sourceDescriptions" && form.has(prefix+".descriptions")) {
      // One block per description: an emptied text removes it; the source link stays as proposed.
      const after = (change.after ?? []).flatMap((entry,i) => {
        const field = key => form.get(`${prefix}.desc.${i}.${key}`);
        if (field("linkId") !== entry.linkId) throw problem("Опис не відповідає запропонованому джерелу. Онови сторінку.");
        const text = String(field("text") ?? "").replace(/\r\n?/g,"\n").trim();
        return text ? [{...entry,language:String(field("language") ?? entry.language),text,observedOn:String(field("observedOn") || entry.observedOn)}] : [];
      });
      return {...change,after:after.length ? after : undefined};
    }
    if (edit.kind === "steamDescription" && form.has(prefix+".text")) {
      const text = form.get(prefix+".text").trim();
      return {...change,after:text ? {appId:Number(edit.appId),language:form.get(prefix+".language"),shortDescription:text} : undefined};
    }
    const values = form.getAll(prefix);
    if (values.length !== 1) throw problem("Відсутнє запропоноване значення.");
    const raw = values[0].replace(/\r\n?/g,"\n").trim();
    if (raw === proposalInput(change).trim()) return change;
    try {
      const after = textFields.has(change.field) ?
        (!raw && nullableTextFields.has(change.field) ? null : !raw && optionalTextFields.has(change.field) ? undefined : raw)
        : (raw ? JSON.parse(raw) : undefined);
      return { ...change,after };
    } catch { throw problem(`«${editableFields[edit.kind][change.field]}» має містити коректне JSON-значення.`); }
  });
}

export function proposalInput(change) {
  if (change.after === undefined) return "";
  return textFields.has(change.field) ? String(change.after ?? "") : JSON.stringify(change.after,null,2);
}

// Old queued edits may still carry retired fields: warnings now live in warning-claims.json,
// and the developer profile keeps only the catalog description.
function stripLegacyFields(kind, record) {
  if (kind === "game" && record) delete record.warnings;
  const profile = kind === "developer" ? record?.profile : undefined;
  if (!profile) return;
  if (profile.warnings?.length)
    throw problem("Застереження профілю тепер вносяться як твердження. Перенеси їх у розділ «Твердження» й подай правку профілю заново.");
  if (typeof profile.history === "string" && profile.history.trim())
    throw problem("Поле «Історія та примітки» прибрано. Перенеси потрібний текст в «Опис каталогу» й подай правку профілю заново.");
  delete profile.warnings;
  delete profile.history;
  if (!profile.about?.trim()) delete record.profile;
}

function withoutLegacyProfileFields(kind, field, value) {
  if (kind !== "developer" || field !== "profile" || !value
      || !["warnings","history"].some(key => Object.hasOwn(value,key))) return value;
  const record = {profile: structuredClone(value)};
  stripLegacyFields(kind, record);
  return record.profile;
}

// Before covers had three sources, a game had a single «cover»: old queued edits are read as a change of the
// source that address belongs to.
function legacyCoverChange(change, record) {
  const value = change.after ?? change.before;
  const source = value ? coverSourceOf(value, record?.steam?.appId) : null;
  if (!source) throw problem("Стара правка обкладинки: адресу не вдалося віднести до локальної, Steam чи itch.io. Відхили правку.");
  const slot = record?.covers?.[source] ?? null;
  if (slot !== (change.before ?? null) && slot !== (change.after ?? null))
    throw problem("«Обкладинка» змінилася після створення правки. Звір актуальні дані.",409);
  return {field:"covers", before:record?.covers, after:withCoverSource(record?.covers, source, change.after ?? null)};
}
function withoutLegacyCover(record) {
  if (!record || !Object.hasOwn(record,"cover")) return record;
  const {cover, ...rest} = record;
  const source = cover ? coverSourceOf(cover, rest.steam?.appId) : null;
  if (cover && !source) throw problem("Стара правка обкладинки: адресу не вдалося віднести до локальної, Steam чи itch.io. Відхили правку.");
  const covers = source ? withCoverSource(rest.covers, source, cover) : rest.covers;
  return covers ? {...rest, covers} : rest;
}

/**
 * An engine with its version in the name («Unreal Engine 4.27», as a visitor or an older edit may give it) is two
 * fields: the name and the version apart, so that the record and its history say the same.
 */
export function engineVersionChanges(changes, current) {
  const engine = changes.find(change => change.field === "engine");
  if (typeof engine?.after !== "string" || !hasVersionInName(engine.after)) return changes;
  const given = changes.find(change => change.field === "engineVersion");
  const split = splitEngine(engine.after, given?.after ?? "");
  const before = given ? given.before : current?.engineVersion;
  // The engine as it was («Unreal Engine» → «Unreal Engine 4.27») is no change of the engine, only of its version.
  return [...changes.filter(change => change !== engine && change !== given),
    ...(equal(engine.before, split.engine) ? [] : [{...engine, after: split.engine}]),
    ...(equal(before, split.version) ? [] : [{field: "engineVersion", before, after: split.version}])];
}

async function editPlan(edit,changes) {
  const [file,variable,audit] = files[edit.kind];
  const raw = await read(file);
  const catalogue = JSON.parse(raw);
  const gameFile = files.game[0];
  const dependency = edit.kind === "game" ? files.developer[0] : gameFile;
  const dependencyRaw = await read(dependency);
  const games = edit.kind === "game" ? catalogue : JSON.parse(dependencyRaw);
  const index = Array.isArray(catalogue) ? catalogue.findIndex(entry=>entry.id===edit.recordId) : -1;
  const game = games.find(game=>game.id===edit.recordId);
  const current = edit.kind === "description" ? {text:catalogue[edit.recordId] ?? ""}
    : edit.kind === "steamDescription" ? {entry:catalogue.entries[edit.recordId]} : catalogue[index];
  if ((edit.kind === "description" || edit.kind === "steamDescription") && !game) throw problem("Гру не знайдено.",404);
  if (!edit.create && !current) throw problem("Запис більше не існує.",409);
  if (edit.appId && String(game?.steam?.appId) !== String(edit.appId))
    throw problem("Steam AppID змінився після створення правки.",409);
  if (edit.kind === "game") {
    edit = edit.create ? {...edit, create:withoutLegacyCover(edit.create)} : edit;
    changes = changes.map(change => change.field === "cover" ? legacyCoverChange(change, current ?? edit.create) : change);
    changes = engineVersionChanges(changes, current);
  }
  if (changes.some(({field})=>!Object.hasOwn(editableFields[edit.kind],field)))
    throw problem("Правка містить недоступне поле.");

  if (edit.kind === "description" && !Object.hasOwn(catalogue,edit.recordId)) {
    current.text = typeof game.description === "string" ? game.description.trim() : "";
  }
  const next = structuredClone(edit.create ?? current);
  stripLegacyFields(edit.kind, next);
  for (const change of changes) {
    const {field} = change;
    const [before,after] = [change.before,change.after].map(value => withoutLegacyProfileFields(edit.kind,field,value));
    const actual = valueOf(current,field);
    if (!edit.create && !equal(actual,before) && !equal(actual,after))
      throw problem(`«${editableFields[edit.kind][field]}» змінилося після створення правки. Звір актуальні дані.`,409);
    setValue(next,field,after);
  }
  stripLegacyFields(edit.kind, next);
  // A version without an engine says nothing: it goes with the engine.
  if (edit.kind === "game" && !next.engine && next.engineVersion !== undefined) delete next.engineVersion;
  // Посилання зберігаються в сталому порядку: магазини, збірки посилань, сайт, підтримка, спільноти, соцмережі, інше.
  if ((edit.kind === "game" || edit.kind === "developer") && Array.isArray(next.links)) next.links = sortLinks(next.links);

  if (edit.kind === "game") {
    // Covers are checked against the game as it will be: its Steam AppID and its itch.io links.
    if (edit.create || changes.some(({field})=>["covers","steam","links"].includes(field))) {
      const issues = coversIssues(next.covers,next);
      if (issues.length) throw problem(`Обкладинка: ${issues.join(" ")}`);
    }
    if (edit.origin === "itch" && !itchLinks(next).includes(edit.sourceUrl))
      throw problem("Посилання на гру в itch.io змінилося.",409);
    if (edit.create || changes.some(({field})=>field === "year" || field === "dates.releaseMilestone")) {
      const year = resolveReleaseYear(next.year,next.dates);
      if (year !== undefined) next.year = year;
    }
    if (next.steam?.appId != null && catalogue.some(game =>
      game.id !== edit.recordId && String(game.steam?.appId) === String(next.steam.appId)))
      throw problem("Гра з цим Steam AppID уже є в каталозі.",409);
  }
  if (edit.kind === "developer" && edit.create && typeof next.name === "string" && catalogue.some(dev =>
    dev.id !== edit.recordId && dev.name.toLocaleLowerCase("uk") === next.name.trim().toLocaleLowerCase("uk")))
    throw problem("Розробник із такою назвою вже є в каталозі.",409);
  const equivalent = edit.create && current ? {...next,updatedAt:current.updatedAt} : next;
  if (equal(current,equivalent)) return null;
  if (edit.create && current) throw problem("Запис із цим ID уже збережено.",409);

  if (edit.kind === "description") {
    if (typeof next.text !== "string" || next.text.length > 8000) throw problem("Опис має бути текстом до 8000 символів.");
    if (!next.text && !game.description?.trim()) delete catalogue[edit.recordId];
    else catalogue[edit.recordId] = next.text;
  } else if (edit.kind === "steamDescription") {
    const entry = next.entry;
    if (entry === undefined) delete catalogue.entries[edit.recordId];
    else {
      if (entry?.appId !== Number(edit.appId) || !["uk","en"].includes(entry.language) ||
          typeof entry.shortDescription !== "string" || !entry.shortDescription.trim() ||
          Object.keys(entry).some(key=>!["appId","language","shortDescription"].includes(key)))
        throw problem("Короткий опис Steam має містити AppID гри, мову uk або en та текст.");
      catalogue.entries[edit.recordId] = entry;
    }
  } else {
    const now = new Date().toISOString().slice(0,10);
    next.updatedAt = now;
    if (edit.create) catalogue.push(next);
    else catalogue[index] = next;
  }
  return {file,variable,audit,raw,dependency,dependencyRaw,catalogue,changes};
}

async function withValidatedPlan(plan, action) {
  if (!plan) return action();
  const tmp = at(plan.file)+"."+randomUUID()+".tmp";
  try {
    await writeFile(tmp,json(plan.catalogue),{flag:"wx"});
    if (plan.variable) {
      try {
        await run(process.execPath,[at("scripts/validate-data.mjs"),"--editor-save"],{
          cwd:root,windowsHide:true,timeout:30000,
          env:{...process.env,[plan.variable]:tmp},
        });
      } catch (error) {
        throw problem(`Перевірка даних не пройдена.\n${String(error.stderr || error.message).trim()}`);
      }
    }
    const check = async () => {
      if (await read(plan.file) !== plan.raw || await read(plan.dependency) !== plan.dependencyRaw)
        throw problem("Каталог змінився під час перевірки. Онови сторінку.",409);
    };
    await check();
    return await action(tmp,check);
  } finally { await rm(tmp,{force:true}); }
}

export async function submitCatalogEdit(kind,before,after,{id,title,group} = {}) {
  const recordId = id ?? after.id;
  const edit = makeCatalogEdit({
    kind, recordId, before, after, title:title ?? label(after), group,
    observedAt:new Date().toISOString(),create:kind !== "description" && !before,
  });
  if (!edit) return {id:recordId,notice:"unchanged"};
  let proposalId = edit.id;
  await withValidatedPlan(await editPlan(edit,edit.changes),async () => {
    const {raw,store} = await loadCatalogEdits();
    const duplicate = Object.values(store.entries).find(entry =>
      !entry.decision && catalogEditFingerprint(entry.edit) === catalogEditFingerprint(edit));
    if (duplicate) {
      proposalId = duplicate.edit.id;
      return;
    }
    store.entries[edit.id] = {edit};
    await saveStore(store,raw);
  });
  return {id:recordId,proposalId};
}

/**
 * Puts edits observed by an import (Steam or itch.io descriptions) into the queue: id → edit, or null when the
 * source has nothing to propose any more. Edits already applied or being applied are not offered again.
 */
export async function queueImportedEdits(observations) {
  const {raw,store} = await loadCatalogEdits();
  let pending = 0;
  let changed = false;
  for (const [id,edit] of observations) {
    const previous = store.entries[id];
    if (["applying","accepted"].includes(previous?.decision?.verdict) && !edit) continue;
    if (!edit) {
      if (previous) {
        delete store.entries[id];
        changed = true;
      }
      continue;
    }
    if (previous && (catalogEditFingerprint(previous.edit) === catalogEditFingerprint(edit) ||
      previous.decision?.verdict === "applying" || alreadyModerated(edit,previous))) continue;
    store.entries[id] = {edit,decision:previous?.decision};
    pending++;
    changed = true;
  }
  if (changed) await saveStore(store,raw);
  return pending;
}

export const queueSteamDescriptions = queueImportedEdits;

/**
 * Whether the moderator changed the proposed values before applying: a visitor's suggestion or an import «accepted
 * with changes». Compared as plain data, so that an untouched form (values written back as they were) is no change.
 */
/**
 * Which proposed values of a rejected suggestion go public: the panel's «Публікувати» boxes (`publish.<n>`, with the
 * marker `publishChoice` that they were there), or the defaults without them (the command line).
 */
export function publishedIndexes(edit, form) {
  if (!form?.has?.("publishChoice")) return null;
  return new Set(edit.changes.flatMap((change, index) => form.get(`publish.${index}`) === "1" ? [index] : []));
}

export const adjustedChanges = (proposed, original) => JSON.stringify(plain(proposed)) !== JSON.stringify(plain(original));

/**
 * The moderator's decision on an edit. `note` is the moderator's own; `explanation` is public: the history of an
 * applied edit shows it, and a visitor's suggestion carries it to «Долучитися» (scripts/decision-explanation.mjs).
 * `mine`: an edit the editor sent through the public form — the history names it the editor's.
 */
export async function decideCatalogEdit(edit,action,note,form,explanation = "",{mine = false} = {}) {
  if (!["accept","reject","reset"].includes(action)) throw problem("Невідоме рішення.");
  const {raw,store} = await loadCatalogEdits();
  const fingerprint = catalogEditFingerprint(edit);
  const previous = store.entries[edit.id]?.decision;
  if (previous?.fingerprint === fingerprint && previous.verdict === "accepted")
    throw problem("Правку вже застосовано.",409);
  if (action === "reset") {
    if (previous?.verdict === "applying") throw problem("Незавершений запис потрібно застосувати повторно.",409);
    // Imports (Steam, itch.io) propose their edits again by themselves; the editor's and visitors' edits would be lost.
    if (["editor", "community"].includes(edit.origin) || edit.kind === "steamDescription") store.entries[edit.id] = {edit};
    else delete store.entries[edit.id];
    await saveStore(store,raw);
    // A reset rejection is no longer public: the suggestion waits again.
    if (previous?.verdict === "rejected") await withdrawRejected(edit.id);
    return "reset";
  }
  const decidedAt = new Date().toISOString();
  const save = (currentRaw,decision) => {
    store.entries[edit.id] = {edit,decision};
    return saveStore(store,currentRaw);
  };
  if (action === "reject") {
    if (previous?.verdict === "applying") throw problem("Спочатку заверши застосування цієї правки.",409);
    // A visitor's suggestion leaves a public record: the fields, the explanation and the values the moderator chose to
    // publish, as they left them in the form (scripts/rejected-edits.mjs). Not the editor's own one sent through the form.
    const record = publishedOrigins.has(edit.origin) && !mine
      ? rejectedEntry(edit,{proposed:changesFor(edit,form),publish:publishedIndexes(edit,form),decidedAt,explanation}) : null;
    await save(raw,{fingerprint,verdict:"rejected",decidedAt,note,...(explanation ? {explanation} : {}),...(mine && edit.origin !== "editor" ? {mine:true} : {})});
    if (record) await publishRejected(record);
    else if (previous?.verdict === "rejected") await withdrawRejected(edit.id);
    return "rejected";
  }

  const proposed = previous?.fingerprint === fingerprint && previous.verdict === "applying" ?
    previous.changes : changesFor(edit,form);
  const plan = await editPlan(edit,proposed);
  // As applied: an engine's version in its name goes apart (engineVersionChanges).
  const changes = plan?.changes ?? proposed;
  // Finishing an interrupted application keeps the explanation given when it began, unless a new one is given.
  const publicExplanation = explanation || (previous?.verdict === "applying" ? previous.explanation ?? "" : "");
  // The editor's own edit (theirs, or theirs through the public form) is never «changed»; another's is when the
  // moderator touched its values (the engine's version split off by itself does not count).
  const own = mine || (previous?.verdict === "applying" && previous.mine) || edit.origin === "editor";
  const adjusted = !own && adjustedChanges(proposed, edit.changes);
  const decision = {fingerprint,verdict:"applying",decidedAt,note,changes,...(publicExplanation ? {explanation:publicExplanation} : {}),
    ...(own && edit.origin !== "editor" ? {mine:true} : {}),...(adjusted ? {adjusted:true} : {})};
  if (previous?.verdict === "applying") {
    decision.backup = previous.backup;
    decision.audit = previous.audit;
  }
  await withValidatedPlan(plan,async (tmp,check) => {
    if (plan) {
      decision.backup = join("data","backups","manual",`${edit.kind}-${randomUUID()}.json`);
      await mkdir(dirname(at(decision.backup)),{recursive:true});
      await copyFile(at(plan.file),at(decision.backup));
      if (plan.audit) {
        const kind = edit.kind;
        decision.audit = {
          action:edit.create ? (kind === "game" ? "game_created" : "developer_added") : `${kind}_updated`,
          [`${kind}Id`]:edit.recordId,editedAt:decidedAt,changedFields:changes.map(change=>change.field),
          beforeHash:hash(plan.raw),afterHash:hash(json(plan.catalogue)),backup:decision.backup.split("\\").join("/"),
          proposalId:edit.id,
        };
      }
    }
    const applying = await save(raw,decision);
    if (plan) {
      try { await check(); }
      catch (error) {
        if (previous) await save(applying,previous);
        else await save(applying,undefined);
        throw error;
      }
      await rename(tmp,at(plan.file));
    }
    if (decision.audit) {
      const audit = files[edit.kind][2];
      const history = await read(audit).catch(error => {
        if (error.code === "ENOENT") return "";
        throw error;
      });
      if (!history.includes(`"proposalId":${JSON.stringify(edit.id)}`)) {
        await mkdir(dirname(at(audit)),{recursive:true});
        await appendFile(at(audit),JSON.stringify(decision.audit)+"\n");
      }
    }
    // Публічна історія правок: що саме змінилося і звідки. Повторне застосування не дублює запис.
    if (plan) {
      const appliedAt = previous?.verdict === "applying" && previous.fingerprint === fingerprint ? previous.decidedAt : decidedAt;
      await appendHistory([historyEntry(edit,{changes,appliedAt,explanation:publicExplanation,mine:decision.mine,adjusted:decision.adjusted})]);
    }
    await save(applying,{...decision,verdict:"accepted"});
  });
  // Rejected before, accepted after all: the record of the rejection goes.
  if (previous?.verdict === "rejected") await withdrawRejected(edit.id);
  return "applied";
}
