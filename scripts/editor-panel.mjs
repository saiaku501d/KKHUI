import { createServer } from "node:http";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { isAllowedDeveloperAvatar } from "./avatar-url.mjs";
import { imageKinds, pendingUploads, readUploadedManifest, saveUploadedImage, uploadedManifestPath } from "./image-upload.mjs";
import { coverPreviewOrigins } from "./cover-editor.mjs";
import { validLocalCover } from "./covers-core.mjs";
import {
  renderGameEditor, saveGameFromForm, renderNewGame, createGameFromForm,
} from "./game-editor.mjs";
import {
  renderDeveloperEditor, renderNewDeveloper, newDeveloperPrefill, saveDeveloperFromForm, createDeveloperFromForm,
} from "./developer-editor.mjs";
import { renderParticipationEditor, saveParticipationFromForm } from "./participation-editor.mjs";
import { fetchNewsDraft, renderNewsEditor, saveNews } from "./news-editor.mjs";
import { fetchMaterialDraft, renderMaterialsEditor, saveMaterial } from "./materials-editor.mjs";
import { renderCatalogNewsEditor, saveCatalogNews } from "./catalog-news-editor.mjs";
import { reportDecisions, suggestionSettings, syncSuggestions } from "./suggestions-sync.mjs";
import { decideCatalogEdit, editableFields, proposalInput } from "./catalog-edits.mjs";
import { historyFieldName, historySubject } from "./edit-fields.mjs";
import { safeByDefault } from "./rejected-edits.mjs";
import { platformName, sortLinks } from "../src/lib/platforms.ts";
import { developerLinksForGame } from "../src/lib/game-resources.ts";
import { isActiveLink } from "./link-status.mjs";
import { textDiff } from "./text-diff.mjs";
import { descriptionLanguages } from "./language-detect.js";
import { formatHistoryValue } from "../src/lib/edit-history.ts";
import { DATE_TYPES } from "./game-dates.mjs";
import { cleanExplanation, explanationLimit } from "./decision-explanation.mjs";
import { availabilityLabels, releaseLabels } from "../src/lib/labels.ts";
import {
  confirmLocalizations, renderLocalizationReview, renderWarningClaims, renderWarningStandards, saveWarningClaim, saveWarningStandard,
} from "./warning-claims-editor.mjs";

const run = promisify(execFile);
const root = fileURLToPath(new URL("../", import.meta.url));
const queueScript = join(root, "scripts", "review-queue.mjs");
const gameEditorUiScript = join(root, "scripts", "game-editor-ui.js");
// «Новини каталогу»: the page's script and the markup it shares with the site (for the preview).
const catalogNewsScripts = {
  "/catalog-news-editor/ui.js": join(root, "scripts", "catalog-news-editor-ui.js"),
  "/catalog-news-editor/markup.js": join(root, "scripts", "news-markup.js"),
};
const developerEditorUiScript = join(root, "scripts", "developer-editor-ui.js");
const formDraftScript = join(root, "scripts", "form-drafts.js");
const linkEditorScript = join(root, "scripts", "link-editor-ui.js");
const browserScripts = {
  "/admin/link-editor.js": linkEditorScript,
  "/admin/source-descriptions.js": join(root, "scripts", "source-descriptions-ui.js"),
  "/admin/language-detect.js": join(root, "scripts", "language-detect.js"),
  "/admin/cover-editor.js": join(root, "scripts", "cover-editor-ui.js"),
  "/admin/image-upload.js": join(root, "scripts", "image-upload-ui.js"),
  "/admin/engines.mjs": join(root, "scripts", "engines.mjs"),
  "/admin/engine-editor.js": join(root, "scripts", "engine-editor-ui.js"),
};
const warningClaimsUiScript = join(root, "scripts", "warning-claims-ui.js");
const queueFile = join(root, "data", "review", "unified-queue.json");

// Keys and addresses from .env (e.g. the visitors' suggestions: SUGGESTIONS_URL, SUGGESTIONS_TOKEN).
try { process.loadEnvFile(join(root, ".env")); } catch (error) { if (error.code !== "ENOENT") throw error; }

// Visitors' suggestions are taken into the queue by themselves whenever it is shown, at most once a minute.
const suggestionSync = { at: 0, text: "", error: false };
async function takeSuggestions() {
  let settings;
  try { settings = suggestionSettings(); } catch (error) { Object.assign(suggestionSync, { text: error.message, error: true }); return; }
  if (!settings || Date.now() - suggestionSync.at < 60000) return;
  suggestionSync.at = Date.now();
  try {
    const result = await syncSuggestions({ settings });
    // The decisions made since: the public «Правки» page shows what became of each suggestion.
    await reportDecisions({ settings });
    if (result.taken) Object.assign(suggestionSync, { text: `Нових пропозицій відвідувачів: ${result.taken}.`, error: false });
    else if (suggestionSync.error) Object.assign(suggestionSync, { text: "", error: false });
  } catch (error) {
    Object.assign(suggestionSync, { text: `Пропозиції відвідувачів не завантажено: ${error.message}`, error: true });
  }
}
const avatarTypes = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif" };
// A request path with its escapes decoded; null when they are malformed.
const decodedPath = (path) => { try { return decodeURIComponent(path); } catch { return null; } };
const HOST = "127.0.0.1";
const PORT = 4311;
const BASE = `http://${HOST}:${PORT}`;
const csrfToken = randomBytes(32).toString("hex");

const states = {
  needs_review: "Потребує перевірки",
  changed: "Перевірити повторно",
  accepted: "Прийнято",
  rejected: "Відхилено",
  observed: "Спостереження",
};
const origins = {
  catalog_editor: "Форма редактора",
  catalog_steam: "Steam · Правка",
  catalog_itch: "itch.io · Правка",
  catalog_community: "Пропозиція відвідувача",
  steam_localization: "Steam · Локалізація",
  steam_history: "Steam · Історія",
  community: "Спільнота",
};

const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[c]);

/**
 * The public explanation of a decision: why a suggestion or an edit was changed or rejected. The history of an applied
 * edit shows it, and «Долучитися» shows it beside a visitor's suggestion. Prefilled with the one already given.
 */
const explanationField = item => `<label for="explanation">Пояснення для сайту (публічне, необов'язково)</label>
      <textarea id="explanation" name="explanation" maxlength="${explanationLimit}" placeholder="Що змінено в правці чи чому її відхилено — видно в історії змін і на сторінці «Долучитися»">${escapeHtml(item.explanation ?? "")}</textarea>`;

function sourceHref(value) {
  try {
    const u = new URL(value);
    return u.protocol === "https:" || u.protocol === "http:" ? u.href : null;
  } catch { return null; }
}

function pretty(value) {
  if (value === undefined) return "—";
  if (typeof value === "string") return value;
  return JSON.stringify(value, null, 2);
}
function historyValue(field,value) {
  if (field === "isEarlyAccess" && typeof value === "boolean") {
    return value ? "Є позначка раннього доступу" : "Позначки раннього доступу немає";
  }
  return pretty(value);
}
function itemStatus(item) {
  return item.status === "accepted" ? (item.edit ? "Застосовано" : "Переглянуто") : states[item.status];
}

function proposalOptions(options, selected) {
  return Object.entries(options).map(([value,label]) =>
    `<option value="${escapeHtml(value)}"${value === selected ? " selected" : ""}>${escapeHtml(label)}</option>`).join("");
}

/**
 * Names the values of an edit refer to: developers by ID and the links a description can cite (the record's own
 * and, for a game, its developers'). Read on each page, so the panel follows the files.
 */
function recordContext(edit) {
  const read = file => JSON.parse(readFileSync(join(root, "src", "data", file), "utf8"));
  const developers = read("developers.json");
  const record = edit.kind === "developer" ? developers.find(item => item.id === edit.recordId)
    : read("games.json").find(item => item.id === edit.recordId);
  const changed = edit.changes.find(change => change.field === "links")?.after ?? [];
  const ownLinks = [...(record?.links ?? []), ...changed];
  const developerLinks = edit.kind === "developer" ? [] : developers.filter(item => record?.developerIds?.includes(item.id))
    .flatMap(item => (item.links ?? []).map(link => ({...link, label: `${link.label || link.platform} · ${item.name}`})));
  return {developers: new Map(developers.map(item => [item.id, item.name])), links: [...ownLinks, ...developerLinks]};
}

/**
 * The record's own pages (stores, site, socials) as the catalog has them now: to check an edit against them; for a game
 * also its developers' pages its page offers (src/lib/game-resources.ts). The links that no longer work and those not
 * shown on the site are left out.
 */
function resourcesHtml(kind, id) {
  if (!id) return "";
  const read = file => JSON.parse(readFileSync(join(root, "src", "data", file), "utf8"));
  const developers = read("developers.json");
  const record = (kind === "developer" ? developers : read("games.json")).find(item => item.id === id);
  const developerLinks = kind === "game" && record ? developerLinksForGame(record, developers) : [];
  const links = sortLinks([...(record?.links ?? []), ...developerLinks].filter(link => link.public !== false && isActiveLink(link)));
  if (!links.length) return "";
  const host = url => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; } };
  return `<details class="resources" open><summary>Ресурси ${kind === "developer" ? "розробника" : "гри"} <span class="mini">(${links.length})</span></summary>
    <ul>${links.map(link => `<li><a href="${escapeHtml(link.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(link.label || platformName(link.platform))}</a> <span class="mini">${escapeHtml(host(link.url))}</span></li>`).join("")}</ul></details>`;
}

/** A value as text a person reads, like on the public page of an edit: «—» for nothing. */
function readable(edit, change, value, context) {
  return formatHistoryValue(historyFieldName(edit.kind, change.field), value, context);
}

/** What changed between two readable values: removed words struck through, added ones marked. */
function diffHtml(before, after, title = "Що змінилося", always = false) {
  if (before === "—" || after === "—" || before === after) return "";
  const parts = textDiff(before, after);
  if (!always && !parts.some(part => part.type === "same")) return "";
  return `<details class="diff" open><summary>${escapeHtml(title)}</summary><div class="value">${parts.map(({type, text}) =>
    type === "same" ? escapeHtml(text) : `<${type === "added" ? "ins" : "del"}>${escapeHtml(text)}</${type === "added" ? "ins" : "del"}>`).join("")}</div></details>`;
}

/** Descriptions from sources, one block each: its source, language, date and text in plain fields. */
function descriptionsEditor(change, index, context) {
  const name = `change.${index}.desc`;
  const linkName = id => context.links.find(link => link.id === id)?.label ?? id;
  const entries = change.after ?? [];
  return `<input type="hidden" name="change.${index}.descriptions" value="1">${entries.map((entry, i) => `
    <div class="desc-entry">
      <strong>${escapeHtml(linkName(entry.linkId))}</strong>
      <input type="hidden" name="${name}.${i}.linkId" value="${escapeHtml(entry.linkId)}">
      <div class="desc-meta">
        <label>Мова<select name="${name}.${i}.language">${proposalOptions(descriptionLanguages, entry.language)}</select></label>
        <label>Дата, коли текст узято<input type="date" name="${name}.${i}.observedOn" value="${escapeHtml(entry.observedOn)}"></label>
      </div>
      <label>Текст<textarea name="${name}.${i}.text" rows="${Math.min(16, Math.max(4, String(entry.text ?? "").split("\n").length + 1))}">${escapeHtml(entry.text)}</textarea></label>
    </div>`).join("")}
    <p class="mini">Щоб прибрати опис, очисти його текст.</p>`;
}

function proposalEditor(edit,change,index,context) {
  const value = proposalInput(change);
  const id = `change-${index}`;
  const name = `change.${index}`;
  const label = `<label for="${id}">Запропоноване значення</label>`;
  const options = change.field.startsWith("localization.") ? availabilityLabels
    : change.field === "releaseStatus" ? releaseLabels : null;
  if (options) return `${label}<select id="${id}" name="${name}">${proposalOptions(options,value)}</select>`;
  if (change.field.startsWith("dates.")) {
    const slot = change.field.split(".")[1];
    const {date,kind,sourceUrl} = change.after ?? {};
    return `<label for="${id}">Дата</label><input id="${id}" name="${name}.date" value="${escapeHtml(date)}" placeholder="YYYY-MM-DD" maxlength="10">
      <label>Подія<select name="${name}.kind">${proposalOptions({"":"—",...DATE_TYPES[slot]},kind)}</select></label>
      <label>Джерело<input type="url" name="${name}.sourceUrl" value="${escapeHtml(sourceUrl)}"></label>`;
  }
  if (edit.kind === "steamDescription") {
    return `${label}<textarea id="${id}" name="${name}.text" rows="5">${escapeHtml(change.after?.shortDescription)}</textarea>
      <label>Мова<select name="${name}.language">${proposalOptions({uk:"Українська",en:"Англійська"},change.after?.language)}</select></label>`;
  }
  if (change.field === "sourceDescriptions") return descriptionsEditor(change, index, context);
  if (typeof change.after === "string" || change.after == null) {
    return `${label}<textarea id="${id}" name="${name}" rows="${value.includes("\n") ? 6 : 2}">${escapeHtml(value)}</textarea>`;
  }
  // Lists and objects: read as text first; the raw value can still be changed when needed.
  return `<strong>Запропоновано</strong><div class="value">${escapeHtml(readable(edit, change, change.after, context))}</div>
    <details class="json"><summary>Змінити значення (JSON)</summary>
      <textarea id="${id}" name="${name}" rows="${Math.min(16, value.split("\n").length + 1)}">${escapeHtml(value)}</textarea></details>`;
}

function short(value, n = 100) {
  const s = String(value ?? "");
  return s.length > n ? s.slice(0, n) + "…" : s;
}

async function cli(...args) {
  try {
    return await run(process.execPath, [queueScript, ...args], {
      cwd: root, windowsHide: true, timeout: 30000, maxBuffer: 2 * 1024 * 1024,
    });
  } catch (error) {
    throw new Error(String(error.stderr || error.message).trim());
  }
}

// The catalog's own images (avatars, local covers) the data points at but R2 does not have yet, as npm run
// covers:upload last saw it: the site would show a placeholder for them until they are put there.
const imageUploads = { pending: [] };
async function checkImageUploads() {
  try {
    const [games, developers, manifest] = await Promise.all([
      readFile(join(root, "src", "data", "games.json"), "utf8").then(JSON.parse),
      readFile(join(root, "src", "data", "developers.json"), "utf8").then(JSON.parse),
      readUploadedManifest(join(root, uploadedManifestPath)),
    ]);
    imageUploads.pending = await pendingUploads({ games, developers, publicDir: join(root, "public"), manifest });
  } catch { imageUploads.pending = []; }
}

async function queueItems() {
  await takeSuggestions();
  await checkImageUploads();
  await cli("build");
  const queue = JSON.parse(await readFile(queueFile, "utf8"));
  if (!Array.isArray(queue.items)) throw new Error("У unified-queue.json немає масиву items");
  return queue.items;
}

// Серіалізуємо операції: одночасні запити не конфліктують з файлами рішень.
let taskChain = Promise.resolve();
function serialize(task) {
  const result = taskChain.then(task);
  taskChain = result.catch(() => {});
  return result;
}

function respond(res, code, body, type = "text/html; charset=utf-8") {
  res.writeHead(code, {
    "Content-Type": type,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    // Зображення: локальні аватари панелі та дозволені зовнішні аватари розробників.
    "Content-Security-Policy": `default-src 'none'; img-src 'self' https://i.postimg.cc ${coverPreviewOrigins.join(" ")} https://i.ytimg.com; style-src 'unsafe-inline'; script-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`,
  });
  res.end(body);
}

function redirect(res, id, notice) {
  const query = new URLSearchParams({ status: "all", id, notice });
  res.writeHead(303, { Location: `/?${query}`, "Cache-Control": "no-store" });
  res.end();
}

function redirectEditor(res, outcome, path, anchor = "") {
  if (outcome.proposalId) return redirect(res,outcome.proposalId,"submitted");
  const query = new URLSearchParams({id:outcome.id,notice:outcome.notice});
  res.writeHead(303,{Location:`${path}?${query}${anchor}`,"Cache-Control":"no-store"});
  res.end();
}

const styles = `
.sync-note,.sync-error{padding:9px max(20px,calc((100vw - 1360px)/2));font-size:.88rem}.sync-note{background:#1e3324;color:#cdeed7}.sync-error{background:#3d2227;color:#ffd0d6}
label.check{display:flex;align-items:center;gap:8px;margin:8px 0;font-weight:500}label.check input{width:auto}
.resources{margin:8px 0;padding:6px 10px;border:1px solid #2c3546;border-radius:8px;background:#141a23}.resources summary{cursor:pointer;font-weight:600}.resources ul{margin:6px 0 2px;padding-left:18px;columns:2 220px}.resources li{margin:2px 0;break-inside:avoid}
.visitor-comment{margin:8px 0;padding:8px 12px;border-left:3px solid #6279bd;background:#1d2433;color:#d3dbea;white-space:pre-line}
:root{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;color-scheme:dark;background:#0e1119;color:#eff2f8}
*{box-sizing:border-box}body{margin:0}a{color:#aabcf8;text-decoration:none}a:hover{text-decoration:underline}
header{padding:23px max(20px,calc((100vw - 1360px)/2));border-bottom:1px solid #2e3542;background:#151a24}
header h1{font-size:1.55rem;margin:0 0 5px}header p{margin:0;color:#aab4c5;font-size:.9rem}
main{max-width:1400px;margin:auto;padding:20px;display:grid;grid-template-columns:minmax(330px, 0.94fr) minmax(400px,1.15fr);gap:18px;align-items:start}
main.single{display:block;max-width:1320px}.item-nav{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;margin:0 0 12px}
.item-nav .next{margin-left:auto}main.single .list{max-height:none}
.panel{border:1px solid #303948;border-radius:12px;background:#1b202b;min-width:0;overflow:hidden}
.panel-title{padding:17px 18px;border-bottom:1px solid #303948;font-size:1.12rem;font-weight:650;margin:0}
.filters{display:grid;grid-template-columns:1fr 1fr;gap:10px;padding:15px}
.filters input{grid-column:1/-1}input,select,textarea{width:100%;border:1px solid #485162;background:#101722;border-radius:7px;color:#eff2f8;padding:10px;font:inherit}
input:focus,select:focus,textarea:focus{outline:2px solid #8098de}textarea{min-height:78px;resize:vertical}
button,.button{border:0;border-radius:7px;padding:10px 14px;font:inherit;cursor:pointer;background:#566fb9;color:white}
button:hover{filter:brightness(1.12)}.secondary{background:#384253}.danger{background:#793f4c}.muted{color:#a8b3c5}
.filters button{grid-column:1/-1}.list{max-height:64vh;overflow:auto}.item{display:block;padding:14px 18px;border-top:1px solid #303948;color:#ecf0f6}
.item:hover{text-decoration:none;background:#262e3d}.item.selected{background:#2b3550;box-shadow:inset 3px 0 #90a9fa}
.item-title{font-size:.93rem;font-weight:600;margin:5px 0}.mini{font-size:.76rem;color:#acb8c9}
.tag{display:inline-block;padding:3px 7px;border-radius:5px;font-size:.72rem;background:#353d4c;color:#dfe6f4}
.tag.needs_review{background:#3d3a2e;color:#f3d78b}.tag.changed{background:#4e3541;color:#ffbfce}
.tag.accepted{background:#273e38;color:#adddca}.tag.rejected{background:#393941;color:#c2c2cc}
.details{padding:20px}.details h2{font-size:1.38rem;margin:3px 0 12px}.details h3{font-size:1rem;margin:24px 0 10px}
.meta{display:flex;flex-wrap:wrap;gap:8px 12px;color:#a8b3c5;font-size:.82rem;margin:12px 0}
.summary{line-height:1.6;color:#d5dcea;overflow-wrap:anywhere}.actions{border-top:1px solid #354050;margin-top:22px;padding-top:19px}
.actions .buttons{display:flex;gap:9px;flex-wrap:wrap;margin-top:13px}
.decision-layout{display:grid;grid-template-columns:minmax(0,1fr) 250px;gap:18px;align-items:start}
.decision-layout .proposal-values{margin-top:0}
.decision-panel{position:sticky;top:14px;border:1px solid #38465a;border-radius:9px;padding:12px;background:#161c27}
.decision-panel textarea{min-height:70px}.decision-panel .buttons{flex-direction:column}.decision-panel .buttons button{width:100%}
.compare{display:grid;grid-template-columns:1fr 1fr;gap:10px}.compare div{padding:12px;background:#131925;border:1px solid #333e4e;border-radius:8px;min-width:0}
.compare strong{display:block;color:#adbad0;font-size:.78rem;margin-bottom:8px}.compare pre,.raw pre{white-space:pre-wrap;overflow-wrap:anywhere;margin:0;font:inherit;font-size:.9rem}
.changes{width:100%;border-collapse:collapse;font-size:.88rem}.changes th,.changes td{padding:10px;border-bottom:1px solid #354050;text-align:left;vertical-align:top}
.changes td{overflow-wrap:anywhere;max-width:250px}.raw{margin-top:23px}.raw summary{cursor:pointer;color:#aabcf8}.raw pre{font-size:.78rem;max-height:320px;overflow:auto;padding:12px;margin-top:10px;background:#0f141d;border-radius:7px}
.proposal-values{display:grid;gap:15px;margin:15px 0}.proposal-values fieldset{min-width:0;border:1px solid #38465a;border-radius:8px;padding:10px}
.proposal-values textarea{min-height:46px}
.proposal-values .value{white-space:pre-line;overflow-wrap:anywhere;background:#101722;border:1px solid #303948;border-radius:7px;padding:9px 10px;max-height:420px;overflow-y:auto;font-size:.88rem;line-height:1.5}
.diff{margin:0 0 10px}.diff summary{cursor:pointer;font-size:.85rem;color:#aabcf8;margin-bottom:6px}
.diff ins{background:#1f4a33;color:#d7ffe6;text-decoration:none;border-radius:3px}.diff del{background:#4c2328;color:#ffd6db;border-radius:3px}
.desc-entry{border:1px solid #303948;border-radius:8px;padding:10px;margin-bottom:10px}.desc-entry>strong{display:block;margin-bottom:6px}
.desc-meta{display:grid;grid-template-columns:1fr 1fr;gap:8px}details.json{margin-top:8px}details.json summary{cursor:pointer;font-size:.85rem;color:#aabcf8}.proposal-values .compare div{min-width:0}
.proposal-values .compare label{display:block;margin-bottom:7px}.proposal-values pre{max-height:260px;overflow:auto}
.notice{margin:14px 0;padding:11px;border:1px solid #566e9c;border-radius:8px;background:#28364c}.empty{padding:20px;color:#aab4c5}
.status-counts{display:flex;flex-wrap:wrap;gap:10px;margin:0 0 15px}.status-counts span{color:#b7c3d6;font-size:.85rem}
@media(max-width:880px){.decision-layout{grid-template-columns:1fr}.decision-panel{position:sticky;top:auto;bottom:0;z-index:2}main{grid-template-columns:1fr}.list{max-height:350px}.compare{grid-template-columns:1fr}}
`;

function urlFor(itemId, search) {
  const q = new URLSearchParams(search);
  q.set("id", itemId);
  q.delete("notice");
  return `/?${q.toString()}`;
}

function detailHtml(item) {
  if (!item) return `<div class="empty">Вибери запис із черги.</div>`;
  const d = item.details ?? {};
  const rawLink = sourceHref(item.sourceUrl);
  const link = rawLink ? `<a href="${escapeHtml(rawLink)}" target="_blank" rel="noopener noreferrer">Відкрити джерело</a>` : "";
  const editLink = item.gameId ? `<p><a href="/game-editor?id=${encodeURIComponent(item.gameId)}">Редагувати картку гри</a></p>` : "";
  const developerLink = item.developerId ? `<p><a href="/developer-editor?id=${encodeURIComponent(item.developerId)}">Редагувати розробника</a></p>` : "";
  if (item.edit) return proposalDetail(item,link,item.edit.create && item.status !== "accepted" ? "" : editLink+developerLink);
  let compare = "";
  if (item.origin === "steam_localization") {
    compare = `<h3>Порівняння локалізації</h3><div class="compare">
      <div><strong>Каталог</strong><pre>${escapeHtml(pretty(d.currentValue))}</pre></div>
      <div><strong>Steam</strong><pre>${escapeHtml(pretty(d.observedValue))}</pre></div>
    </div><p class="mini">Наявність мови у Steam не встановлює дату появи локалізації.</p>`;
  } else if (item.origin === "steam_history") {
    const fields = Array.isArray(d.fields) ? d.fields : [];
    compare = `<h3>Виявлені зміни</h3>${fields.length ? `<table class="changes"><thead><tr><th>Поле</th><th>Було</th><th>Стало</th></tr></thead><tbody>${fields.map(f => `<tr>
      <td>${escapeHtml(f.label ?? f.field)}</td><td>${escapeHtml(short(historyValue(f.field,f.before), 280))}</td>
      <td>${escapeHtml(short(historyValue(f.field,f.after), 280))}</td></tr>`).join("")}</tbody></table>` : `<p class="muted">Змінені поля не деталізовані.</p>`}`;
    if (Array.isArray(d.otherChangedFields) && d.otherChangedFields.length) {
      compare += `<p class="mini">Інші поля: ${escapeHtml(d.otherChangedFields.join(", "))}</p>`;
    }
  } else if (item.origin === "community") {
    compare = `<h3>Повідомлення</h3><p class="summary">${escapeHtml(d.message ?? item.summary)}</p>`;
    // A visitor's claim or dispute: the claims editor (for a claim, with everything it says filled in).
    if (["claim", "claim_dispute"].includes(d.type) && typeof d.editor === "string" && d.editor.startsWith("/warning-claims?")) {
      compare += `<p><a class="button" href="${escapeHtml(d.editor)}">${d.type === "claim" ? "Відкрити в редакторі тверджень" : "Відкрити твердження запису"}</a></p>`;
    }
    // A visitor's new developer: the form of a new developer with the name and the link already there.
    if (d.type === "new_developer" && !item.developerId && typeof d.editor === "string" && d.editor.startsWith("/developer-editor/new?")) {
      compare += `<p><a class="button" href="${escapeHtml(d.editor)}">Створити розробника з цим посиланням</a></p>`;
    }
    // A visitor's material: the materials editor with the record and the address already there.
    if (d.type === "material" && typeof d.editor === "string" && d.editor.startsWith("/materials-editor?")) {
      compare += `<p><a class="button" href="${escapeHtml(d.editor)}">Відкрити в редакторі матеріалів</a></p>`;
    }
    // A visitor's news: the news editor with the game and the post already there.
    if (d.type === "news" && item.gameId && sourceHref(d.sourceUrls?.[0])) {
      compare += `<p><a class="button" href="/news-editor?${escapeHtml(new URLSearchParams({ game: item.gameId, url: d.sourceUrls[0] }).toString())}">Відкрити в редакторі новин</a></p>`;
    }
    // A visitor's new game: the form of a new game with its link already there.
    // A new game, or a game found on a known developer's page (one like a catalog game links «Редагувати картку гри» too).
    if ((d.type === "new_game" || d.type === "discovered_game") && (!item.gameId || d.type === "discovered_game") && sourceHref(d.sourceUrls?.[0])) {
      compare += `<p><a class="button" href="/game-editor/new?${escapeHtml(new URLSearchParams({ link: d.sourceUrls[0] }).toString())}">Створити гру з цим посиланням</a></p>`;
    }
    if (Array.isArray(d.sourceUrls)) {
      compare += d.sourceUrls.map(u => {
        const href = sourceHref(u);
        return href ? `<p><a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(short(u, 120))}</a></p>` : "";
      }).join("");
    }
  }
  return `<div class="details">
    <span class="tag ${escapeHtml(item.status)}">${escapeHtml(itemStatus(item))}</span>
    <h2>${escapeHtml(item.title)}</h2>
    <div class="meta"><span>${escapeHtml(origins[item.origin] ?? item.origin)}</span>
      <span>Гра: ${escapeHtml(item.gameId ?? "—")}</span>
      <span>Розробник: ${escapeHtml(item.developerId ?? "—")}</span>
      <span>${escapeHtml(item.observedAt ?? "")}</span></div>
    <p class="summary">${escapeHtml(item.summary)}</p>${link ? `<p>${link}</p>` : ""}
    ${editLink}${developerLink}
    ${resourcesHtml(item.developerId && !item.gameId ? "developer" : "game", item.gameId ?? item.developerId)}
    ${compare}
    ${item.status === "observed" ? "" : `<form class="actions" method="post" action="/decision">
      <h3>Редакторське рішення</h3>
      <p class="mini">Для зміни полів каталогу подай правку через форму гри або розробника.</p>
      <input type="hidden" name="token" value="${csrfToken}">
      <input type="hidden" name="id" value="${escapeHtml(item.id)}">
      <input type="hidden" name="fingerprint" value="${escapeHtml(item.fingerprint)}">
      <label for="note">Примітка для себе (не публікується)</label>
      <textarea id="note" name="note" maxlength="500" placeholder="Причина рішення або що потрібно перевірити"></textarea>
      ${item.id.startsWith("community:") ? explanationField(item) : ""}
      <div class="buttons">
        <button type="submit" name="action" value="accept">Позначити переглянутим</button>
        <button type="submit" class="danger" name="action" value="reject">Відхилити</button>
        <button type="submit" class="secondary" name="action" value="reset">Скинути рішення</button>
      </div>
    </form>`}
    <details class="raw"><summary>Технічні дані запису</summary><pre>${escapeHtml(JSON.stringify(d, null, 2))}</pre></details>
  </div>`;
}

function proposalDetail(item, link, editLink) {
  const {edit} = item;
  const applied = item.status === "accepted";
  const context = recordContext(edit);
  // A visitor's suggestion, if rejected, leaves a public record (scripts/rejected-edits.mjs): each value goes public only
  // when its box is ticked, as it stands in the field above it — cleaned by the moderator if needed. Values from a
  // dictionary are ticked from the start, free text is not.
  const publishable = edit.origin === "community" && !applied && !item.applying;
  const values = (item.appliedChanges ?? edit.changes).map((change,index) => {
    const field = editableFields[edit.kind][change.field];
    const diff = diffHtml(readable(edit, change, change.before, context), readable(edit, change, change.after, context));
    const publish = publishable ? `<label class="check publish"><input type="checkbox" name="publish.${index}" value="1"${safeByDefault(historyFieldName(edit.kind, change.field), change.after) ? " checked" : ""}> Публікувати це значення, якщо відхилю</label>` : "";
    return `<fieldset><legend>${escapeHtml(field)}</legend>${diff}<div class="compare"><div><strong>У каталозі до правки</strong><div class="value">${escapeHtml(readable(edit, change, change.before, context))}</div></div>
      <div>${applied || item.applying ? `<strong>${applied ? "Записано" : "Значення для завершення"}</strong><div class="value">${escapeHtml(readable(edit, change, change.after, context))}</div>` :
        proposalEditor(edit,change,index,context)}${publish}</div>
    </div></fieldset>`;
  }).join("");
  // An import whose source text changed since it was last read: what changed there, to carry over into a corrected text.
  const sourceChanges = (edit.sourceChanges ?? []).map(change =>
    diffHtml(change.before, change.after, `Що змінилося на ${URL.parse(change.url)?.hostname ?? "джерелі"} з минулого разу`, true)).join("");
  // A visitor's suggestion: who signed it (published with the applied edit), its number and the comment (not published).
  // The comment shows without a signature too: most visitors do not sign.
  const visitor = edit.author || edit.comment ? `<p class="meta">${edit.author ? `Підпис: <strong>${escapeHtml(edit.author)}</strong>` : "Без підпису"}${edit.ref ? ` · № ${escapeHtml(edit.ref)}` : ""}</p>
    ${edit.comment ? `<blockquote class="visitor-comment">${escapeHtml(edit.comment)}</blockquote>` : ""}` : "";
  const subject = edit.create ? null : historySubject(edit.kind, edit.recordId);
  const details = `<h2>${escapeHtml(item.title)}</h2><p class="meta">${escapeHtml(origins[item.origin])} · ${escapeHtml(item.observedAt)}</p>${visitor}
    ${link ? `<p>${link}</p>` : ""}${editLink}${subject ? resourcesHtml(subject.kind, subject.id) : ""}
    ${item.previousDecision ? '<p class="mini">Попередня черга зберегла рішення окремо. Тут можна перевірити правку та застосувати її.</p>' : ""}
    ${item.note ? `<p>${escapeHtml(item.note)}</p>` : ""}
    ${item.explanation ? `<p class="public-explanation"><strong>Пояснення для сайту:</strong> ${escapeHtml(item.explanation)}</p>` : ""}`;
  return `<div class="details"><span class="tag ${escapeHtml(item.status)}">${escapeHtml(itemStatus(item))}</span>${details}
    ${sourceChanges ? `<div class="proposal-values source-changes">${sourceChanges}</div>` : ""}
    ${applied ? `<div class="proposal-values">${values}</div>` :
    `<form class="actions decision-layout" method="post" action="/decision"><div class="proposal-values">${values}</div>
      <!-- The decision stays in view beside long edits: a column of its own that follows the scroll. -->
      <aside class="decision-panel" aria-label="Редакторське рішення">
      <input type="hidden" name="token" value="${csrfToken}">
      <input type="hidden" name="id" value="${escapeHtml(item.id)}">
      <input type="hidden" name="fingerprint" value="${escapeHtml(item.fingerprint)}">
      <label for="note">Примітка для себе (не публікується)</label><textarea id="note" name="note" maxlength="500"></textarea>
      ${explanationField(item)}
      ${edit.origin === "community" ? `<label class="check"><input type="checkbox" name="mine" value="1"> Це моя правка — надіслана через публічну форму (в історії — «Редактор»)</label>` : ""}
      ${publishable ? `<input type="hidden" name="publishChoice" value="1"><p class="mini publish-note">Якщо відхилиш, на сайті буде запис про відхилення: поля, пояснення й значення з позначкою «Публікувати» — такі, як у полях ліворуч. Зайве почисть там: змінене буде позначено «Відредаговано редактором». Адреси — лише доменом. «Це моя правка» — без запису.</p>` : ""}
      <div class="buttons"><button type="submit" name="action" value="accept">${item.applying ? "Завершити застосування" : "Прийняти й застосувати"}</button>
      ${item.applying ? "" : '<button class="danger" type="submit" name="action" value="reject">Відхилити</button><button class="secondary" type="submit" name="action" value="reset">Скинути рішення</button>'}</div>
      </aside>
    </form>`}</div>`;
}

function page(items, url) {
  const source = url.searchParams.get("source") ?? "all";
  const status = url.searchParams.get("status") ?? "pending";
  const mode = source === "steam_history" && status === "pending" ? "observed" : status;
  const search = (url.searchParams.get("q") ?? "").slice(0, 150);
  const id = url.searchParams.get("id");
  const notice = url.searchParams.get("notice");
  const filtered = items.filter(item => {
    if (mode === "pending" && !["needs_review", "changed"].includes(item.status)) return false;
    if (mode !== "pending" && mode !== "all" && item.status !== mode) return false;
    if (source !== "all" && item.origin !== source) return false;
    const haystack = `${item.title} ${item.summary} ${item.id} ${item.gameId ?? ""}`.toLowerCase();
    return haystack.includes(search.toLowerCase());
  });
  // The list and an edit are separate pages: «/» lists, «/?id=…» shows one edit with the way back and to the next one.
  const selected = id ? items.find(item => item.id === id) ?? null : null;
  const position = selected ? filtered.findIndex(item => item.id === selected.id) : -1;
  const next = filtered.find((item, index) => index > position && item.id !== selected?.id && ["needs_review", "changed"].includes(item.status))
    ?? (position >= 0 ? filtered[position + 1] : filtered[0]);
  const listUrl = (() => { const q = new URLSearchParams(url.searchParams); q.delete("id"); q.delete("notice"); return `/${q.size ? `?${q}` : ""}`; })();
  const label = {
    submitted: "Правку подано на перевірку.", applied: "Правку застосовано до каталогу.",
    accepted: "Позначено переглянутим.", rejected: "Рішення збережено: відхилено.",
    reset: "Рішення скинуто.", stale: "Дані змінилися після відкриття. Перевір запис і повтори дію.",
  }[notice];
  const options = (values, selectedValue) => values.map(([value, label]) =>
    `<option value="${escapeHtml(value)}" ${value === selectedValue ? "selected" : ""}>${escapeHtml(label)}</option>`).join("");
  const list = filtered.slice(0, 200).map(item => `<a class="item ${selected?.id === item.id ? "selected" : ""}" href="${escapeHtml(urlFor(item.id, url.searchParams))}">
    <span class="tag ${escapeHtml(item.status)}">${escapeHtml(itemStatus(item))}</span>
    <div class="item-title">${escapeHtml(item.title)}</div>
    <div class="mini">${escapeHtml(origins[item.origin] ?? item.origin)} · ${escapeHtml(item.summary)}</div>
  </a>`).join("");
  const edit = selected?.edit;
  const draft = notice === "submitted" && edit?.origin === "editor" && ["game","developer"].includes(edit.kind)
    ? `data-submitted-draft="/${edit.kind}-editor/${edit.create ? "create" : "save"}:${escapeHtml(edit.create ? "new" : edit.recordId)}"` : "";
  return `<!doctype html><html lang="uk"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Редакторська панель · Локальний каталог</title><style>${styles}</style></head><body>
    ${suggestionSync.text ? `<div class="${suggestionSync.error ? "sync-error" : "sync-note"}">${escapeHtml(suggestionSync.text)}</div>` : ""}
    ${imageUploads.pending.length ? `<div class="sync-error" data-pending-uploads>Зображень, яких ще немає в R2: ${imageUploads.pending.length} (${escapeHtml(imageUploads.pending.slice(0, 3).join(", "))}${imageUploads.pending.length > 3 ? ", …" : ""}). Перед злиттям у main запусти <code>npm run covers:upload</code>, інакше на сайті замість них буде заглушка.</div>` : ""}
    <header><h1>Редакторська черга</h1><p>Локальна панель · тільки цей комп'ютер · жодної автоматичної публікації · <a href="/game-editor">Ігри</a> · <a href="/game-editor/new">+ Нова гра</a> · <a href="/developer-editor">Розробники</a> · <a href="/developer-editor/new">+ Новий розробник</a> · <a href="/participation">Учасники та команди</a> · <a href="/news-editor">Новини з Telegram</a> · <a href="/materials-editor">Матеріали</a> · <a href="/catalog-news-editor">Новини каталогу</a> · <a href="/warning-claims">Твердження</a> · <a href="/localization-review">Перевірка мов</a> · <a href="/?source=steam_history">Історія Steam</a></p></header>
    ${id ? `<main class="single"><nav class="item-nav"><a href="${escapeHtml(listUrl)}">← До списку</a>
      ${next && next.id !== selected?.id ? `<a class="next" href="${escapeHtml(urlFor(next.id, url.searchParams))}">Наступна правка: ${escapeHtml(next.title)} →</a>` : ""}</nav>
      <section class="panel"><h2 class="panel-title">${selected?.status === "observed" ? "Історія Steam" : "Перегляд і рішення"}</h2>
      ${label ? `<div class="notice" ${draft}>${escapeHtml(label)}</div>` : ""}
      ${selected ? detailHtml(selected) : `<div class="empty">Запис не знайдено: можливо, його вже прибрано з черги. <a href="${escapeHtml(listUrl)}">До списку</a></div>`}
    </section></main>` : `<main class="single"><section class="panel"><h2 class="panel-title">Записи (${filtered.length}${filtered.length > 200 ? ", показано 200" : ""})</h2>
      <form class="filters" method="get" action="/">
        <input name="q" type="search" placeholder="Пошук за грою, ID, описом" value="${escapeHtml(search)}">
        <select name="status" aria-label="Статус">${options([["pending","Потребують уваги"],["all","Усі"],...Object.entries(states)],mode)}</select>
        <select name="source" aria-label="Джерело">${options([["all","Усі джерела"],...Object.entries(origins)],source)}</select>
        <button type="submit">Застосувати фільтри</button>
      </form>
      ${label ? `<div class="notice">${escapeHtml(label)}</div>` : ""}
      <div class="list">${list || `<p class="empty">Записів за фільтром немає.</p>`}</div>
    </section></main>`}${draft ? '<script src="/admin/form-drafts.js" defer></script>' : ""}</body></html>`;
}

/** The request's body as bytes, up to maxBytes; null when it is longer. */
async function bodyBytes(req, maxBytes) {
  let total = 0;
  const parts = [];
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) return null;
    parts.push(chunk);
  }
  return Buffer.concat(parts);
}

async function bodyText(req, maxBytes = 8192) {
  let total = 0;
  const parts = [];
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) throw new Error("Завелике повідомлення");
    parts.push(chunk);
  }
  return Buffer.concat(parts).toString("utf8");
}

// Приймаємо звичайні форми локальної панелі з CSRF-токеном.
// Не вимагаємо обов'язкового Origin, бо він може бути відсутній.
function isAllowedFormRequest(req) {
  const contentType = String(req.headers["content-type"] ?? "")
    .split(";")[0].trim().toLowerCase();
  const origin = req.headers.origin;
  const fetchSite = req.headers["sec-fetch-site"];
  if (contentType !== "application/x-www-form-urlencoded") return false;
  if (fetchSite && fetchSite !== "same-origin") return false;
  if (!origin || origin === BASE) return true;
  return origin === "null" && fetchSite === "same-origin";
}

const server = createServer(async (req, res) => {
  if (req.headers.host !== `${HOST}:${PORT}`) {
    respond(res, 403, "Доступ заборонено", "text/plain; charset=utf-8");
    return;
  }
  try {
    const url = new URL(req.url ?? "/", BASE);
    if (req.method === "GET" && url.pathname === "/") {
      const items = await serialize(queueItems);
      respond(res, 200, page(items, url));
    } else if (req.method === "GET" && url.pathname === "/warning-claims") {
      respond(res, 200, await serialize(() => renderWarningClaims(url, csrfToken, styles)));
    } else if (req.method === "GET" && url.pathname === "/warning-standards") {
      respond(res, 200, await serialize(() => renderWarningStandards(url, csrfToken, styles)));
    } else if (req.method === "GET" && url.pathname === "/localization-review") {
      respond(res, 200, await serialize(() => renderLocalizationReview(url, csrfToken, styles)));
    } else if (req.method === "GET" && url.pathname === "/warning-claims/ui.js") {
      respond(res, 200, await readFile(warningClaimsUiScript, "utf8"), "application/javascript; charset=utf-8");
    } else if (req.method === "POST" && ["/warning-claims/save", "/warning-standards/save", "/localization-review/confirm"].includes(url.pathname)) {
      if (!isAllowedFormRequest(req)) {
        respond(res, 403, "Неприпустимий запит", "text/plain; charset=utf-8");
        return;
      }
      const form = new URLSearchParams(await bodyText(req, 64 * 1024));
      if (form.getAll("token").length !== 1 || form.get("token") !== csrfToken) {
        respond(res, 403, "Невірний захисний токен", "text/plain; charset=utf-8");
        return;
      }
      const save = {
        "/warning-claims/save": saveWarningClaim,
        "/warning-standards/save": saveWarningStandard,
        "/localization-review/confirm": confirmLocalizations,
      }[url.pathname];
      const location = await serialize(() => save(form));
      res.writeHead(303, {Location: location, "Cache-Control": "no-store"});
      res.end();
    } else if (req.method === "GET" && url.pathname === "/news-editor") {
      respond(res, 200, await renderNewsEditor(csrfToken, {notice: url.searchParams.get("notice") ?? "", gameId: url.searchParams.get("game") ?? "", url: url.searchParams.get("url") ?? ""}));
    } else if (req.method === "POST" && ["/news-editor/fetch", "/news-editor/save"].includes(url.pathname)) {
      if (!isAllowedFormRequest(req)) {
        respond(res, 403, "Неприпустимий запит", "text/plain; charset=utf-8");
        return;
      }
      const form = new URLSearchParams(await bodyText(req, 64 * 1024));
      if (form.getAll("token").length !== 1 || form.get("token") !== csrfToken) {
        respond(res, 403, "Невірний захисний токен", "text/plain; charset=utf-8");
        return;
      }
      // Mistakes are shown on the same page, with what was entered kept.
      const kept = {gameId: form.get("gameId") ?? "", url: form.get("url") ?? "", title: form.get("title") ?? "",
        text: form.get("text") ?? "", date: form.get("date") ?? "", kind: form.get("kind") ?? "", language: form.get("language") ?? "other"};
      try {
        if (url.pathname === "/news-editor/fetch") {
          const {draft, error} = await serialize(() => fetchNewsDraft(form));
          respond(res, 200, await renderNewsEditor(csrfToken, {draft, error}));
        } else {
          const outcome = await serialize(() => saveNews(form));
          res.writeHead(303, {Location: `/news-editor?${new URLSearchParams({notice: outcome.notice, game: outcome.gameId ?? ""})}`, "Cache-Control": "no-store"});
          res.end();
        }
      } catch (error) {
        if (!error.status || error.status >= 500) throw error;
        const draft = url.pathname === "/news-editor/save" && !form.get("delete") ? kept : null;
        respond(res, error.status, await renderNewsEditor(csrfToken, {draft, gameId: kept.gameId, error: error.message}));
      }
    } else if (req.method === "GET" && Object.hasOwn(catalogNewsScripts, url.pathname)) {
      respond(res, 200, await readFile(catalogNewsScripts[url.pathname], "utf8"), "application/javascript; charset=utf-8");
    } else if (req.method === "GET" && url.pathname === "/catalog-news-editor") {
      respond(res, 200, await renderCatalogNewsEditor(csrfToken, {notice: url.searchParams.get("notice") ?? "",
        editId: url.searchParams.get("edit") ?? ""}));
    } else if (req.method === "POST" && url.pathname === "/catalog-news-editor/save") {
      if (!isAllowedFormRequest(req)) {
        respond(res, 403, "Неприпустимий запит", "text/plain; charset=utf-8");
        return;
      }
      const form = new URLSearchParams(await bodyText(req, 128 * 1024));
      if (form.getAll("token").length !== 1 || form.get("token") !== csrfToken) {
        respond(res, 403, "Невірний захисний токен", "text/plain; charset=utf-8");
        return;
      }
      try {
        const outcome = await serialize(() => saveCatalogNews(form));
        res.writeHead(303, {Location: `/catalog-news-editor?${new URLSearchParams({notice: outcome.notice})}`, "Cache-Control": "no-store"});
        res.end();
      } catch (error) {
        if (!error.status || error.status >= 500) throw error;
        // Mistakes are shown on the same page, with what was entered kept.
        const draft = form.get("delete") ? null : {id: form.get("id") || undefined, title: form.get("title") ?? "", date: form.get("date") ?? "",
          body: form.get("body") ?? "", draft: form.get("draft") === "1" || undefined};
        respond(res, error.status, await renderCatalogNewsEditor(csrfToken, {draft, error: error.message}));
      }
    } else if (req.method === "GET" && url.pathname === "/materials-editor") {
      respond(res, 200, await renderMaterialsEditor(csrfToken, {notice: url.searchParams.get("notice") ?? "",
        subject: url.searchParams.get("subject") ?? "", gameId: url.searchParams.get("game") ?? "", editId: url.searchParams.get("edit") ?? "",
        url: url.searchParams.get("url") ?? ""}));
    } else if (req.method === "POST" && ["/materials-editor/fetch", "/materials-editor/save"].includes(url.pathname)) {
      if (!isAllowedFormRequest(req)) {
        respond(res, 403, "Неприпустимий запит", "text/plain; charset=utf-8");
        return;
      }
      const form = new URLSearchParams(await bodyText(req, 64 * 1024));
      if (form.getAll("token").length !== 1 || form.get("token") !== csrfToken) {
        respond(res, 403, "Невірний захисний токен", "text/plain; charset=utf-8");
        return;
      }
      // Mistakes are shown on the same page, with what was entered kept.
      const kept = Object.fromEntries(["id", "gameId", "developerId", "url", "title", "kind", "type", "language", "site", "author", "date", "note", "thumbnail", "official"]
        .map(name => [name, form.get(name) ?? ""]).filter(([, value]) => value));
      // The form names its game or developer as «game:<id>» / «developer:<id>».
      const [subjectType, subjectId] = String(form.get("subject") ?? "").split(/:(.*)/s);
      if (subjectId && subjectType === "game") kept.gameId = subjectId;
      if (subjectId && subjectType === "developer") kept.developerId = subjectId;
      try {
        if (url.pathname === "/materials-editor/fetch") {
          const {draft, error} = await serialize(() => fetchMaterialDraft(form));
          respond(res, 200, await renderMaterialsEditor(csrfToken, {draft, error}));
        } else {
          const outcome = await serialize(() => saveMaterial(form));
          res.writeHead(303, {Location: `/materials-editor?${new URLSearchParams({notice: outcome.notice, subject: outcome.subject ?? ""})}`, "Cache-Control": "no-store"});
          res.end();
        }
      } catch (error) {
        if (!error.status || error.status >= 500) throw error;
        const draft = url.pathname === "/materials-editor/save" && !form.get("delete") ? kept : null;
        respond(res, error.status, await renderMaterialsEditor(csrfToken, {draft, subject: form.get("subject") ?? "", gameId: kept.gameId ?? "", error: error.message}));
      }
    } else if (req.method === "GET" && url.pathname === "/participation") {
      const html = await serialize(() => renderParticipationEditor(
        csrfToken, url.searchParams.get("notice") ?? ""
      ));
      respond(res, 200, html);
    } else if (req.method === "POST" && url.pathname === "/participation/save") {
      if (!isAllowedFormRequest(req)) {
        respond(res, 403, "Неприпустимий запит", "text/plain; charset=utf-8");
        return;
      }
      const form = new URLSearchParams(await bodyText(req, 64 * 1024));
      if (form.getAll("token").length !== 1 || form.get("token") !== csrfToken) {
        respond(res, 403, "Невірний захисний токен", "text/plain; charset=utf-8");
        return;
      }
      const outcome = await serialize(() => saveParticipationFromForm(form));
      res.writeHead(303, {
        Location: `/participation?${new URLSearchParams({notice: outcome.notice})}`,
        "Cache-Control": "no-store",
      });
      res.end();
    } else if (req.method === "POST" && url.pathname === "/admin/upload-image") {
      // An image file from an editor (avatar, local cover): sent by the panel's own script with its token.
      const fetchSite = req.headers["sec-fetch-site"];
      if ((fetchSite && fetchSite !== "same-origin") || (req.headers.origin && req.headers.origin !== BASE)
        || req.headers["x-panel-token"] !== csrfToken) {
        respond(res, 403, JSON.stringify({ error: "Неприпустимий запит." }), "application/json; charset=utf-8");
        return;
      }
      const kind = url.searchParams.get("kind") ?? "";
      const bytes = Object.hasOwn(imageKinds, kind) ? await bodyBytes(req, imageKinds[kind].limit) : Buffer.alloc(0);
      try {
        if (bytes === null) throw Object.assign(new Error(`${imageKinds[kind].label}: файл понад ${imageKinds[kind].limit / 1024 / 1024} МБ.`), { status: 413 });
        const saved = await saveUploadedImage({ kind, name: url.searchParams.get("name") ?? "", bytes, publicDir: join(root, "public") });
        respond(res, 200, JSON.stringify(saved), "application/json; charset=utf-8");
      } catch (error) {
        if (!error.status) throw error;
        respond(res, error.status, JSON.stringify({ error: error.message }), "application/json; charset=utf-8");
      }
    } else if (req.method === "GET" && Object.hasOwn(browserScripts, url.pathname)) {
      respond(res, 200, await readFile(browserScripts[url.pathname], "utf8"), "application/javascript; charset=utf-8");
    } else if (req.method === "GET" && url.pathname === "/admin/form-drafts.js") {
      const javascript = await readFile(formDraftScript, "utf8");
      respond(res, 200, javascript, "application/javascript; charset=utf-8");
    } else if (req.method === "GET" && url.pathname.startsWith("/covers/") && validLocalCover(decodedPath(url.pathname))) {
      // Локальні обкладинки з public/covers, щоб превʼю в редакторі гри збігалося з сайтом.
      const path = decodedPath(url.pathname);
      const type = { ...avatarTypes, avif: "image/avif" }[path.split(".").pop().toLowerCase()];
      try {
        const image = await readFile(join(root, "public", ...path.slice(1).split("/")));
        res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
        res.end(image);
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
        respond(res, 404, "Обкладинку не знайдено.", "text/plain; charset=utf-8");
      }
    } else if (req.method === "GET" && url.pathname.startsWith("/avatars/") && isAllowedDeveloperAvatar(url.pathname)) {
      // Локальні аватари з public/avatars, щоб превʼю в редакторі збігалося з сайтом.
      const type = avatarTypes[url.pathname.split(".").pop().toLowerCase()];
      try {
        const image = await readFile(join(root, "public", url.pathname));
        res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
        res.end(image);
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
        respond(res, 404, "Аватар не знайдено.", "text/plain; charset=utf-8");
      }
    } else if (req.method === "GET" && url.pathname === "/developer-editor/ui.js") {
      const javascript = await readFile(developerEditorUiScript, "utf8");
      respond(res, 200, javascript, "application/javascript; charset=utf-8");
    } else if (req.method === "GET" && url.pathname === "/developer-editor/new") {
      const html = await serialize(() => renderNewDeveloper(csrfToken, newDeveloperPrefill(url.searchParams)));
      respond(res, 200, html);
    } else if (req.method === "POST" && url.pathname === "/developer-editor/create") {
      if (!isAllowedFormRequest(req)) {
        respond(res, 403, "Неприпустимий запит", "text/plain; charset=utf-8");
        return;
      }
      const form = new URLSearchParams(await bodyText(req, 128 * 1024));
      if (form.getAll("token").length !== 1 || form.get("token") !== csrfToken) {
        respond(res, 403, "Невірний захисний токен", "text/plain; charset=utf-8");
        return;
      }
      const outcome = await serialize(() => createDeveloperFromForm(form));
      redirectEditor(res,outcome,"/developer-editor");
    } else if (req.method === "GET" && url.pathname === "/developer-editor") {
      const html = await serialize(() => renderDeveloperEditor(
        url.searchParams.get("id") ?? "", csrfToken, url.searchParams.get("notice") ?? ""
      ));
      respond(res, 200, html);
    } else if (req.method === "POST" && url.pathname === "/developer-editor/save") {
      if (!isAllowedFormRequest(req)) {
        respond(res, 403, "Неприпустимий запит", "text/plain; charset=utf-8");
        return;
      }
      const form = new URLSearchParams(await bodyText(req, 128 * 1024));
      if (form.getAll("token").length !== 1 || form.get("token") !== csrfToken) {
        respond(res, 403, "Невірний захисний токен", "text/plain; charset=utf-8");
        return;
      }
      const outcome = await serialize(() => saveDeveloperFromForm(form));
      redirectEditor(res,outcome,"/developer-editor");
    } else if (req.method === "GET" && url.pathname === "/game-editor/ui.js") {
      const javascript = await readFile(gameEditorUiScript, "utf8");
      respond(res, 200, javascript, "application/javascript; charset=utf-8");
    } else if (req.method === "GET" && url.pathname === "/game-editor/new") {
      const html = await serialize(() => renderNewGame(csrfToken, { link: url.searchParams.get("link") ?? "" }));
      respond(res, 200, html);
    } else if (req.method === "POST" && url.pathname === "/game-editor/create") {
      if (!isAllowedFormRequest(req)) {
        respond(res, 403, "Неприпустимий запит", "text/plain; charset=utf-8");
        return;
      }
      const form = new URLSearchParams(await bodyText(req, 128 * 1024));
      if (form.getAll("token").length !== 1 || form.get("token") !== csrfToken) {
        respond(res, 403, "Невірний захисний токен", "text/plain; charset=utf-8");
        return;
      }
      const outcome = await serialize(() => createGameFromForm(form));
      redirectEditor(res,outcome,"/game-editor");
    } else if (req.method === "GET" && url.pathname === "/game-editor") {
      const html = await serialize(() => renderGameEditor(
        url.searchParams.get("id") ?? "", csrfToken, url.searchParams.get("notice") ?? ""
      ));
      respond(res, 200, html);
    } else if (req.method === "POST" && url.pathname === "/game-editor/save") {
      if (!isAllowedFormRequest(req)) {
        respond(res, 403, "Неприпустимий запит", "text/plain; charset=utf-8");
        return;
      }
      const form = new URLSearchParams(await bodyText(req, 128 * 1024));
      if (form.getAll("token").length !== 1 || form.get("token") !== csrfToken) {
        respond(res, 403, "Невірний захисний токен", "text/plain; charset=utf-8");
        return;
      }
      const outcome = await serialize(() => saveGameFromForm(form));
      redirectEditor(res,outcome,"/game-editor");
    } else if (req.method === "POST" && url.pathname === "/decision") {
      if (!isAllowedFormRequest(req)) {
        respond(res, 403, "Неприпустимий запит", "text/plain; charset=utf-8");
        return;
      }
      const form = new URLSearchParams(await bodyText(req, 256 * 1024));
      if (form.get("token") !== csrfToken) {
        respond(res, 403, "Невірний захисний токен", "text/plain; charset=utf-8");
        return;
      }
      const id = form.get("id") ?? "";
      const action = form.get("action") ?? "";
      const fingerprint = form.get("fingerprint") ?? "";
      const note = (form.get("note") ?? "").trim();
      const explanation = cleanExplanation(form.get("explanation"));
      if (!id || !["accept", "reject", "reset"].includes(action) || note.length > 500 || explanation.length > explanationLimit) {
        respond(res, 400, "Некоректні поля", "text/plain; charset=utf-8");
        return;
      }
      const result = await serialize(async () => {
        const items = await queueItems();
        const item = items.find(entry => entry.id === id);
        if (!item || item.fingerprint !== fingerprint) return "stale";
        if (item.status === "observed") throw Object.assign(new Error("Історію Steam можна переглядати як довідку."),{status:409});
        if (item.edit) return decideCatalogEdit(item.edit,action,note,form,action === "reset" ? "" : explanation,{mine: form.get("mine") === "1"});
        await cli(action, id, ...(action !== "reset" && explanation ? [`--explanation=${explanation}`] : []), ...(action !== "reset" && note ? [note] : []));
        return action === "accept" ? "accepted" : action === "reject" ? "rejected" : "reset";
      });
      redirect(res, id, result);
    } else {
      respond(res, 404, "Сторінки немає", "text/plain; charset=utf-8");
    }
  } catch (error) {
    console.error(error);
    respond(res, error.status ?? 500, `<h1>Помилка редакторської панелі</h1>
      <pre>${escapeHtml(error.message)}</pre>
      <p>Якщо ти редагував картку, повернися назад у браузері, щоб не втратити заповнені поля.</p>
      <p><a href="/game-editor">До списку ігор</a> · <a href="/">До черги</a></p>`);
  }
});

server.on("error", (error) => {
  console.error(`Не вдалося запустити панель: ${error.message}`);
  process.exitCode = 1;
});
server.listen(PORT, HOST, () => {
  console.log(`Редакторська панель: ${BASE}`);
  console.log("Зупинка: Ctrl+C. Панель доступна лише з цього комп'ютера.");
});
