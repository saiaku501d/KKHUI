import { adultContentDescriptions, adultContentLabels, availabilityLabels as allAvailabilityLabels, releaseLabels, trashDescription, trashLabel } from "../src/lib/labels.ts";
import { renderGameDateFields, readGameDatesFromForm, resolveReleaseYear } from "./game-dates.mjs";
import { readFile } from "node:fs/promises";
import { submitCatalogEdit } from "./catalog-edits.mjs";
import { createHash, randomUUID } from "node:crypto";
import { linkRoles, platformFromUrl, platformName } from "../src/lib/platforms.ts";
import { generateIdentifiers } from "./id-utils.mjs";
import { steamAppIdFromLinks } from "./steam-cover-lib.mjs";
import { coverEditorFields, coverEditorStyles, readCoversFromForm } from "./cover-editor.mjs";
import { linkEditorStyles, linkRowHtml, platformsAttribute, readLinkRows } from "./link-editor.mjs";
import { descriptionsSectionHtml, readSourceDescriptions } from "./source-descriptions.mjs";
import { developerCandidates, matchDeveloper, newDeveloperHref } from "./developer-detection.mjs";
import { ratingEditorStyles, ratingsSectionHtml, readRatingRows } from "./rating-editor.mjs";
import { engines, engineVersionLimit, splitEngine } from "./engines.mjs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../", import.meta.url));
const gamesPath = join(root, "src", "data", "games.json");
const descriptionsPath = join(root, "src", "data", "game-descriptions.json");
const developersPath = join(root, "src", "data", "developers.json");
const steamSnapshotPath = join(root, "data", "external", "steam.json");
const itchSnapshotPath = join(root, "data", "external", "itch-descriptions.json");
const descriptionLimit = 8000;

// Statuses and their names are the site's own (src/lib/labels.ts), as in the data check and the visitors' form.
// «Невідомо» на сайті нічим не відрізняється від «Не перевірено», тож редактор пропонує три стани.
const availabilityLabels = Object.fromEntries(["available", "unavailable", "not_collected"].map(key => [key, allAvailabilityLabels[key]]));
const availabilityValue = value => Object.hasOwn(availabilityLabels, value) ? value : "not_collected";
// Відверта чи еротична гра; «Не підтверджено» — джерела не кажуть цього однозначно.
// Переклад назви — не українська назва: лише підказка читачеві, показується, коли української назви немає.
const engineVersionField = (value = "") => `<div class="field"><label for="engineVersion">Версія рушія (необов'язково)</label><input id="engineVersion" name="engineVersion" maxlength="${engineVersionLimit}" value="${esc(value ?? "")}" autocomplete="off" placeholder="4.27, 8.2, MZ…"><small>Окремо від назви: у фільтрі каталогу всі версії рушія — один вибір. «Unreal Engine 4.27» у полі рушія розділиться сам.</small></div>`;
// The engines the catalog knows, by name only: a version goes to its own field.
const enginePresets = () => `<datalist id="engine-presets">${engines.map(engine => `<option value="${esc(engine.name)}">`).join("")}</datalist>`;
/** The engine and its version from the form: «Unreal Engine 4.27» typed as the engine is the engine and its version. */
function readEngine(form) {
  const engineText = exactlyOne(form, "engine").trim();
  if (engineText.length > 80) throw problem("Назва рушія має містити не більше 80 символів.");
  const split = splitEngine(engineText, form.has("engineVersion") ? exactlyOne(form, "engineVersion") : "");
  if (split.version && split.version.length > engineVersionLimit) throw problem(`Версія рушія — не більше ${engineVersionLimit} символів.`);
  // A version without an engine says nothing.
  return { engine: split.engine, engineVersion: split.engine ? split.version ?? undefined : undefined };
}
const titleTranslationField = (value = "") => `<div class="field"><label for="titleTranslation">Переклад назви (необов'язково)</label><input id="titleTranslation" name="titleTranslation" maxlength="300" value="${esc(value)}" autocomplete="off"><small>Неофіційний переклад для розуміння назви. На сайті — дрібним курсивом після назви й лише тоді, коли української назви немає; ще знаходиться пошуком.</small></div>`;
const readTitleTranslation = (form) => form.has("titleTranslation") ? exactlyOne(form, "titleTranslation").trim() : "";
// Other names of the game, for the search only: one a line, each once.
const synonymsField = (names = []) => `<div class="field"><label for="synonyms">Синоніми (необов'язково, по одному в рядку)</label><textarea id="synonyms" name="synonyms" rows="2">${esc(names.join("\n"))}</textarea><small>Інші назви для пошуку: неофіційні українські, скорочення. Сюди — запропонована «українська назва», якої немає в крамницях чи офіційних соцмережах і на яку немає рішення розробника.</small></div>`;
function readSynonyms(form) {
  if (!form.has("synonyms")) return [];
  const names = [];
  for (const name of exactlyOne(form, "synonyms").split(/\r?\n/).map(line => line.trim()).filter(Boolean)) {
    if (name.length > 200) throw problem("Синонім — не більше 200 символів.");
    if (!names.some(other => other.toLocaleLowerCase("uk") === name.toLocaleLowerCase("uk"))) names.push(name);
  }
  if (names.length > 20) throw problem("Синонімів — не більше 20.");
  return names;
}
const adultLevelLabels = adultContentLabels;
const adultContentFields = (adult = { level: "explicit" }) => `
        <div class="field"><label for="adultLevel">Вміст</label><select id="adultLevel" name="adultLevel">${options(adultLevelLabels, adult.level)}</select>
          <small>${Object.entries(adultContentDescriptions).map(([level, text]) => `«${esc(adultContentLabels[level])}» — ${esc(text)}`).join("<br>")}
            Спершу дивись на те, що гра показує (у Steam — «Adult Only Sexual Content» чи «Nudity or Sexual Content»), потім — наскільки це в центрі гри.</small>
          <label class="check-label"><input type="checkbox" name="adultUnconfirmed" value="1"${adult.unconfirmed ? " checked" : ""}> Не підтверджено: джерела не кажуть однозначно</label></div>`;
// Треш: зроблена абияк заради хайпу чи продажу. Гра лишається в каталозі, але прихована за замовчуванням.
const trashField = (checked = false) => `
        <div class="field"><label class="check-label"><input type="checkbox" name="trash" value="1"${checked ? " checked" : ""}> ${esc(trashLabel)}</label>
          <small>${esc(trashDescription)}</small></div>`;
const readTrash = form => form.getAll("trash").includes("1");
function readAdultContent(form) {
  const level = exactlyOne(form, "adultLevel");
  if (!Object.hasOwn(adultLevelLabels, level)) throw problem("Невідомий рівень вмісту.");
  return form.getAll("adultUnconfirmed").includes("1") ? { level, unconfirmed: true } : { level };
}

const modelLabels = {
  free: "Безкоштовно",
  purchase: "Придбання",
  donation: "Добровільна оплата",
  subscription: "Підписка",
  unknown: "Невідомо",
};
const regionalLabels = {
  available: "Доступно",
  unavailable: "Недоступно",
  unknown: "Невідомо",
  not_collected: "Не перевірено",
  not_applicable: "Не застосовується",
};

const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (ch) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[ch]);

const hash = (source) => createHash("sha256").update(source).digest("hex");

function problem(message, status = 422) {
  const error = new Error(message);
  error.status = status;
  return error;
}

async function loadGames() {
  const raw = await readFile(gamesPath, "utf8");
  const games = JSON.parse(raw);
  if (!Array.isArray(games)) throw problem("games.json повинен містити масив.", 500);
  return { raw, games, version: hash(raw) };
}

async function loadDescriptions() {
  const raw = await readFile(descriptionsPath, "utf8");
  const descriptions = JSON.parse(raw);
  if (!descriptions || Array.isArray(descriptions) || typeof descriptions !== "object" ||
      !Object.values(descriptions).every(value => typeof value === "string")) {
    throw problem("game-descriptions.json повинен містити тексти за ID гри.", 500);
  }
  return { raw, descriptions };
}

function catalogDescription(game, descriptions) {
  const text = Object.hasOwn(descriptions, game.id) ? descriptions[game.id] : game.description;
  return typeof text === "string" ? text.trim() : "";
}

async function loadDevelopers() {
  const raw = await readFile(developersPath, "utf8");
  const developers = JSON.parse(raw);
  if (!Array.isArray(developers)) {
    throw problem("developers.json повинен містити масив.", 500);
  }
  return { developers, version: hash(raw) };
}

// Обрані розробники йдуть першими; решта ховається в згорнутий список із пошуком.
function developerChoices(developers, selectedIds = []) {
  const selected = new Set(selectedIds);
  const types = {person: "окремий розробник", studio: "студія", team: "команда", unknown: "тип не встановлено"};
  const sorted = [...developers].sort((a, b) =>
    Number(selected.has(b.id)) - Number(selected.has(a.id)) || a.name.localeCompare(b.name, "uk"));
  const names = sorted.filter(dev => selected.has(dev.id)).map(dev => dev.name);
  const items = sorted.map((dev) => `<label class="check-label" data-developer-option data-search="${esc(`${dev.name} ${(dev.aliases ?? []).map(alias => alias.name).join(" ")}`.toLocaleLowerCase("uk"))}" title="${esc(dev.id)}">
      <input type="checkbox" name="developerIds" value="${esc(dev.id)}" ${selected.has(dev.id) ? "checked" : ""}>
      <span>${esc(dev.name)} <small>(${esc(types[dev.type] ?? types.unknown)})</small></span>
    </label>`).join("");
  if (!items) return "";
  return `<details class="developer-picker" data-developer-picker${names.length ? "" : " open"}>
    <summary>Обрано: <span data-developer-summary>${esc(names.join(", ") || "нікого")}</span></summary>
    <input type="search" placeholder="Пошук за назвою або псевдонімом" autocomplete="off" data-developer-search aria-label="Пошук розробника">
    <div class="role-list">${items}</div>
    <p class="muted" data-developer-empty hidden>Збігів немає.</p>
  </details>`;
}

async function readSnapshot(path) {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

/** The game's entry in the Steam snapshot, only while it is for the game's current AppID. */
async function steamEntryFor(game) {
  if (game.steam?.appId == null) return null;
  const entry = (await readSnapshot(steamSnapshotPath))?.entries?.[game.id];
  return String(entry?.appId ?? "") === String(game.steam.appId) ? entry : null;
}

async function steamNameFor(game) {
  const name = (await steamEntryFor(game))?.data?.name;
  return typeof name === "string" && name.trim() ? name.trim() : null;
}

const sourceRoleLabels = {
  developer: "Steam: розробник", publisher: "Steam: видавець", author: "itch.io: автор", account: "itch.io: сторінка гри",
};

/**
 * Developers named by the game's Steam page and itch.io pages, each with what to do: nothing when it is already
 * the game's developer, «Пов'язати» when the catalog has it, «Створити» otherwise.
 */
async function detectedDevelopersHtml(game, developers) {
  const candidates = developerCandidates(game, {
    steamEntry: await steamEntryFor(game),
    itchEntries: (await readSnapshot(itchSnapshotPath))?.entries?.[game.id],
  });
  if (!candidates.length) return "";
  const selected = new Set(game.developerIds ?? []);
  const byLabels = {link: "за сторінкою itch.io", name: "за назвою", alias: "за альтернативною назвою"};
  const rows = candidates.map(candidate => {
    const match = matchDeveloper(candidate, developers);
    const roles = [...new Set(candidate.sources.map(source => sourceRoleLabels[source.role]))].join(" · ");
    const name = `${esc(candidate.name)}${candidate.nameKnown ? "" : ' <small class="muted">(адреса сторінки)</small>'}`;
    const action = !match
      ? `<a class="button secondary" href="${esc(newDeveloperHref(candidate, game.id))}">Створити розробника</a>`
      : selected.has(match.developer.id)
        ? `<span class="muted">Пов'язано: <a href="/developer-editor?id=${encodeURIComponent(match.developer.id)}">${esc(match.developer.name)}</a></span>`
        : `<button type="button" class="secondary" data-link-developer="${esc(match.developer.id)}">Пов'язати з «${esc(match.developer.name)}»</button>
           <small class="muted">знайдено ${byLabels[match.by]}</small>`;
    return `<li class="detected-developer"><div><strong>${name}</strong><br><small class="muted">${esc(roles)}</small></div><div class="detected-action">${action}</div></li>`;
  }).join("");
  return `<div class="detected-developers"><h4>Розробники зі Steam / itch.io</h4>
    <p class="hint">З останньої синхронізації (<code>npm run sync:steam</code>, <code>npm run sync:itch-descriptions</code>) і з адрес сторінок itch.io. Видавець — не завжди розробник: познач лише тих, хто робив гру. Новий розробник проходить чергу; після прийняття повернись сюди й натисни «Пов'язати».</p>
    <ul>${rows}</ul></div>`;
}

function displayTitle(game) {
  return game.title?.trim() || game.originalTitle?.trim() || "Без назви";
}

const options = (values, current) => Object.entries(values).map(([value, label]) =>
  `<option value="${esc(value)}" ${value === current ? "selected" : ""}>${esc(label)}</option>`
).join("");

// Кожен рядок має власний індекс у назвах полів URLSearchParams.
// При додаванні рядків браузер призначає нові індекси без перезапису наявних.
function linkRow(link, i, open = false) {
  return linkRowHtml(link, i, {
    attributes: `data-link-row${open ? " data-new-link" : ""}`, removeAttribute: "data-remove-row", distribution: true, open,
  });
}

function regionRow(entry, i, links) {
  const prefix = `regional[${i}]`;
  const linkOptions = links.map(link =>
    `<option value="${esc(link.id)}" ${link.id === entry.linkId ? "selected" : ""}>${esc(link.label || link.platform || link.id)}</option>`
  ).join("");
  const selected = entry.regions?.ru ?? { access: "not_collected", purchase: "not_collected" };
  return `<div class="edit-row" data-region-row>
    <div class="row-title"><strong>Регіон: РФ</strong><button type="button" class="delete" data-remove-row>Видалити</button></div>
    <div class="field"><label>Пов'язане посилання</label>
      <select name="${prefix}.linkId" data-region-link required>
        <option value="">— Обери майданчик —</option>${linkOptions}
      </select>
    </div>
    <div class="field"><label>Спосіб отримання</label><select name="${prefix}.accessModel">${options(modelLabels, entry.accessModel)}</select></div>
    <div class="grid">
      <div class="field"><label>Доступ із РФ</label><select name="${prefix}.access">${options(availabilityLabels, selected.access)}</select></div>
      <div class="field"><label>Придбання з РФ</label><select name="${prefix}.purchase">${options(regionalLabels, selected.purchase)}</select></div>
    </div>
  </div>`;
}

const styles = `${linkEditorStyles}${coverEditorStyles}${ratingEditorStyles}
:root{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;color-scheme:dark;background:#0e1119;color:#eff2f8}
*{box-sizing:border-box}body{margin:0}a{color:#aabcf8;text-decoration:none}a:hover{text-decoration:underline}
header{background:#151a24;border-bottom:1px solid #303948;padding:22px max(20px,calc((100vw - 1100px)/2))}
header h1{font-size:1.5rem;margin:0 0 9px}header nav{display:flex;gap:18px;flex-wrap:wrap}
main{max-width:1100px;margin:20px auto;padding:0 20px 45px}
.card{border:1px solid #303948;background:#1b202b;border-radius:12px;padding:23px;margin-bottom:16px}
h2{font-size:1.25rem;margin:0 0 14px}h3{font-size:1.06rem;margin:0 0 12px}
.field{display:flex;flex-direction:column;gap:7px;margin-bottom:15px;min-width:0}
label{font-weight:600;font-size:.87rem}small,.muted{color:#aeb9ca;font-size:.82rem;line-height:1.5}
input,select,textarea{width:100%;background:#101722;border:1px solid #485162;border-radius:7px;color:#eff2f8;padding:10px;font:inherit}
textarea{resize:vertical;min-height:100px;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:.87rem;line-height:1.5}
textarea.json{min-height:185px}input:focus,textarea:focus,select:focus{outline:2px solid #8098de}
.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 18px}
button,.button{display:inline-block;border:0;border-radius:7px;background:#566fb9;color:#fff;cursor:pointer;padding:12px 16px;font:inherit;text-decoration:none}
button:hover,.button:hover{filter:brightness(1.1);text-decoration:none}
.notice{background:#28364c;border:1px solid #566e9c;padding:13px;border-radius:8px;margin-bottom:16px}
.game-list{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.game-list a{display:block;padding:13px;background:#292f3c;border-radius:8px}
pre{white-space:pre-wrap;overflow-wrap:anywhere}code{color:#cbd5ff}
.edit-row{border:1px solid #384455;background:#151b27;border-radius:10px;padding:17px;margin:13px 0}
.row-title{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:14px}
button.delete{background:#6c3543;padding:8px 12px;font-size:.83rem}
.role-list{border:1px solid #394457;padding:11px;border-radius:8px;margin:0 0 15px;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}
.role-list legend{font-weight:600;font-size:.86rem;padding:0 5px}
.check-label{display:flex;align-items:center;gap:8px;font-size:.84rem;font-weight:400;color:#d4dce9}
.check-label[hidden]{display:none}
.developer-picker{border:1px solid #394457;border-radius:9px;padding:10px 12px;margin:0 0 12px}
.developer-picker>summary{cursor:pointer;font-weight:600;font-size:.88rem}
.developer-picker input[type=search]{margin:10px 0}
.developer-picker .role-list{max-height:320px;overflow-y:auto;margin:0}
.check-label input{width:auto;margin:0;accent-color:#819bea}
.add-row{background:#314762;margin:8px 0 3px}
.note{padding:10px 12px;border-left:3px solid #6279bd;background:#232d40;color:#c2d0e7;font-size:.84rem;line-height:1.55}
.nojs{color:#f1d593}
.detected-developers{border:1px solid #394457;border-radius:9px;padding:12px 14px;margin:0 0 12px;background:#161c28}
.detected-developers h4{margin:0 0 6px;font-size:.92rem}.detected-developers .hint{margin:0 0 8px}
.detected-developers ul{list-style:none;margin:0;padding:0}
.detected-developer{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:9px 0;border-top:1px solid #2a3343}
.detected-action{display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:flex-end;text-align:right}
.detected-action button,.detected-action .button{padding:8px 12px;font-size:.84rem}.secondary{background:#384253}

@media(max-width:700px){.grid,.game-list,.role-list{grid-template-columns:1fr}main{padding:0 13px 25px}.card{padding:17px}}
`;

const frame = (content) => `<!doctype html><html lang="uk"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Картки ігор · Редакторська панель</title><style>${styles}</style>
</head><body><header><h1>Редактор карток ігор</h1><nav>
<a href="/">Черга перевірки</a><a href="/game-editor">Список ігор</a><a href="/game-editor/new">+ Нова гра</a>
</nav></header><main>${content}</main><script src="/game-editor/ui.js" defer></script><script src="/admin/cover-editor.js" defer></script><script src="/admin/image-upload.js" defer></script><script src="/admin/link-editor.js" defer></script><script type="module" src="/admin/source-descriptions.js"></script><script type="module" src="/admin/engine-editor.js"></script><script src="/admin/form-drafts.js" defer></script></body></html>`;

export async function renderGameEditor(id, csrfToken, notice = "") {
  const { games, version } = await loadGames();
  const { developers, version: developerVersion } = await loadDevelopers();

  if (!id) {
    return frame(`<div class="card"><h2>Вибери гру для редагування</h2><p><a class="button" href="/game-editor/new">+ Створити нову гру</a></p><p class="muted">Форма створює правку в редакторській черзі. Прийняття в черзі оновлює каталог.</p>
      <div class="game-list">${games.map((g) => `<a href="/game-editor?id=${encodeURIComponent(g.id)}">${esc(displayTitle(g))}<br><small>${esc(g.id)}</small></a>`).join("")}</div></div>`);
  }

  const game = games.find((entry) => entry.id === id);
  if (!game) throw problem(`Гру з ID «${id}» не знайдено.`, 404);
  const steamName = await steamNameFor(game);
  const { descriptions } = await loadDescriptions();
  const description = catalogDescription(game, descriptions);
  const news = notice === "saved" ? "Зміни збережено. Резервна копія та журнал створені."
    : notice === "created" ? "Нову гру створено. Перевір сторінку гри після збірки Astro."
    : notice === "unchanged" ? "Даних не змінено: запис залишився без змін." : "";

  return frame(`${news ? `<div class="notice">${esc(news)}</div>` : ""}
  <section class="card"><h2>${esc(displayTitle(game))}</h2>
  ${game.title?.trim() && game.originalTitle?.trim() && game.title.trim() !== game.originalTitle.trim()
    ? `<p class="muted">${esc(game.originalTitle)}</p>` : ""}
  <p class="muted">ID: ${esc(game.id)} · Slug: ${esc(game.slug)}. ID та slug незмінні. Steam AppID${game.steam?.appId != null ? ` ${esc(game.steam.appId)}` : ""} береться з посилання на сторінку гри в Steam.</p>
  <p><a href="/warning-claims?target=${encodeURIComponent(`game:${game.id}`)}">Твердження про гру</a></p>
  ${steamName ? `<p class="muted">Назва у Steam (лише довідково): <strong>${esc(steamName)}</strong></p>` : ""}
  </section>
  <form method="post" action="/game-editor/save">
    <input type="hidden" name="token" value="${esc(csrfToken)}">
    <input type="hidden" name="id" value="${esc(game.id)}">
    <input type="hidden" name="version" value="${esc(version)}">
    <input type="hidden" name="recordVersion" value="${hash(JSON.stringify(game))}">
    <input type="hidden" name="developerVersion" value="${esc(developerVersion)}">
    <section class="card"><h3>Основна інформація</h3>
      <div class="grid">
        <div class="field"><label for="title">Українська назва (за наявності)</label><input id="title" name="title" maxlength="300" value="${esc(game.title)}"><small>Лише з крамниці чи офіційних соцмереж гри, або за рішенням розробника (є звернення чи інший доказ). Інакше — «Переклад назви» чи «Синоніми»; немає — порожнє.</small></div>
        <div class="field"><label for="originalTitle">Оригінальна назва</label><input id="originalTitle" name="originalTitle" maxlength="300" value="${esc(game.originalTitle)}"><small>Зазвичай англійською. Відображається під українською або замість неї.</small></div>
        ${titleTranslationField(game.titleTranslation)}
        ${synonymsField(game.synonyms)}
        <div class="field"><label for="releaseStatus">Статус релізу</label><select id="releaseStatus" name="releaseStatus">${options(releaseLabels,game.releaseStatus)}</select></div>
        <div class="field"><label for="engine">Рушій (якщо встановлено)</label><input id="engine" name="engine" list="engine-presets" maxlength="80" value="${esc(game.engine ?? '')}" placeholder="Ren'Py, Unity, Godot…"></div>
        ${engineVersionField(game.engineVersion)}
        <div class="field"><label for="uk">Українська локалізація</label><select id="uk" name="uk">${options(availabilityLabels,availabilityValue(game.localization.uk))}</select></div>
        <div class="field"><label for="ru">Російська локалізація</label><select id="ru" name="ru">${options(availabilityLabels,availabilityValue(game.localization.ru))}</select></div>${adultContentFields(game.adultContent)}${trashField(game.trash === true)}
      </div>
      <p class="muted">Вибір «Є» оновлює відомості про гру. Щоб нарахувати бал, потрібна збережена перевірка Steam або підтвердження з джерелом у редакторі тверджень.
        <a href="/warning-claims?${esc(new URLSearchParams({target:`game:${game.id}`,reason:"uk_localization"}))}">Підтвердити українську</a> ·
        <a href="/warning-claims?${esc(new URLSearchParams({target:`game:${game.id}`,reason:"ru_localization"}))}">Підтвердити російську</a>
      </p>
      <div class="field"><label for="genres">Жанри (по одному в рядку)</label><textarea id="genres" name="genres" rows="4">${esc(game.genres.join("\n"))}</textarea></div>
    </section>
    ${coverEditorFields(game.covers, { slug: game.slug })}
    <section class="card" id="catalog-description"><h3>Опис каталогу</h3>
      <input type="hidden" name="descriptionVersion" value="${hash(description)}">
      <div class="field"><label for="description">Власний текст каталогу</label>
        <textarea id="description" name="description" rows="8" maxlength="${descriptionLimit}">${esc(description)}</textarea>
        <small>Зміна опису потрапляє в чергу окремою правкою разом з іншими змінами гри.</small></div>
    </section>
    ${renderGameDateFields(game.dates)}
    <section class="card"><h3>Основні розробники гри</h3>
      <p class="note">Відмічай лише тих, хто безпосередньо зазначений розробником гри. Членство людини у студії та її індивідуальний внесок ведемо окремо через «Учасники та команди».</p>
      ${await detectedDevelopersHtml(game, developers)}
      ${developerChoices(developers, game.developerIds) || '<p class="muted">Розробників ще немає в каталозі. Створи їх у редакторі розробників.</p>'}
      <p class="muted"><a href="/developer-editor/new">+ Створити нового розробника</a> · <a href="/participation">Учасники та команди</a></p>
    </section>
    <section class="card"><h3>Посилання гри</h3>
      <p class="note">Встав адресу — платформа й підпис заповняться самі. Посилання, яке використовується в регіональній доступності чи свідченнях, видалити не вийде, доки не прибереш ці записи.</p>
      ${enginePresets()}
      <div id="links-list" data-platforms="${platformsAttribute()}">${game.links.map((link, i) => linkRow(link, i)).join("")}</div>
      <button class="add-row" type="button" id="add-link">+ Додати посилання</button>
      <template id="link-template">${linkRow({ id: "__NEW_LINK_ID__", platform: "", label: "", url: "", roles: [], public: true }, "__INDEX__", true)}</template>
    </section>
    ${descriptionsSectionHtml(game, "game", developers)}
    <section class="card"><h3>Регіональна доступність</h3>
      <p class="note">Для Steam цей розділ заповнює синхронізація (<code>npm run sync:steam:catalog</code>): зміни приходять у чергу як пропозиції. Вручну додавай лише інші майданчики, коли є джерело.</p>
      <p class="muted">Невідомі дані залишай як «Не перевірено» або «Невідомо». «Не застосовується» передбачено тільки для придбання.</p>
      <div id="regions-list">${game.regionalAvailability.map((item, i) => regionRow(item, i, game.links)).join("")}</div>
      <button class="add-row" type="button" id="add-region">+ Додати регіональний запис</button>
      <template id="region-template">${regionRow({ linkId: "", accessModel: "unknown", regions: { ru: { access: "not_collected", purchase: "not_collected" }}}, "__INDEX__", game.links)}</template>
      <noscript><p class="nojs">Для додавання і видалення рядків потрібно увімкнути JavaScript у браузері.</p></noscript>
    </section>
    ${ratingsSectionHtml(game.ratings ?? [])}
    <section class="card"><h3>Збереження</h3>
      <p class="muted">Після перевірки форма створить правку з попередніми й новими значеннями.</p>
      <button type="submit">Подати правку на перевірку</button>
    </section>
  </form>`);
}

const exactlyOne = (form, key) => {
  const values = form.getAll(key);
  if (values.length !== 1 || typeof values[0] !== "string") {
    throw problem(`Відсутнє або дубльоване поле «${key}».`);
  }
  return values[0];
};

function readDeveloperIds(form, developers) {
  const selected = form.getAll("developerIds");
  const allowed = new Set(developers.map((dev) => dev.id));
  if (selected.length > developers.length ||
      selected.some((id) => typeof id !== "string" || !allowed.has(id)) ||
      new Set(selected).size !== selected.length) {
    throw problem("Некоректний або повторний ID розробника. Онови форму.");
  }
  return selected;
}

function keepDeveloperOrder(selected, existing) {
  const chosen = new Set(selected);
  const old = new Set(existing);
  return [...existing.filter((id) => chosen.has(id)), ...selected.filter((id) => !old.has(id))];
}

// Сервер читає тільки структуровані поля, а не довільний JSON від браузера.
function rowIndexes(form, prefix, anchor) {
  const pattern = new RegExp(`^${prefix}\\[(\\d+)\\]\\.${anchor}$`);
  const ids = new Set();
  for (const key of form.keys()) {
    const match = pattern.exec(key);
    if (match) ids.add(Number(match[1]));
  }
  if (ids.size > 300) throw problem(`Забагато рядків (${prefix}).`);
  return [...ids].sort((a, b) => a - b);
}

function readLinks(form, originalLinks) {
  return readLinkRows(form, originalLinks, {distribution: true});
}

function readRegions(form) {
  const regions = [];
  for (const i of rowIndexes(form, "regional", "linkId")) {
    const p = `regional[${i}]`;
    regions.push({
      linkId: exactlyOne(form, `${p}.linkId`),
      accessModel: exactlyOne(form, `${p}.accessModel`),
      regions: {
        ru: {
          access: exactlyOne(form, `${p}.access`),
          purchase: exactlyOne(form, `${p}.purchase`),
        },
      },
    });
  }
  return regions;
}

// Опис каталогу живе в окремому файлі, тому з тієї самої форми подається окремою правкою.
async function readCatalogDescription(form, game) {
  const {descriptions} = await loadDescriptions();
  const current = catalogDescription(game, descriptions);
  if (exactlyOne(form, "descriptionVersion") !== hash(current))
    throw problem("Опис змінився після відкриття форми. Онови сторінку.", 409);
  const text = exactlyOne(form, "description").replace(/\r\n?/g, "\n").trim();
  if (text.length > descriptionLimit)
    throw problem(`Опис має містити не більше ${descriptionLimit} символів.`);
  return {current, text};
}

export async function saveGameFromForm(form) {
  const id = exactlyOne(form, "id");
  const submittedVersion = exactlyOne(form, "version");
  if (!/^[a-f0-9]{64}$/.test(submittedVersion)) throw problem("Невірний відбиток версії форми.");

  const current = await loadGames();
  const index = current.games.findIndex((game) => game.id === id);
  if (index < 0) throw problem("Гру не знайдено.", 404);
  const original = current.games[index];
  const recordVersion = exactlyOne(form, "recordVersion");
  if (!/^[a-f0-9]{64}$/.test(recordVersion)) throw problem("Некоректна версія запису. Онови форму.", 409);
  if (hash(JSON.stringify(original)) !== recordVersion) {
    throw problem("Цю гру змінили після відкриття форми. Повернися до редагування й порівняй зміни. Якщо браузер підтримує збереження чернеток, твій ввід залишиться доступним.", 409);
  }
  const description = await readCatalogDescription(form, original);
  const { developers } = await loadDevelopers();
  // Список розробників може розширитися в іншій вкладці — це не конфлікт.
  // Але обрані developerIds мають існувати в актуальному списку.
  const formDeveloperVersion = exactlyOne(form, "developerVersion");
  if (!/^[a-f0-9]{64}$/.test(formDeveloperVersion)) throw problem("Некоректний відбиток каталогу розробників.", 409);
  const developerIds = keepDeveloperOrder(readDeveloperIds(form, developers), original.developerIds);

  const title = exactlyOne(form, "title").trim();
  const originalTitle = exactlyOne(form, "originalTitle").trim();
  const releaseStatus = exactlyOne(form, "releaseStatus");
  const { engine, engineVersion } = readEngine(form);
  const dates = readGameDatesFromForm(form);
  const uk = exactlyOne(form, "uk");
  const ru = exactlyOne(form, "ru");
  const genres = exactlyOne(form, "genres").split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  const links = readLinks(form, original.links);
  const regionalAvailability = readRegions(form);
  // Без AppID гра випадає із синхронізації Steam, тож беремо його з посилання на її сторінку в Steam.
  const derivedAppId = original.steam?.appId == null ? steamAppIdFromLinks(links, current.games, original.id) : null;
  const steam = derivedAppId ? { ...original.steam, appId: derivedAppId, listingStatus: "unknown" } : original.steam;

  if ((!title && !originalTitle) || title.length > 300 || originalTitle.length > 300) {
    throw problem("Вкажи хоча б одну назву (українську або оригінальну), до 300 символів кожна.");
  }
  if (!Object.hasOwn(releaseLabels, releaseStatus)) throw problem("Невідомий статус релізу.");
  if (!Object.hasOwn(availabilityLabels, uk) || !Object.hasOwn(availabilityLabels, ru)) {
    throw problem("Невідомий статус локалізації.");
  }
  const covers = readCoversFromForm(form, { steam, links });

  const titleTranslation = readTitleTranslation(form);
  if (titleTranslation.length > 300) throw problem("Переклад назви — не більше 300 символів.");
  const nextGame = {
    ...original,
    title,
    originalTitle,
    titleTranslation: titleTranslation || undefined,
    synonyms: readSynonyms(form),
    developerIds,
    releaseStatus,
    engine,
    engineVersion,
    // Рік у редакторі не вводиться: його бере повний реліз із хронології, інакше лишається старе значення запису.
    year: resolveReleaseYear(dates?.releaseMilestone?.kind === "full_release" ? null : original.year ?? null, dates),
    dates,
    genres,
    covers,
    localization: { ...original.localization, uk, ru },
    adultContent: readAdultContent(form),
    trash: readTrash(form) || undefined,
    links,
    regionalAvailability,
    steam,
    sourceDescriptions: readSourceDescriptions(form, { ...original, steam, links, developerIds }, "game", developers),
    ratings: readRatingRows(form),
  };
  if (!nextGame.sourceDescriptions.length) delete nextGame.sourceDescriptions;
  if (!nextGame.titleTranslation) delete nextGame.titleTranslation;
  if (!nextGame.synonyms.length) delete nextGame.synonyms;
  if (!nextGame.trash) delete nextGame.trash;
  if (!nextGame.ratings.length) delete nextGame.ratings;

  // One form, one group: the game's fields and its description are two edits whose pages link to each other.
  const group = `form-${randomUUID()}`;
  const gameOutcome = await submitCatalogEdit("game", original, nextGame, { group });
  if (description.text === description.current) return gameOutcome;
  const descriptionOutcome = await submitCatalogEdit("description", {text: description.current}, {text: description.text},
    {id, title: displayTitle(original), group});
  // Якщо змінилася й гра, відкриваємо її правку: правка опису поруч у тій самій черзі.
  return gameOutcome.proposalId ? gameOutcome : descriptionOutcome;
}


// Створення нового запису. Використовує ті самі валідатор, зв'язки,
// резервне копіювання та журнал, що й редактор чинних ігор.
/** The first link of a new game (from a visitor's suggestion): its platform from the address; empty when not https. */
function prefilledLink(url) {
  const page = URL.parse(String(url ?? "").trim());
  if (!page || page.protocol !== "https:" || page.username || page.password) return null;
  const platform = platformFromUrl(page.href) ?? "website";
  return { id: `link-${randomUUID()}`, platform, label: platformName(platform), url: page.href, roles: linkRoles(platform, true), public: true };
}

export async function renderNewGame(csrfToken, { link = "" } = {}) {
  const first = prefilledLink(link);
  const { version } = await loadGames();
  const { developers, version: developerVersion } = await loadDevelopers();
  const choices = developerChoices(developers);

  return frame(`<section class="card">
    <h2>Створення нової гри</h2>
    <p class="muted">ID генерується з короткої частини оригінальної/української назви та 16 випадкових шістнадцяткових символів; slug — з назви. Обидва фіксуються після збереження. Сторінка з'явиться після збірки Astro.</p>
    <p class="note">Заповнюй лише перевірені факти. Нові локалізації, продажі й застереження за замовчуванням не перевірені.</p>
  </section>
  <form method="post" action="/game-editor/create">
    <input type="hidden" name="token" value="${esc(csrfToken)}">
    <input type="hidden" name="version" value="${esc(version)}">
    <input type="hidden" name="developerVersion" value="${esc(developerVersion)}">
    <section class="card"><h3>Основні дані</h3>
      <div class="grid">
        <div class="field"><label for="title">Українська назва (якщо є)</label><input id="title" name="title" maxlength="300" autocomplete="off"><small>Лише з крамниці чи офіційних соцмереж гри, або за рішенням розробника (є звернення чи інший доказ). Інакше — «Переклад назви» чи «Синоніми». Не генерується автоматично.</small></div>
        <div class="field"><label for="originalTitle">Оригінальна назва (зазвичай англійська)</label><input id="originalTitle" name="originalTitle" maxlength="300" autocomplete="off" autofocus><small>Потрібно вказати хоча б одну назву.</small></div>
        ${titleTranslationField()}
        ${synonymsField()}
        <div class="field"><label for="steamId">Steam AppID (необов'язково)</label><input id="steamId" name="steamId" inputmode="numeric" pattern="[1-9][0-9]*" placeholder="123456"><small>Можна не заповнювати: AppID візьметься з посилання на сторінку гри в Steam. Після створення запусти синхронізацію Steam.</small></div>
        <div class="field"><label for="releaseStatus">Статус релізу</label><select id="releaseStatus" name="releaseStatus">${options(releaseLabels,"not_collected")}</select></div>
        <div class="field"><label for="engine">Рушій (якщо встановлено)</label><input id="engine" name="engine" list="engine-presets" maxlength="80" placeholder="Ren'Py, Unity, Godot…"></div>
        ${engineVersionField()}
        <div class="field"><label for="uk">Українська локалізація</label><select id="uk" name="uk">${options(availabilityLabels,"not_collected")}</select></div>
        <div class="field"><label for="ru">Російська локалізація</label><select id="ru" name="ru">${options(availabilityLabels,"not_collected")}</select></div>${adultContentFields()}${trashField()}
      </div>
      <div class="field"><label for="genres">Жанри (по одному в рядку)</label><textarea id="genres" name="genres" rows="3"></textarea></div>
    </section>
    ${coverEditorFields()}
    ${renderGameDateFields()}
    <section class="card"><h3>Розробники</h3>
      <p class="muted">Можна вибрати кількох. Якщо розробника ще немає в каталозі, залиш поле порожнім і додай його згодом.</p>
      ${choices || '<p class="muted">У каталозі поки немає розробників.</p>'}
    </section>
    <section class="card"><h3>Посилання гри</h3>
      <p class="muted">Початкові посилання необов'язкові. Можеш додати їх зараз або після створення картки.</p>
      ${enginePresets()}
      <div id="links-list" data-platforms="${platformsAttribute()}">${first ? linkRow(first, 0, true) : ""}</div>
      <button class="add-row" type="button" id="add-link">+ Додати посилання</button>
      <template id="link-template">${linkRow({ id: "__NEW_LINK_ID__", platform: "", label: "", url: "", roles: [], public: true }, "__INDEX__", true)}</template>
    </section>
    ${descriptionsSectionHtml(null, "game", developers)}
    <section class="card"><h3>Регіональна доступність</h3>
      <p class="note">Для Steam цей розділ заповнює синхронізація (<code>npm run sync:steam:catalog</code>) після створення гри.</p>
      <p class="muted">Не додавай регіональний запис, якщо інформацію ще не збирали. Для конкретного майданчика можна вказати «Не перевірено»; «Не застосовується» дозволене для придбання.</p>
      <div id="regions-list"></div>
      <button class="add-row" type="button" id="add-region">+ Додати регіональний запис</button>
      <template id="region-template">${regionRow({ linkId: "", accessModel: "unknown", regions: { ru: { access: "not_collected", purchase: "not_collected" }}}, "__INDEX__", [])}</template>
      <noscript><p class="nojs">Для додавання посилань потрібен JavaScript.</p></noscript>
    </section>
    <section class="card"><h3>Створення</h3>
      <p class="muted">Перевіримо всю базу через Zod, унікальність Steam AppID, ID та slug. Після створення запишемо резервну копію і журнал. Застереження та регіональні висновки не генеруються автоматично.</p>
      <button type="submit">Подати нову гру на перевірку</button>
    </section>
  </form>`);
}

export async function createGameFromForm(form) {
  const submittedVersion = exactlyOne(form, "version");
  if (!/^[a-f0-9]{64}$/.test(submittedVersion)) {
    throw problem("Невірний відбиток версії форми.");
  }
  // Створення спирається на поточні дані, а не на застарілу версію всієї бази.
  const current = await loadGames();
  const { developers } = await loadDevelopers();
  const formDeveloperVersion = exactlyOne(form, "developerVersion");
  if (!/^[a-f0-9]{64}$/.test(formDeveloperVersion)) throw problem("Некоректний відбиток каталогу розробників.", 409);

  const title = exactlyOne(form, "title").trim();
  const originalTitle = exactlyOne(form, "originalTitle").trim();
  if ((!title && !originalTitle) || title.length > 300 || originalTitle.length > 300) {
    throw problem("Потрібна хоча б одна назва гри (до 300 символів).", 422);
  }
  const releaseStatus = exactlyOne(form, "releaseStatus");
  const { engine, engineVersion } = readEngine(form);
  const uk = exactlyOne(form, "uk");
  const ru = exactlyOne(form, "ru");
  if (!Object.hasOwn(releaseLabels, releaseStatus)) throw problem("Неприпустимий статус релізу.");
  if (!Object.hasOwn(availabilityLabels, uk) || !Object.hasOwn(availabilityLabels, ru)) {
    throw problem("Неприпустимий статус локалізації.");
  }

  let steamId = exactlyOne(form, "steamId").trim();
  if (steamId && !/^[1-9]\d*$/.test(steamId)) {
    throw problem("Steam AppID має бути додатним цілим числом без початкових нулів.");
  }
  if (steamId && current.games.some(g => g.steam?.appId != null && String(g.steam.appId) === steamId)) {
    throw problem(`Гра з Steam AppID ${steamId} вже є в каталозі.`, 409);
  }

  const dates = readGameDatesFromForm(form);
  const genres = exactlyOne(form, "genres")
    .split(/\r?\n/).map(x => x.trim()).filter(Boolean);
  // Обробляємо посилання перед обкладинкою, щоб перевірити джерело itch.io.
  const links = readLinks(form, []);
  if (!steamId) steamId = steamAppIdFromLinks(links, current.games) ?? "";
  const covers = readCoversFromForm(form, { steam: { appId: steamId || null }, links });

  const developerIds = readDeveloperIds(form, developers);
  // Повторна перевірка цілісності посилань виконується в validate-data.mjs.
  const regionalAvailability = readRegions(form);
  const { id, slug } = generateIdentifiers(
    "game", originalTitle || title, current.games
  );
  const date = new Date().toISOString().slice(0, 10);
  const titleTranslation = readTitleTranslation(form);
  if (titleTranslation.length > 300) throw problem("Переклад назви — не більше 300 символів.");
  const synonyms = readSynonyms(form);
  const game = {
    id,
    slug,
    title,
    originalTitle,
    ...(titleTranslation ? { titleTranslation } : {}),
    ...(synonyms.length ? { synonyms } : {}),
    developerIds,
    releaseStatus,
    engine,
    engineVersion,
    year: resolveReleaseYear(null, dates),
    dates,
    genres,
    ...(covers ? { covers } : {}),
    localization: { uk, ru },
    adultContent: readAdultContent(form),
    ...(readTrash(form) ? { trash: true } : {}),
    regionalAvailability,
    steam: { appId: steamId || null, listingStatus: steamId ? "unknown" : "not_collected" },
    links,
    createdAt: date,
  };
  const sourceDescriptions = readSourceDescriptions(form, game, "game", developers);
  if (sourceDescriptions.length) game.sourceDescriptions = sourceDescriptions;

  return submitCatalogEdit("game", undefined, game);
}
