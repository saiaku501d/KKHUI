// Local panel page for materials about a game by other people: paste an address, take what the page tells about
// it, check and complete it, save. Saved materials can be changed or deleted.
import {randomUUID} from "node:crypto";
import {readFile, rename, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {detectLanguage} from "./language-detect.js";
import {
  canonicalMaterialUrl, materialKinds, materialLanguages, materialNoteLimit, materialSchema, materialsPath, materialsSchema,
  guessKind, materialTypes, materialUrlIssue, officialLinks, officialMatch, readMaterial, resourceTypes, siteFromUrl, typesOfKind, youTubeId,
  youTubeThumbnail,
} from "./game-materials.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const at = path => join(root, path);
const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"})[char]);
const problem = (message, status = 422) => Object.assign(new Error(message), {status});

async function loadState() {
  const json = path => readFile(at(path), "utf8").then(JSON.parse);
  const [games, developers, participation, materials] = await Promise.all([
    json("src/data/games.json"), json("src/data/developers.json"), json("src/data/participation.json"),
    json(materialsPath).catch(error => error.code === "ENOENT" ? [] : Promise.reject(error)),
  ]);
  return {games, developers, participation, materials: materialsSchema.parse(materials)};
}

const styles = `
:root{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;color-scheme:dark;background:#0e1119;color:#eff2f8}
*{box-sizing:border-box}body{margin:0}a{color:#aabcf8}header{background:#151a24;padding:22px 25px;border-bottom:1px solid #303948}
header nav{display:flex;gap:14px;flex-wrap:wrap}header h1{font-size:1.5rem;margin:0 0 12px}main{max-width:960px;margin:25px auto;padding:0 20px}
.card{background:#1b202b;border:1px solid #303948;border-radius:10px;padding:20px;margin-bottom:16px}h2{font-size:1.15rem;margin:0 0 10px}
label{display:block;margin:12px 0 6px;font-weight:600;font-size:.9rem}input,select,textarea{width:100%;padding:10px;background:#101722;border:1px solid #485162;border-radius:7px;color:#eff2f8;font:inherit}
textarea{min-height:80px;resize:vertical}.row{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
button,.button{display:inline-block;border:0;background:#566fb9;border-radius:7px;color:#fff;padding:10px 14px;cursor:pointer;margin-top:15px;font:inherit;text-decoration:none}
button.delete{background:#793f4c;margin:0}.small{padding:7px 11px;margin:0;font-size:.85rem;background:#2f3747}
.note{background:#232d40;border-left:3px solid #6279bd;padding:11px;color:#c8d3e6;line-height:1.5}.notice{background:#28364c;border:1px solid #566e9c;border-radius:8px;padding:12px;margin-bottom:15px}
.error{background:#4a2730;border:1px solid #93505f;border-radius:8px;padding:12px;margin-bottom:15px;white-space:pre-line}
.list{list-style:none;margin:0;padding:0}.list li{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:12px 0;border-top:1px solid #303948}
.list .actions{display:flex;gap:8px;flex-shrink:0}.preview{width:160px;border-radius:7px;display:block;margin-top:8px}
small{color:#afbdd0}label.check{display:flex;align-items:center;gap:8px;margin-top:16px}label.check input{width:auto;margin:0}@media(max-width:700px){.row{grid-template-columns:1fr}}
`;

const gameName = game => game.title || game.originalTitle || game.id;
const options = (entries, selected) => entries.map(([value, label]) =>
  `<option value="${esc(value)}"${value === selected ? " selected" : ""}>${esc(label)}</option>`).join("");

/** The page; `draft` is a material read by «Підтягнути» or opened for a change, ready to be checked and saved. */
export async function renderMaterialsEditor(csrfToken, {notice = "", gameId = "", draft = null, error = "", editId = ""} = {}) {
  const {games, materials} = await loadState();
  if (!draft && editId) {
    const item = materials.find(entry => entry.id === editId);
    if (item) draft = item;
  }
  const names = new Map(games.map(game => [game.id, gameName(game)]));
  const selectedGame = draft?.gameId ?? gameId;
  const shown = materials.filter(item => !selectedGame || item.gameId === selectedGame)
    .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? "") || b.addedAt.localeCompare(a.addedAt));
  const token = `<input type="hidden" name="token" value="${esc(csrfToken)}">`;
  const gameChoices = [["", "— Обери гру —"], ...games.map(game => [game.id, gameName(game)])];
  return `<!doctype html><html lang="uk"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Матеріали про гру · Локальна панель</title><style>${styles}</style></head><body>
  <header><h1>Матеріали про гру</h1><nav><a href="/">Черга</a><a href="/game-editor">Ігри</a><a href="/news-editor">Новини</a><a href="/materials-editor">Матеріали</a></nav></header>
  <main>
  ${notice ? `<div class="notice">${esc({saved: "Матеріал збережено.", deleted: "Матеріал видалено."}[notice] ?? notice)}</div>` : ""}
  ${error ? `<div class="error">${esc(error)}</div>` : ""}
  <p class="note">Огляди, відео, інтерв'ю й інші матеріали про гру від сторонніх авторів, а також неофіційні ресурси: фанатські вікі, спільноти, теми з фанартами (вид «Ресурс»). Не додаються: російськомовні матеріали й російські ресурси, файлообмінники, теми із завантаженнями (тема на F95 — лише без завантажень, наприклад фанарт), зламані версії. Ресурс розробника — це посилання гри, а не ресурс тут. Назва, автор і дата підтягуються зі сторінки, якщо сайт їх віддає; перевір їх і обери тип.</p>
  <section class="card"><h2>1. Посилання</h2>
    <form method="post" action="/materials-editor/fetch">${token}
      <label>Гра</label><select name="gameId" required>${options(gameChoices, selectedGame)}</select>
      <label>Адреса відео чи статті</label><input name="url" type="url" required placeholder="https://www.youtube.com/watch?v=… або https://сайт/стаття" value="${esc(draft && !draft.id ? draft.url : "")}">
      <button type="submit">Підтягнути</button>
    </form>
  </section>
  ${draft ? `<section class="card"><h2>2. ${draft.id ? "Зміна матеріалу" : "Матеріал"}</h2>
    <form method="post" action="/materials-editor/save">${token}
      <input type="hidden" name="id" value="${esc(draft.id ?? "")}"><input type="hidden" name="gameId" value="${esc(draft.gameId)}">
      <input type="hidden" name="url" value="${esc(draft.url)}"><input type="hidden" name="thumbnail" value="${esc(draft.thumbnail ?? "")}">
      <p><small>${esc(names.get(draft.gameId) ?? draft.gameId)} · <a href="${esc(draft.url)}" target="_blank" rel="noopener noreferrer">${esc(draft.url)}</a></small></p>
      ${draft.thumbnail ? `<img class="preview" src="${esc(draft.thumbnail)}" alt="" referrerpolicy="no-referrer">` : ""}
      <label>Назва</label><input name="title" maxlength="300" required value="${esc(draft.title ?? "")}">
      <div class="row">
        <div><label>Формат</label><select name="kind">${options(Object.entries(materialKinds), draft.kind ?? "article")}</select></div>
        <div><label>Тип</label><select name="type"><optgroup label="Відео й статті">${options(Object.entries(materialTypes), draft.type ?? (draft.kind === "resource" ? "" : "review"))}</optgroup><optgroup label="Неофіційні ресурси">${options(Object.entries(resourceTypes), draft.type ?? (draft.kind === "resource" ? "wiki" : ""))}</optgroup></select></div>
        <div><label>Мова</label><select name="language">${options(Object.entries(materialLanguages), draft.language ?? "other")}</select></div>
      </div>
      <div class="row">
        <div><label>Видання чи канал</label><input name="site" maxlength="120" required value="${esc(draft.site ?? "")}"></div>
        <div><label>Автор (необов'язково)</label><input name="author" maxlength="120" value="${esc(draft.author ?? "")}"></div>
        <div><label>Дата публікації</label><input name="date" type="date" value="${esc(draft.date ?? "")}"></div>
      </div>
      <label class="check"><input type="checkbox" name="official" value="1"${draft.official ? " checked" : ""}> Від розробника</label>
      ${draft.officialMatch ? `<small>Позначено автоматично: ${draft.officialMatch.by === "channel" ? "канал" : "адреса"} збігається з посиланням ${esc(draft.officialMatch.owner)} (${esc(draft.officialMatch.link)}). Якщо матеріал не від розробника, зніми позначку.</small>`
        : `<small>Матеріал самих розробників (девлог на їхньому каналі, допис на їхньому сайті). Збігу з посиланнями гри й розробників не знайдено: розробник міг викласти його деінде, тож перевір сам.</small>`}
      <label>Цитата чи головна думка (необов'язково, до ${materialNoteLimit} символів)</label>
      <textarea name="note" maxlength="${materialNoteLimit}" placeholder="Коротко: про що матеріал або цитата з нього">${esc(draft.note ?? "")}</textarea>
      <button type="submit">${draft.id ? "Зберегти зміни" : "Зберегти матеріал"}</button>
    </form></section>` : ""}
  <section class="card"><h2>Збережені матеріали${selectedGame ? ` гри ${esc(names.get(selectedGame) ?? selectedGame)}` : ""} (${shown.length})</h2>
    <ul class="list">${shown.map(item => `<li><div><strong>${esc(item.title)}</strong><br>
      <small>${item.official ? "Від розробника · " : ""}${esc(materialKinds[item.kind])} · ${esc(typesOfKind(item.kind)[item.type])} · ${esc(item.site)}${item.date ? ` · ${esc(item.date)}` : ""} · ${esc(names.get(item.gameId) ?? item.gameId)} · <a href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">відкрити</a></small></div>
      <div class="actions"><a class="button small" href="/materials-editor?${new URLSearchParams({edit: item.id})}">Змінити</a>
      <form method="post" action="/materials-editor/save">${token}<input type="hidden" name="delete" value="${esc(item.id)}"><button class="delete small" type="submit">Видалити</button></form></div></li>`).join("") || "<li>Матеріалів ще немає.</li>"}</ul>
  </section></main></body></html>`;
}

function checkAddress(form, games, kind = guessKind(form.get("url"))) {
  const game = games.find(item => item.id === form.get("gameId"));
  if (!game) throw problem("Обери гру.");
  const issue = materialUrlIssue(form.get("url"), kind);
  if (issue) throw problem(issue);
  return {game, url: canonicalMaterialUrl(form.get("url"))};
}

const languageOf = text => {
  const detected = detectLanguage(text);
  return detected === "uk" || detected === "en" ? detected : detected === "ru" ? "ru" : "other";
};

/** «Підтягнути»: what the page tells about the material; when it tells nothing, the editor fills the fields. */
export async function fetchMaterialDraft(form, fetcher = fetch) {
  const {games, developers, participation, materials} = await loadState();
  const {game, url} = checkAddress(form, games);
  if (materials.some(item => item.gameId === game.id && item.url === url)) throw problem("Цей матеріал уже збережено для цієї гри.");
  let read = {kind: guessKind(url), site: youTubeId(url) ? "YouTube" : siteFromUrl(url),
    ...(youTubeId(url) ? {thumbnail: youTubeThumbnail(youTubeId(url))} : {})};
  let error = "";
  try { read = {...read, ...Object.fromEntries(Object.entries(await readMaterial(url, fetcher)).filter(([, value]) => value))}; }
  catch (cause) { error = `Не вдалося прочитати сторінку: ${cause.message} Заповни поля вручну.`; }
  const language = languageOf(read.title);
  if (language === "ru") error = [error, "Схоже, матеріал російською: такі не додаються."].filter(Boolean).join("\n");
  // A hint only: the address or the video's channel is within an official link of the game or its people.
  const match = officialMatch({url, authorUrl: read.authorUrl}, officialLinks(game, developers, participation));
  const {authorUrl, ...fields} = read;
  // An unofficial resource is never the developers' own: a match means it belongs among the game's links instead.
  if (match && read.kind === "resource")
    error = [error, `Адреса збігається з посиланням ${match.owner} (${match.link}): ресурс розробника додавай у посилання гри, а не сюди.`].filter(Boolean).join("\n");
  return {draft: {gameId: game.id, url, ...fields, ...(fields.kind === "resource" ? {type: "wiki"} : {}), language: language === "ru" ? "other" : language,
    ...(match && read.kind !== "resource" ? {official: true, officialMatch: match} : {})}, error};
}

async function writeMaterials(materials) {
  const path = at(materialsPath);
  const tmp = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(tmp, JSON.stringify(materialsSchema.parse(materials), null, 2) + "\n", {flag: "wx"});
    await rename(tmp, path);
  } finally { await rm(tmp, {force: true}); }
}

const field = (form, name) => String(form.get(name) ?? "").replace(/\r\n?/g, "\n").trim();

/** Saves a new material or a change of a saved one (field «id»), or deletes one (field «delete»). */
export async function saveMaterial(form) {
  const {games, materials} = await loadState();
  if (form.get("delete")) {
    const next = materials.filter(item => item.id !== form.get("delete"));
    if (next.length === materials.length) throw problem("Матеріал не знайдено.", 404);
    await writeMaterials(next);
    return {notice: "deleted"};
  }
  const {game, url} = checkAddress(form, games, field(form, "kind"));
  const id = field(form, "id");
  const current = id ? materials.find(item => item.id === id) : null;
  if (id && !current) throw problem("Матеріал не знайдено: можливо, його видалено в іншій вкладці.", 404);
  if (materials.some(item => item.id !== id && item.gameId === game.id && item.url === url)) throw problem("Цей матеріал уже збережено для цієї гри.");
  const title = field(form, "title");
  if (languageOf(`${title} ${field(form, "note")}`) === "ru") throw problem("Російськомовні матеріали не додаються.");
  const optional = name => field(form, name) || undefined;
  const item = {
    id: current?.id ?? `material-${randomUUID()}`, gameId: game.id, kind: field(form, "kind"), type: field(form, "type"), url, title,
    site: field(form, "site"), author: optional("author"), date: optional("date"), language: field(form, "language"),
    note: optional("note"), thumbnail: youTubeId(url) ? youTubeThumbnail(youTubeId(url)) : undefined,
    official: form.getAll("official").includes("1") ? true : undefined,
    addedAt: current?.addedAt ?? new Date().toISOString(),
  };
  for (const key of Object.keys(item)) if (item[key] === undefined) delete item[key];
  const parsed = materialSchema.safeParse(item);
  if (!parsed.success) throw problem(parsed.error.issues.map(issue => `${issue.path.join(".")}: ${issue.message}`).join("\n"));
  await writeMaterials(current ? materials.map(entry => entry.id === id ? item : entry) : [...materials, item]);
  return {notice: "saved", gameId: game.id};
}
