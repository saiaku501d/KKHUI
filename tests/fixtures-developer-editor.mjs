import { readFile, writeFile, copyFile, rename, rm, mkdir, appendFile } from "node:fs/promises";
import { createHash, randomBytes } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { generateIdentifiers } from "./id-utils.mjs";

const run = promisify(execFile);
const root = fileURLToPath(new URL("../", import.meta.url));
const developersPath = join(root, "src", "data", "developers.json");
const gamesPath = join(root, "src", "data", "games.json");
const validatorPath = join(root, "scripts", "validate-data.mjs");
const backupsDir = join(root, "data", "backups", "manual");
const auditPath = join(root, "data", "review", "developer-edits.jsonl");

const developerTypes = {
  person: "Окремий розробник",
  studio: "Студія",
  team: "Команда",
  unknown: "Не встановлено",
};

const aliasPlatforms = [
  "steam", "itch", "patreon", "subscribestar", "discord", "website", "other",
];

const roles = {
  distribution: "Майданчик / поширення", support: "Підтримка",
  community: "Спільнота", official: "Офіційний ресурс",
  hub: "Збірка посилань", reference: "Джерело", other: "Інше",
};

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

function linkRow(link, index) {
  const p = `links[${index}]`;
  const checks = Object.entries(roles).map(([code, label]) =>
    `<label class="check"><input type="checkbox" name="${p}.roles" value="${esc(code)}" ${link.roles.includes(code) ? "checked" : ""}> ${esc(label)}</label>`
  ).join("");
  return `<div class="link-row" data-dev-link-row>
    <div class="row-top"><strong>Посилання</strong><button type="button" class="delete" data-dev-remove>Видалити</button></div>
    <input type="hidden" name="${p}.id" data-dev-link-id value="${esc(link.id)}">
    <p class="hint">ID: <code>${esc(link.id)}</code> (незмінний після створення)</p>
    <div class="grid">
      <div class="field"><label>Платформа</label><input name="${p}.platform" list="dev-platforms" maxlength="80" required value="${esc(link.platform)}" placeholder="website, patreon, discord…"></div>
      <div class="field"><label>Підпис</label><input name="${p}.label" maxlength="200" required value="${esc(link.label)}"></div>
    </div>
    <div class="field"><label>URL (http/https)</label><input name="${p}.url" type="url" maxlength="1500" required value="${esc(link.url)}" placeholder="https://..."></div>
    <fieldset class="roles"><legend>Призначення ресурсу</legend>${checks}</fieldset>
    <label class="check"><input type="checkbox" name="${p}.public" value="yes" ${link.public ? "checked" : ""}> Показувати на сайті</label>
  </div>`;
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

function typeField(selected = "unknown") {
  return `<div class="field"><label for="dev-type">Тип розробника</label>
    <select id="dev-type" name="type" required>
      ${Object.entries(developerTypes).map(([key,label]) => `<option value="${esc(key)}" ${selected === key ? "selected" : ""}>${esc(label)}</option>`).join("")}
    </select><small class="hint">Самостійний автор не потребує фіктивної студії. Якщо тип не підтверджено, залиш «Не встановлено».</small></div>`;
}

const css = `
:root{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;color-scheme:dark;background:#0e1119;color:#eff2f8}
*{box-sizing:border-box}body{margin:0}a{color:#aabcf8;text-decoration:none}a:hover{text-decoration:underline}
header{background:#151a24;border-bottom:1px solid #303948;padding:22px max(20px,calc((100vw - 1100px)/2))}
header h1{font-size:1.5rem;margin:0 0 9px}header nav{display:flex;gap:18px;flex-wrap:wrap}
main{max-width:1100px;margin:20px auto;padding:0 20px 45px}
.card{border:1px solid #303948;background:#1b202b;border-radius:12px;padding:23px;margin-bottom:16px}
h2{font-size:1.25rem;margin:0 0 14px}h3{font-size:1.06rem;margin:0 0 12px}
.field{display:flex;flex-direction:column;gap:7px;margin-bottom:15px;min-width:0}
label{font-weight:600;font-size:.87rem}.hint{color:#aeb9ca;font-size:.83rem;line-height:1.5}
input,select{width:100%;background:#101722;border:1px solid #485162;border-radius:7px;color:#eff2f8;padding:10px;font:inherit}
input:focus,select:focus{outline:2px solid #8098de}
.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 18px}
button,.button{display:inline-block;border:0;border-radius:7px;background:#566fb9;color:#fff;cursor:pointer;padding:11px 15px;font:inherit;text-decoration:none}
button:hover,.button:hover{filter:brightness(1.1);text-decoration:none}
.notice{background:#28364c;border:1px solid #566e9c;padding:13px;border-radius:8px;margin-bottom:16px}
.dev-list{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.dev-list a{display:block;padding:13px;background:#292f3c;border-radius:8px}
.link-row{border:1px solid #384455;background:#151b27;border-radius:10px;padding:17px;margin:13px 0}
.row-top{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:10px}
button.delete{background:#6c3543;padding:8px 12px;font-size:.83rem}
.roles{border:1px solid #394457;padding:11px;border-radius:8px;margin:0 0 15px;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px}
.roles legend{font-weight:600;font-size:.86rem;padding:0 5px}
.check{display:flex;align-items:center;gap:8px;font-size:.84rem;font-weight:400;color:#d4dce9}
.check input{width:auto;margin:0;accent-color:#819bea}
.add-row{background:#314762;margin:8px 0 3px}
.note{padding:10px 12px;border-left:3px solid #6279bd;background:#232d40;color:#c2d0e7;font-size:.84rem;line-height:1.55}
@media(max-width:700px){.grid,.dev-list,.roles{grid-template-columns:1fr}main{padding:0 13px 25px}.card{padding:17px}}
`;

function frame(content) {
  return `<!doctype html><html lang="uk"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Розробники · Локальний редактор</title><style>${css}</style></head><body>
  <header><h1>Редактор розробників</h1><nav><a href="/">Черга перевірки</a>
  <a href="/game-editor">Ігри</a><a href="/developer-editor">Розробники</a>
  <a href="/developer-editor/new">+ Новий розробник</a></nav></header>
  <main>${content}</main><script src="/developer-editor/ui.js" defer></script><script src="/admin/form-drafts.js" defer></script></body></html>`;
}

function linksSection(links) {
  return `<section class="card"><h3>Посилання розробника</h3>
    <p class="note">ID наявних посилань залишаються незмінними. Видалення ресурсу, на який є посилання в інших частинах каталогу, може бути заблоковане валідатором.</p>
    <datalist id="dev-platforms"><option value="website"><option value="patreon"><option value="subscribestar"><option value="itch"><option value="steam"><option value="discord"><option value="linktree"><option value="other"></datalist>
    <div id="dev-links-list">${links.map((link, i) => linkRow(link, i)).join("")}</div>
    <button class="add-row" type="button" id="dev-add-link">+ Додати посилання</button>
    <template id="dev-link-template">${linkRow({ id: "__NEW_LINK_ID__", platform: "", label: "", url: "", roles: [], public: true }, "__INDEX__")}</template>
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
    </section>
    <form method="post" action="/developer-editor/save">
      <input type="hidden" name="token" value="${esc(csrfToken)}">
      <input type="hidden" name="id" value="${esc(dev.id)}">
      <input type="hidden" name="version" value="${esc(version)}">
      <input type="hidden" name="recordVersion" value="${hash(JSON.stringify(dev))}">
      <section class="card"><h3>Основні відомості</h3><div class="grid">
        <div class="field"><label for="name">Назва розробника</label><input id="name" name="name" required maxlength="300" value="${esc(dev.name)}"></div>
        <div class="field"><label for="country">Країна / позначка невизначеності</label><input id="country" name="country" required maxlength="150" value="${esc(dev.country)}"><small class="hint">Якщо країну не встановлено, вкажи «Не встановлено», а не здогад.</small></div>
      </div>${typeField(dev.type ?? "unknown")}</section>${aliasesSection(dev.aliases ?? [])}${linksSection(dev.links)}
      <section class="card"><h3>Збереження</h3><p class="hint">Перед записом — перевірка всього каталогу, резервна копія та журнал.</p>
      <button type="submit">Перевірити та зберегти</button></section></form>`);
}

export async function renderNewDeveloper(csrfToken) {
  const { version } = await loadDevelopers();
  return frame(`<section class="card"><h2>Новий розробник</h2>
    <p class="hint">ID генерується як <code>dev-назва-16hex</code>, slug — з назви. Обидва залишаються незмінними після створення.</p></section>
    <form method="post" action="/developer-editor/create">
      <input type="hidden" name="token" value="${esc(csrfToken)}">
      <input type="hidden" name="version" value="${esc(version)}">
      <section class="card"><h3>Основна інформація</h3><div class="grid">
        <div class="field"><label for="name">Назва розробника</label><input id="name" name="name" required maxlength="300" autofocus></div>
        <div class="field"><label for="country">Країна</label><input id="country" name="country" required maxlength="150" placeholder="Україна / Не встановлено"><small class="hint">Не підставляємо країну автоматично.</small></div>
      </div>${typeField()}</section>${aliasesSection([])}${linksSection([])}
      <section class="card"><button type="submit">Створити розробника</button></section>
    </form>`);
}

function exactlyOne(form, name) {
  const values = form.getAll(name);
  if (values.length !== 1 || typeof values[0] !== "string") throw problem(`Відсутнє або дубльоване поле «${name}».`);
  return values[0];
}

function readLinks(form, originalLinks) {
  const allowedExisting = new Set(originalLinks.map(link => link.id));
  const ids = new Set();
  for (const name of form.keys()) {
    const m = /^links\[(\d+)\]\.id$/.exec(name);
    if (m) ids.add(Number(m[1]));
  }
  if (ids.size > 300) throw problem("Забагато посилань (максимум 300).");
  const result = [];
  for (const index of [...ids].sort((a,b) => a-b)) {
    const p = `links[${index}]`;
    const id = exactlyOne(form, `${p}.id`).trim();
    if (!allowedExisting.has(id) && !/^link-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)) {
      throw problem(`Некоректний новий ID посилання: ${id}`);
    }
    const roleValues = form.getAll(`${p}.roles`);
    if (roleValues.some(role => !Object.hasOwn(roles, role)) || new Set(roleValues).size !== roleValues.length) {
      throw problem(`Некоректні або повторювані ролі посилання ${id}`);
    }
    const publics = form.getAll(`${p}.public`);
    if (publics.length > 1 || publics.some(value => value !== "yes")) {
      throw problem(`Некоректний прапорець публічності посилання ${id}`);
    }
    result.push({
      id,
      platform: exactlyOne(form, `${p}.platform`).trim(),
      label: exactlyOne(form, `${p}.label`).trim(),
      url: exactlyOne(form, `${p}.url`).trim(),
      roles: roleValues,
      public: publics.length === 1,
    });
  }
  if (new Set(result.map(link => link.id)).size !== result.length) {
    throw problem("Повторювані ID посилань.");
  }
  return result;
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

async function validateAndWrite(nextDevelopers, expectedVersion, event) {
  const now = new Date().toISOString();
  const nonce = randomBytes(6).toString("hex");
  const temp = `${developersPath}.${process.pid}-${nonce}.tmp`;
  const backup = join(backupsDir, `developers-${now.replace(/[:.]/g,"-")}-${nonce}.json`);
  try {
    await writeFile(temp, JSON.stringify(nextDevelopers, null, 2) + "\n", { encoding: "utf8", flag: "wx" });
    try {
      await run(process.execPath, [validatorPath], {
        cwd: root,
        env: { ...process.env, DEVELOPERS_JSON_PATH: temp },
        windowsHide: true,
        timeout: 30000,
        maxBuffer: 2 * 1024 * 1024,
      });
    } catch (error) {
      throw problem(`Перевірка Zod не пройдена:\n${String(error.stderr || error.stdout || error.message).trim()}`, 422);
    }
    if (hash(await readFile(developersPath,"utf8")) !== expectedVersion) {
      throw problem("developers.json змінився під час перевірки. Збереження скасовано.", 409);
    }
    await mkdir(backupsDir, { recursive: true });
    await copyFile(developersPath, backup);
    if (hash(await readFile(developersPath,"utf8")) !== expectedVersion) {
      throw problem("developers.json змінився під час створення копії. Збереження скасовано.", 409);
    }
    await rename(temp, developersPath);
  } finally {
    await rm(temp, { force: true });
  }
  try {
    await mkdir(dirname(auditPath), { recursive: true });
    await appendFile(auditPath, JSON.stringify({
      ...event,
      editedAt: now,
      beforeHash: expectedVersion,
      afterHash: hash(await readFile(developersPath, "utf8")),
      backup: backup.replace(root, "").replaceAll("\\", "/"),
    }) + "\n", "utf8");
  } catch (error) {
    throw problem(`developers.json уже збережено, але журнал не записано: ${error.message}`, 500);
  }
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
  const next = { ...original, name, country, type, aliases, links };
  const changedFields = ["name", "country", "type", "aliases", "links"].filter(key =>
    JSON.stringify(original[key] ?? (key === "aliases" ? [] : key === "type" ? "unknown" : undefined)) !== JSON.stringify(next[key])
  );
  if (!changedFields.length) return { id, notice: "unchanged" };
  const all = [...current.developers];
  all[index] = next;
  await validateAndWrite(all, current.version, {
    action: "developer_updated", developerId: id, changedFields,
  });
  return { id, notice: "saved" };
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
  const { id, slug } = generateIdentifiers("developer", name, current.developers);
  const next = [...current.developers, { id, slug, name, country, type, aliases, links }];
  await validateAndWrite(next, current.version, {
    action: "developer_added", developerId: id, changedFields: ["id", "slug", "name", "country", "type", "aliases", "links"],
  });
  return { id, notice: "created" };
}
