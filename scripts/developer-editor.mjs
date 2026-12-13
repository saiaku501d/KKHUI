import { developerTypeLabels } from "../src/lib/labels.ts";
import { warStatusLabels } from "../src/lib/labels.ts";
import { readFile } from "node:fs/promises";
import { submitCatalogEdit } from "./catalog-edits.mjs";
import { createHash, randomUUID } from "node:crypto";
import { linkRoles, platformFromUrl, platformName } from "../src/lib/platforms.ts";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { generateIdentifiers } from "./id-utils.mjs";
import { isAllowedDeveloperAvatar } from "./avatar-url.mjs";
import { imageUploadField, imageUploadStyles } from "./image-upload-field.mjs";
import { linkEditorStyles, linkRowHtml, platformsAttribute, readLinkRows } from "./link-editor.mjs";
import { descriptionsSectionHtml, readSourceDescriptions } from "./source-descriptions.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const developersPath = join(root, "src", "data", "developers.json");
const gamesPath = join(root, "src", "data", "games.json");

// The same names as on the site and in the visitors' form (src/lib/labels.ts).
const developerTypes = developerTypeLabels;

const aliasPlatforms = [
  "steam", "itch", "patreon", "subscribestar", "discord", "website", "other",
];

const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (ch) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[ch]);
const hash = (text) => createHash("sha256").update(text).digest("hex");

function problem(message, status = 422) {
  const error = new Error(message);
  error.status = status;
  return error;
}

async function loadDevelopers() {
  const raw = await readFile(developersPath, "utf8");
  const developers = JSON.parse(raw);
  if (!Array.isArray(developers)) throw problem("developers.json повинен містити масив.", 500);
  return { developers, version: hash(raw) };
}

async function loadRelatedGames() {
  const games = JSON.parse(await readFile(gamesPath, "utf8"));
  if (!Array.isArray(games)) throw problem("games.json повинен містити масив.", 500);
  return games;
}

function linkRow(link, index, open = false) {
  return linkRowHtml(link, index, {
    attributes: `data-dev-link-row${open ? " data-new-link" : ""}`, removeAttribute: "data-dev-remove", open,
  });
}

function aliasRow(alias, index) {
  const p = `aliases[${index}]`;
  return `<div class="link-row" data-dev-alias-row>
    <div class="row-top"><strong>Альтернативна назва</strong><button type="button" class="delete" data-dev-alias-remove>Видалити</button></div>
    <div class="grid">
      <div class="field"><label>Варіант назви</label><input name="${p}.name" maxlength="300" required value="${esc(alias.name)}" placeholder="Інше написання того самого розробника"></div>
      <div class="field"><label>Де використовується</label><input name="${p}.platform" list="dev-alias-platforms" maxlength="80" required value="${esc(alias.platform)}" placeholder="steam, itch, patreon…"></div>
    </div>
    <div class="field"><label>Посилання, що підтверджує назву (необов'язково)</label>
      <input name="${p}.sourceUrl" type="url" maxlength="1500" value="${esc(alias.sourceUrl ?? "")}" placeholder="https://..."></div>
  </div>`;
}

function aliasesSection(aliases) {
  return `<section class="card"><h3>Альтернативні назви / псевдоніми</h3>
    <p class="note">Додавай тільки підтверджені варіанти назви ТОГО САМОГО розробника. Збіг Steam Creator Homepage із видавцем не є підтвердженням тотожності.</p>
    <datalist id="dev-alias-platforms">${aliasPlatforms.map(p => `<option value="${esc(p)}">`).join("")}</datalist>
    <div id="dev-aliases-list">${aliases.map((alias, i) => aliasRow(alias, i)).join("")}</div>
    <button type="button" class="add-row" id="dev-add-alias">+ Додати альтернативну назву</button>
    <template id="dev-alias-template">${aliasRow({name:"",platform:"other",sourceUrl:""}, "__INDEX__")}</template>
  </section>`;
}

// DEVELOPER_AVATAR_INTEGRATION_V1
function avatarField(value = null, slug = "") {
  const safe = value && isAllowedDeveloperAvatar(value) ? value : "";
  return `<div class="field"><label for="dev-avatar">Аватар розробника (необов'язково)</label>
    <input id="dev-avatar" name="avatar" type="text" inputmode="url" maxlength="1800" value="${esc(value ?? "")}" placeholder="/avatars/nazva-rozrobnyka.png">
    ${imageUploadField({kind: "avatar", target: "dev-avatar", name: slug})}
    <small class="hint">Найпростіше — «Завантажити файл…»: панель перевірить зображення, назве його за розробником і відбитком вмісту (новий аватар — нова адреса, кеш не покаже старого), покладе в <code>public/avatars/</code> і впише шлях. Можна й вручну: файл у <code>public/avatars/</code>, шлях <code>/avatars/…</code>. На сайті аватар піде з R2 після <code>npm run covers:upload</code>. Формат JPG, PNG, WebP чи GIF до 5 МБ; зображення обрізається до квадрата.</small>
    <img class="dev-avatar-preview" data-avatar-preview src="${esc(safe)}" alt="Превʼю аватара" width="104" height="104"${safe ? "" : " hidden"}>
  </div>`;
}

function readAvatar(form) {
  const raw = exactlyOne(form, "avatar").trim();
  if (!raw) return null;
  if (!isAllowedDeveloperAvatar(raw)) {
    throw problem("Некоректний URL аватара. Дозволено прямі HTTPS-зображення i.postimg.cc або /avatars/.");
  }
  return raw;
}


// DEVELOPER_PROFILE_V1
// Застереження про розробника вносяться як твердження: /warning-claims.
function profileFields(profile = {}) {
  return `<section class="card"><h3>Тексти профілю</h3>
    <div class="field"><label>Опис каталогу<textarea name="profile.about" rows="6" maxlength="5000">${esc(profile.about ?? "")}</textarea></label></div>
    <p class="note">Застереження та позитивні твердження вносяться в розділі <a href="/warning-claims">«Твердження»</a>.</p></section>`;
}
function readProfile(form) {
  const about = exactlyOne(form, 'profile.about').trim();
  if (about.length > 5000) throw problem('Текст профілю надто довгий.');
  if ([...form.keys()].some(key => key.startsWith('profile.warnings')))
    throw problem('Застереження профілю тепер вносяться в розділі «Твердження».');
  return about ? { about } : undefined;
}

// Воєнний контекст: служба у війську, загибель чи інша шкода через війну (див. src/lib/labels.ts).
function warField(war) {
  const statuses = { "": "— Немає —", ...warStatusLabels };
  return `<section class="card" id="war"><h3>Воєнний контекст</h3>
    <p class="hint">Для людей, які служать чи служили у війську, загинули або постраждали через війну; показується на сторінці розробника й у блоці «Пам'ять і вдячність» на головній. Лише те, що людина чи її близькі оприлюднили самі, з джерелом. Без подробиць служби (підрозділ, місце); якщо вони потрібні — посилання на публічне джерело. Якщо відомості не підтверджено, познач це.</p>
    <div class="field"><label for="war-status">Стан</label><select id="war-status" name="warStatus">${Object.entries(statuses).map(([key, label]) => `<option value="${esc(key)}"${(war?.status ?? "") === key ? " selected" : ""}>${esc(label)}</option>`).join("")}</select></div>
    <label class="check-label"><input type="checkbox" name="warUnconfirmed" value="1"${war?.unconfirmed ? " checked" : ""}> Не підтверджено (наприклад, «скоріше за все»)</label>
    <div class="field"><label for="war-source">Джерело (необов'язково)</label><input id="war-source" name="warSourceUrl" type="url" maxlength="1800" value="${esc(war?.sourceUrl ?? "")}" placeholder="https://…"></div>
    <div class="field"><label for="war-note">Примітка (необов'язково, до 300 символів)</label><input id="war-note" name="warNote" maxlength="300" value="${esc(war?.note ?? "")}" placeholder="Наприклад, рік; без подробиць служби"></div>
  </section>`;
}
function readWar(form) {
  const status = String(form.get("warStatus") ?? "");
  if (!status) return undefined;
  if (!Object.hasOwn(warStatusLabels, status)) throw problem("Невідомий стан у воєнному контексті.");
  const sourceUrl = String(form.get("warSourceUrl") ?? "").trim();
  if (sourceUrl && !/^https?:\/\//i.test(sourceUrl)) throw problem("Джерело воєнного контексту має бути адресою http(s).");
  const note = String(form.get("warNote") ?? "").trim();
  if (note.length > 300) throw problem("Примітка воєнного контексту — до 300 символів.");
  return { status, ...(form.getAll("warUnconfirmed").includes("1") ? { unconfirmed: true } : {}),
    ...(sourceUrl ? { sourceUrl } : {}), ...(note ? { note } : {}) };
}

function typeField(selected = "unknown") {
  return `<div class="field"><label for="dev-type">Тип розробника</label>
    <select id="dev-type" name="type" required>
      ${Object.entries(developerTypes).map(([key,label]) => `<option value="${esc(key)}" ${selected === key ? "selected" : ""}>${esc(label)}</option>`).join("")}
    </select><small class="hint">Самостійний автор не потребує фіктивної студії. Якщо тип не підтверджено, залиш «Не встановлено».</small></div>`;
}

const css = `${linkEditorStyles}
:root{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;color-scheme:dark;background:#0e1119;color:#eff2f8}
*{box-sizing:border-box}body{margin:0}a{color:#aabcf8;text-decoration:none}a:hover{text-decoration:underline}
header{background:#151a24;border-bottom:1px solid #303948;padding:22px max(20px,calc((100vw - 1100px)/2))}
header h1{font-size:1.5rem;margin:0 0 9px}header nav{display:flex;gap:18px;flex-wrap:wrap}
main{max-width:1100px;margin:20px auto;padding:0 20px 45px}
.card{border:1px solid #303948;background:#1b202b;border-radius:12px;padding:23px;margin-bottom:16px}
h2{font-size:1.25rem;margin:0 0 14px}h3{font-size:1.06rem;margin:0 0 12px}
.field{display:flex;flex-direction:column;gap:7px;margin-bottom:15px;min-width:0}
label{font-weight:600;font-size:.87rem}.hint{color:#aeb9ca;font-size:.83rem;line-height:1.5}
input,select,textarea{width:100%;background:#101722;border:1px solid #485162;border-radius:7px;color:#eff2f8;padding:10px;font:inherit}
input:focus,select:focus{outline:2px solid #8098de}
.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 18px}
button,.button{display:inline-block;border:0;border-radius:7px;background:#566fb9;color:#fff;cursor:pointer;padding:11px 15px;font:inherit;text-decoration:none}
button:hover,.button:hover{filter:brightness(1.1);text-decoration:none}
.notice{background:#28364c;border:1px solid #566e9c;padding:13px;border-radius:8px;margin-bottom:16px}
.dev-list{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.dev-list a{display:block;padding:13px;background:#292f3c;border-radius:8px}
.row-top{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:10px}
button.delete{background:#6c3543;padding:8px 12px;font-size:.83rem}
.check{display:flex;align-items:center;gap:8px;font-size:.84rem;font-weight:400;color:#d4dce9}
.check input{width:auto;margin:0;accent-color:#819bea}
.add-row{background:#314762;margin:8px 0 3px}
.note{padding:10px 12px;border-left:3px solid #6279bd;background:#232d40;color:#c2d0e7;font-size:.84rem;line-height:1.55}
${imageUploadStyles}
.dev-avatar-preview{width:104px;height:104px;object-fit:cover;display:block;border-radius:12px;border:1px solid #49546b;background:#263344;margin:8px 0}
textarea{min-height:85px;resize:vertical}details{border:1px solid #394457;border-radius:9px;padding:13px}summary{cursor:pointer;font-weight:700}
.check-label{display:flex;align-items:center;gap:8px;margin:4px 0 14px;font-weight:400}.check-label input{width:auto;margin:0}
@media(max-width:700px){.grid,.dev-list{grid-template-columns:1fr}main{padding:0 13px 25px}.card{padding:17px}}
`;

function frame(content) {
  return `<!doctype html><html lang="uk"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Розробники · Локальний редактор</title><style>${css}</style></head><body>
  <header><h1>Редактор розробників</h1><nav><a href="/">Черга перевірки</a>
  <a href="/game-editor">Ігри</a><a href="/developer-editor">Розробники</a>
  <a href="/developer-editor/new">+ Новий розробник</a></nav></header>
  <main>${content}</main><script src="/developer-editor/ui.js" defer></script><script src="/admin/image-upload.js" defer></script><script src="/admin/link-editor.js" defer></script><script type="module" src="/admin/source-descriptions.js"></script><script src="/admin/form-drafts.js" defer></script></body></html>`;
}

function linksSection(links) {
  return `<section class="card"><h3>Посилання розробника</h3>
    <p class="note">Встав адресу — платформа й підпис заповняться самі. На сайті посилання виводяться в сталому порядку: магазини, збірки посилань, сайт, підтримка, спільноти, соцмережі, інше.</p>
    <div id="dev-links-list" data-platforms="${platformsAttribute()}">${links.map((link, i) => linkRow(link, i)).join("")}</div>
    <button class="add-row" type="button" id="dev-add-link">+ Додати посилання</button>
    <template id="dev-link-template">${linkRow({ id: "__NEW_LINK_ID__", platform: "", label: "", url: "", roles: [], public: true }, "__INDEX__", true)}</template>
    <noscript><p class="hint">Для додавання/видалення посилань потрібен JavaScript.</p></noscript>
  </section>`;
}

export async function renderDeveloperEditor(id, csrfToken, notice = "") {
  const { developers, version } = await loadDevelopers();
  if (!id) {
    const games = await loadRelatedGames();
    const cards = developers.map(dev => {
      const count = games.filter(g => g.developerIds?.includes(dev.id)).length;
      return `<a href="/developer-editor?id=${encodeURIComponent(dev.id)}"><strong>${esc(dev.name)}</strong><br>
        <span class="hint">${esc(developerTypes[dev.type ?? "unknown"] ?? "Не встановлено")} · ${esc(dev.country)} · Ігор: ${count}</span><br><small>${esc(dev.id)}</small></a>`;
    }).join("");
    return frame(`<section class="card"><h2>Розробники</h2>
      <p><a class="button" href="/developer-editor/new">+ Створити розробника</a></p>
      <p class="hint">Після створення розробника його можна вибрати в формі нової гри.</p>
      <div class="dev-list">${cards || '<p class="hint">Розробників поки немає.</p>'}</div></section>`);
  }
  const dev = developers.find(item => item.id === id);
  if (!dev) throw problem(`Розробника «${id}» не знайдено.`, 404);
  const games = (await loadRelatedGames()).filter(g => g.developerIds?.includes(id));
  const noticeText = notice === "saved" ? "Розробника оновлено, резервну копію створено."
    : notice === "created" ? "Розробника створено. Його можна вибрати під час додавання нових ігор."
    : notice === "unchanged" ? "Дані не змінено." : "";
  return frame(`${noticeText ? `<div class="notice">${esc(noticeText)}</div>` : ""}
    <section class="card"><h2>${esc(dev.name)}</h2>
      <p class="hint">ID: <code>${esc(dev.id)}</code> · slug: <code>${esc(dev.slug)}</code>. Вони незмінні в цій формі.</p>
      <p class="hint">Пов'язані ігри: ${games.length}${games.length ? ` — ${games.slice(0, 8).map(g => `<a href="/game-editor?id=${encodeURIComponent(g.id)}">${esc(g.title?.trim() || g.originalTitle)}</a>`).join(", ")}` : ""}</p>
      <p><a href="/warning-claims?target=${encodeURIComponent(`developer:${dev.id}`)}">Твердження про розробника</a></p>
    </section>
    <form method="post" action="/developer-editor/save">
      <input type="hidden" name="token" value="${esc(csrfToken)}">
      <input type="hidden" name="id" value="${esc(dev.id)}">
      <input type="hidden" name="version" value="${esc(version)}">
      <input type="hidden" name="recordVersion" value="${hash(JSON.stringify(dev))}">
      <section class="card"><h3>Основні відомості</h3><div class="grid">
        <div class="field"><label for="name">Назва розробника</label><input id="name" name="name" required maxlength="300" value="${esc(dev.name)}"></div>
        <div class="field"><label for="country">Країна / позначка невизначеності</label><input id="country" name="country" required maxlength="150" value="${esc(dev.country)}"><small class="hint">Якщо країну не встановлено, вкажи «Не встановлено», а не здогад.</small></div>
      </div>${avatarField(dev.avatar ?? null, dev.slug)}${typeField(dev.type ?? "unknown")}</section>${warField(dev.war)}${profileFields(dev.profile)}${aliasesSection(dev.aliases ?? [])}${linksSection(dev.links)}${descriptionsSectionHtml(dev, "developer")}
      <section class="card"><h3>Збереження</h3><p class="hint">Перед записом — перевірка всього каталогу, резервна копія та журнал.</p>
      <button type="submit">Подати правку на перевірку</button></section></form>`);
}

/**
 * The form's starting values from the address (a developer found on a game's Steam or itch.io page):
 * name, one link and the game to come back to. Anything else is left out.
 */
export function newDeveloperPrefill(query) {
  const name = (query.get("name") ?? "").trim().slice(0, 300);
  const url = (query.get("link") ?? "").trim();
  const page = /^https?:$/.test(URL.parse(url)?.protocol ?? "") && url.length <= 1500 ? url : "";
  const platform = page ? platformFromUrl(page) ?? "" : "";
  const link = page ? {id: `link-${randomUUID()}`, platform, label: platform ? platformName(platform) : "", url: page,
    roles: platform ? linkRoles(platform) : [], public: true} : null;
  const game = /^[a-z0-9-]{1,200}$/.test(query.get("game") ?? "") ? query.get("game") : "";
  return {name, links: link ? [link] : [], game};
}

export async function renderNewDeveloper(csrfToken, prefill = {name: "", links: [], game: ""}) {
  const { version } = await loadDevelopers();
  const back = prefill.game ? `<p class="note">Знайдено на сторінці гри. Після прийняття в черзі повернись до <a href="/game-editor?id=${encodeURIComponent(prefill.game)}">гри</a> й натисни «Пов'язати». Перевір назву: адреса itch.io не завжди збігається з назвою розробника.</p>` : "";
  return frame(`<section class="card"><h2>Новий розробник</h2>
    <p class="hint">ID генерується як <code>dev-назва-16hex</code>, slug — з назви. Обидва залишаються незмінними після створення.</p>${back}</section>
    <form method="post" action="/developer-editor/create">
      <input type="hidden" name="token" value="${esc(csrfToken)}">
      <input type="hidden" name="version" value="${esc(version)}">
      <section class="card"><h3>Основна інформація</h3><div class="grid">
        <div class="field"><label for="name">Назва розробника</label><input id="name" name="name" required maxlength="300" autofocus value="${esc(prefill.name)}"></div>
        <div class="field"><label for="country">Країна</label><input id="country" name="country" required maxlength="150" placeholder="Україна / Не встановлено"><small class="hint">Не підставляємо країну автоматично.</small></div>
      </div>${avatarField()}${typeField()}</section>${warField()}${profileFields()}${aliasesSection([])}${linksSection(prefill.links)}${descriptionsSectionHtml(null, "developer")}
      <section class="card"><button type="submit">Подати нового розробника на перевірку</button></section>
    </form>`);
}

function exactlyOne(form, name) {
  const values = form.getAll(name);
  if (values.length !== 1 || typeof values[0] !== "string") throw problem(`Відсутнє або дубльоване поле «${name}».`);
  return values[0];
}

function readLinks(form, originalLinks) {
  return readLinkRows(form, originalLinks);
}

function readAliases(form) {
  const indices = new Set();
  for (const key of form.keys()) {
    const match = /^aliases\[(\d+)\]\.name$/.exec(key);
    if (match) indices.add(Number(match[1]));
  }
  if (indices.size > 100) throw problem("Забагато альтернативних назв (максимум 100).");
  const result = [];
  const normalized = new Set();
  for (const index of [...indices].sort((a, b) => a - b)) {
    const p = `aliases[${index}]`;
    const name = exactlyOne(form, `${p}.name`).trim();
    const platform = exactlyOne(form, `${p}.platform`).trim().toLowerCase();
    const sourceUrl = exactlyOne(form, `${p}.sourceUrl`).trim();
    if (!name || name.length > 300 || !platform || platform.length > 80) {
      throw problem(`Некоректна альтернативна назва у рядку ${index + 1}.`);
    }
    const key = `${platform}\0${name.normalize("NFKC").toLocaleLowerCase("uk-UA").replace(/\s+/g, " ")}`;
    if (normalized.has(key)) throw problem(`Повторюється альтернативна назва «${name}» на платформі ${platform}.`);
    normalized.add(key);
    result.push({name, platform, ...(sourceUrl ? {sourceUrl} : {})});
  }
  return result;
}

function readDeveloperType(form) {
  const type = exactlyOne(form, "type");
  if (!Object.hasOwn(developerTypes, type)) throw problem(`Невідомий тип розробника: ${type}`);
  return type;
}

export async function saveDeveloperFromForm(form) {
  const id = exactlyOne(form, "id");
  const version = exactlyOne(form, "version");
  if (!/^[0-9a-f]{64}$/.test(version)) throw problem("Некоректний відбиток форми.");
  const current = await loadDevelopers();
  const index = current.developers.findIndex(d => d.id === id);
  if (index === -1) throw problem("Розробника не знайдено.", 404);
  const original = current.developers[index];
  // Конфлікт лише тоді, коли змінився саме цей запис, а не інший розробник.
  const recordVersion = exactlyOne(form, "recordVersion");
  if (!/^[0-9a-f]{64}$/.test(recordVersion)) throw problem("Некоректна версія запису. Онови сторінку.", 409);
  if (hash(JSON.stringify(original)) !== recordVersion) {
    throw problem("Цього розробника змінили після відкриття форми. Повернися до редагування й порівняй дані. Якщо браузер підтримує збереження чернеток, твій ввід залишиться доступним.", 409);
  }
  const name = exactlyOne(form, "name").trim();
  const country = exactlyOne(form, "country").trim();
  if (!name || name.length > 300 || !country || country.length > 150) {
    throw problem("Назва й країна мають бути заповнені (не більше 300/150 символів).");
  }
  const links = readLinks(form, original.links);
  const type = readDeveloperType(form);
  const aliases = readAliases(form);
  const profile = readProfile(form);
  const avatar = readAvatar(form);
  const sourceDescriptions = readSourceDescriptions(form, { links }, "developer");
  const war = readWar(form);
  const next = { ...original, name, country, type, war, aliases, links, avatar, profile, sourceDescriptions, updatedAt: new Date().toISOString().slice(0, 10) };
  if (!sourceDescriptions.length) delete next.sourceDescriptions;
  if (!war) delete next.war;
  return submitCatalogEdit("developer", original, next);
}

export async function createDeveloperFromForm(form) {
  const version = exactlyOne(form, "version");
  if (!/^[0-9a-f]{64}$/.test(version)) throw problem("Некоректний відбиток форми.");
  // Для нового запису беремо найсвіжішу версію каталогу.
  // Створення іншого розробника після відкриття форми не є конфліктом.
  const current = await loadDevelopers();
  const name = exactlyOne(form, "name").trim();
  const country = exactlyOne(form, "country").trim();
  if (!name || name.length > 300 || !country || country.length > 150) {
    throw problem("Назва й країна мають бути заповнені (не більше 300/150 символів).");
  }
  if (current.developers.some(d => d.name.trim().toLocaleLowerCase("uk-UA") === name.toLocaleLowerCase("uk-UA"))) {
    throw problem("Розробник із такою назвою вже є в каталозі.", 409);
  }
  const links = readLinks(form, []);
  const type = readDeveloperType(form);
  const aliases = readAliases(form);
  const profile = readProfile(form);
  const avatar = readAvatar(form);
  const { id, slug } = generateIdentifiers("developer", name, current.developers);
  const sourceDescriptions = readSourceDescriptions(form, { links }, "developer");
  const war = readWar(form);
  const developer = { id, slug, name, country, type, ...(war ? { war } : {}), aliases, links, avatar, profile, createdAt: new Date().toISOString().slice(0, 10) };
  if (sourceDescriptions.length) developer.sourceDescriptions = sourceDescriptions;
  return submitCatalogEdit("developer", undefined, developer);
}
