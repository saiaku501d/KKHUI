// Local panel page for the news of the catalog itself: write a title and a text with simple markup (buttons for
// emphasis, lists, a subheading and a link; a live preview), save, change or delete. Saved straight to
// src/data/catalog-news.json, without the review queue: the news are the editor's own texts.
import {randomUUID} from "node:crypto";
import {readFile, rename, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {
  catalogNewsBodyLimit, catalogNewsIssues, catalogNewsItemSchema, catalogNewsPath, catalogNewsSchema, catalogNewsTitleLimit,
  isRussianText, newsSlug,
} from "./catalog-news-core.mjs";
import {newsExcerpt, newsPlainText, renderNewsMarkup} from "./news-markup.js";

const root = fileURLToPath(new URL("../", import.meta.url));
const at = path => join(root, path);
const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"})[char]);
const problem = (message, status = 422) => Object.assign(new Error(message), {status});

/**
 * Games and developers the «Гра чи розробник» button offers: a name to show, other names to search by and the
 * page address. Put into the page as JSON (a data block, not a script that runs).
 */
async function linkTargets() {
  const json = path => readFile(at(path), "utf8").then(JSON.parse);
  const [games, developers] = await Promise.all([json("src/data/games.json"), json("src/data/developers.json")]);
  return [
    ...games.map(game => ({kind: "game", name: game.title || game.originalTitle,
      other: [game.originalTitle, game.title].filter(name => name && name !== (game.title || game.originalTitle)), path: `/games/${game.slug}/`})),
    ...developers.map(developer => ({kind: "developer", name: developer.name,
      other: (developer.aliases ?? []).map(alias => alias.name), path: `/developers/${developer.slug}/`})),
  ].sort((a, b) => a.name.localeCompare(b.name, "uk"));
}

/** JSON safe inside a <script> data block: no «</script>» can close it early. */
const jsonForPage = value => JSON.stringify(value).replace(/</g, "\\u003c");

export async function loadCatalogNews() {
  const raw = await readFile(at(catalogNewsPath), "utf8").catch(error => error.code === "ENOENT" ? "[]" : Promise.reject(error));
  return catalogNewsSchema.parse(JSON.parse(raw));
}

async function writeCatalogNews(news) {
  const issues = catalogNewsIssues(news);
  if (issues.length) throw problem(issues.join("\n"));
  const path = at(catalogNewsPath);
  const tmp = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(tmp, JSON.stringify(catalogNewsSchema.parse(news), null, 2) + "\n", {flag: "wx"});
    await rename(tmp, path);
  } finally { await rm(tmp, {force: true}); }
}

const styles = `
:root{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;color-scheme:dark;background:#0e1119;color:#eff2f8}
*{box-sizing:border-box}body{margin:0}a{color:#aabcf8}header{background:#151a24;padding:22px 25px;border-bottom:1px solid #303948}
header nav{display:flex;gap:14px;flex-wrap:wrap}header h1{font-size:1.5rem;margin:0 0 12px}main{max-width:1180px;margin:25px auto;padding:0 20px}
.card{background:#1b202b;border:1px solid #303948;border-radius:10px;padding:20px;margin-bottom:16px}h2{font-size:1.15rem;margin:0 0 10px}
label{display:block;margin:12px 0 6px;font-weight:600;font-size:.9rem}input,textarea{width:100%;padding:10px;background:#101722;border:1px solid #485162;border-radius:7px;color:#eff2f8;font:inherit}
textarea{min-height:360px;resize:vertical;line-height:1.55}.row{display:grid;grid-template-columns:minmax(0,1fr) 200px;gap:12px}
button,.button{display:inline-block;border:0;background:#566fb9;border-radius:7px;color:#fff;padding:10px 14px;cursor:pointer;margin-top:15px;font:inherit;text-decoration:none}
button.delete{background:#793f4c;margin:0}.small{padding:7px 11px;margin:0;font-size:.85rem;background:#2f3747}
.note{background:#232d40;border-left:3px solid #6279bd;padding:11px;color:#c8d3e6;line-height:1.55;font-size:.9rem}.notice{background:#28364c;border:1px solid #566e9c;border-radius:8px;padding:12px;margin-bottom:15px}
.error{background:#4a2730;border:1px solid #93505f;border-radius:8px;padding:12px;margin-bottom:15px;white-space:pre-line}
.list{list-style:none;margin:0;padding:0}.list li{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:12px 0;border-top:1px solid #303948}
.list .actions{display:flex;gap:8px;flex-shrink:0}.list small{color:#afbdd0}.draft-mark{color:#e7c983;font-size:.8rem;margin-left:6px}
label.check{display:flex;align-items:center;gap:8px;margin-top:16px;font-weight:400}label.check input{width:auto;margin:0}
.editor{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:16px;align-items:start}
.toolbar{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 8px}.toolbar button{margin:0;padding:6px 10px;font-size:.85rem;background:#2f3747}
.toolbar button:hover{background:#3c475c}
.preview{border:1px solid #303948;border-radius:8px;padding:14px 16px;background:#141922;min-height:360px;line-height:1.7;overflow-wrap:anywhere}
.preview h2{font-size:1.15rem;margin:22px 0 8px}.preview p{margin:0 0 12px}.preview ul,.preview ol{margin:0 0 12px;padding-left:22px}
.preview mark{background:#3d4a7a;color:#f2f5ff;border-radius:3px;padding:0 3px}.preview a{color:#aec4ff}
.preview-title{font-size:.8rem;color:#9fadc3;margin:0 0 6px;font-weight:600}
.excerpt{margin:0 0 14px;padding:10px 12px;border:1px dashed #485162;border-radius:8px;background:#141922;color:#c8d3e6;font-size:.9rem;line-height:1.55;min-height:2.6em}
.picker{width:min(560px,92vw);background:#1b202b;color:#eff2f8;border:1px solid #485162;border-radius:10px;padding:18px}
.picker::backdrop{background:#0008}.picker label{margin-top:0}.picker-list{list-style:none;margin:10px 0 0;padding:0;max-height:340px;overflow-y:auto}
.picker-list button{display:flex;justify-content:space-between;gap:10px;width:100%;margin:0;padding:8px 10px;background:transparent;border-radius:6px;text-align:left}
.picker-list button:hover,.picker-list button:focus{background:#2f3747}.picker-list small{color:#9fadc3;flex-shrink:0}
.picker-hint{margin:8px 0 0}.picker .small{margin-top:10px}
small{color:#afbdd0}@media(max-width:900px){.editor,.row{grid-template-columns:1fr}}
`;

const notices = {saved: "Новину збережено.", deleted: "Новину видалено."};
const today = () => new Date().toISOString().slice(0, 10);

/** The page; `draft` is what was entered when saving failed, or a saved item opened for a change. */
export async function renderCatalogNewsEditor(csrfToken, {notice = "", editId = "", draft = null, error = ""} = {}) {
  const news = await loadCatalogNews();
  const targets = await linkTargets();
  if (!draft && editId) draft = news.find(item => item.id === editId) ?? null;
  const item = draft ?? {title: "", date: today(), body: ""};
  if (item.id && !item.slug) item.slug = news.find(entry => entry.id === item.id)?.slug;
  const sorted = news.toSorted((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  const list = sorted.map(entry => `<li><div><strong>${esc(entry.title)}</strong>${entry.draft ? '<span class="draft-mark">чернетка</span>' : ""}<br>
      <small>${esc(entry.date)} · /news/${esc(entry.slug)}/ · ${esc(newsPlainText(entry.body).slice(0, 90))}…</small></div>
      <div class="actions"><a class="button small" href="/catalog-news-editor?edit=${encodeURIComponent(entry.id)}">Змінити</a>
      <form method="post" action="/catalog-news-editor/save"><input type="hidden" name="token" value="${esc(csrfToken)}">
      <input type="hidden" name="delete" value="${esc(entry.id)}"><button class="delete small" type="submit" data-confirm="Видалити новину «${esc(entry.title)}»?">Видалити</button></form></div></li>`).join("");
  return `<!doctype html><html lang="uk"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Новини каталогу · Редакторська панель</title><style>${styles}</style></head><body>
<header><h1>Новини каталогу</h1><nav><a href="/">Редакторська черга</a><a href="/game-editor">Ігри</a><a href="/developer-editor">Розробники</a>
<a href="/news-editor">Новини з Telegram</a><a href="/materials-editor">Матеріали</a></nav></header>
<main>
  ${notices[notice] ? `<div class="notice">${notices[notice]} Сторінка оновиться на сайті після збірки.</div>` : ""}
  ${error ? `<div class="error">${esc(error)}</div>` : ""}
  <section class="card">
    <h2>${item.id ? "Змінити новину" : "Нова новина"}</h2>
    <p class="note">Новини самого каталогу: оголошення, підсумки, цікаві факти. Без зображень. Зберігаються одразу, без черги, у <code>${catalogNewsPath}</code> — закомить файл. Чернетка не показується на сайті, але її текст, як і все в репозиторії, публічний у git.</p>
    <form method="post" action="/catalog-news-editor/save">
      <input type="hidden" name="token" value="${esc(csrfToken)}">
      <input type="hidden" name="id" value="${esc(item.id ?? "")}">
      <div class="row">
        <div><label for="title">Заголовок</label><input id="title" name="title" required maxlength="${catalogNewsTitleLimit}" value="${esc(item.title)}"></div>
        <div><label for="date">Дата</label><input id="date" name="date" type="date" required value="${esc(item.date)}"></div>
      </div>
      ${item.slug ? `<p><small>Адреса: /news/${esc(item.slug)}/ (не змінюється, щоб не ламати посилання)</small></p>` : '<p><small>Адреса складеться із заголовка під час першого збереження.</small></p>'}
      <div class="editor">
        <div>
          <label for="body">Текст</label>
          <div class="toolbar" role="toolbar" aria-label="Розмітка тексту">
            <button type="button" data-wrap="**" title="Жирний: **текст**"><b>Ж</b></button>
            <button type="button" data-wrap="*" title="Курсив: *текст*"><i>К</i></button>
            <button type="button" data-wrap="==" title="Виділення: ==текст==">Виділення</button>
            <button type="button" data-line="## " title="Підзаголовок: ## на початку рядка">Підзаголовок</button>
            <button type="button" data-line="- " title="Список: - на початку рядка">• Список</button>
            <button type="button" data-line="1. " title="Нумерований список: 1. на початку рядка">1. Список</button>
            <button type="button" data-break title="Межа уривка: окремий рядок ---, усе вище — анонс на головній і в списку новин">Межа уривка</button>
            <button type="button" data-pick title="Посилання на сторінку гри чи розробника з пошуком">Гра чи розробник</button>
            <button type="button" data-link title="Посилання: [текст](адреса)">Посилання</button>
          </div>
          <textarea id="body" name="body" required maxlength="${catalogNewsBodyLimit}" data-news-body>${esc(item.body)}</textarea>
          <small>Порожній рядок — новий абзац. « -- » між пробілами стає довгим тире «—». Уривок — вступ до першого підзаголовка чи списку; «Межа уривка» (рядок <code>---</code>) задає його вручну. Посилання — на сторінки сайту (<code>/games/…</code>, <code>/developers/…</code>) або https.</small>
        </div>
        <div><p class="preview-title">Уривок на головній і в списку новин</p><p class="excerpt" data-news-excerpt>${esc(newsExcerpt(item.body))}</p>
          <p class="preview-title">Як виглядатиме</p><div class="preview" data-news-preview>${renderNewsMarkup(item.body)}</div></div>
      </div>
      <label class="check"><input type="checkbox" name="draft" value="1"${item.draft ? " checked" : ""}> Чернетка — не показувати на сайті</label>
      <button type="submit">Зберегти</button>
      ${item.id ? '<a class="button small" href="/catalog-news-editor" style="margin-left:8px">Скасувати</a>' : ""}
    </form>
  </section>
  <section class="card"><h2>Усі новини (${news.length})</h2>${list ? `<ul class="list">${list}</ul>` : '<p><small>Новин ще немає.</small></p>'}</section>
</main>
<dialog class="picker" data-picker aria-label="Посилання на гру чи розробника">
  <form method="dialog" class="picker-form">
    <label for="picker-search">Гра чи розробник</label>
    <input id="picker-search" type="search" autocomplete="off" placeholder="Назва гри, розробника або псевдонім" data-picker-search>
    <ul class="picker-list" data-picker-list></ul>
    <p class="picker-hint"><small>Enter — перший збіг. Виділений у тексті фрагмент стане текстом посилання, інакше — назва.</small></p>
    <button type="submit" class="small" value="cancel">Скасувати</button>
  </form>
</dialog>
<script type="application/json" id="news-link-targets">${jsonForPage(targets)}</script>
<script type="module" src="/catalog-news-editor/ui.js"></script></body></html>`;
}

const field = (form, name) => String(form.get(name) ?? "").replace(/\r\n?/g, "\n").trim();

/** Saves a new item or a change of a saved one (field «id»), or deletes one (field «delete»). */
export async function saveCatalogNews(form) {
  const news = await loadCatalogNews();
  if (form.get("delete")) {
    const next = news.filter(item => item.id !== form.get("delete"));
    if (next.length === news.length) throw problem("Новину не знайдено.", 404);
    await writeCatalogNews(next);
    return {notice: "deleted"};
  }
  const id = field(form, "id");
  const current = id ? news.find(item => item.id === id) : null;
  if (id && !current) throw problem("Новину не знайдено: можливо, її видалено в іншій вкладці.", 404);
  const title = field(form, "title");
  const body = field(form, "body");
  if (!title || !body) throw problem("Потрібні заголовок і текст.");
  if (isRussianText(`${title}\n${newsPlainText(body)}`)) throw problem("Російськомовні тексти не публікуються.");
  const now = new Date().toISOString();
  const item = {
    id: current?.id ?? `news-${randomUUID()}`,
    slug: current?.slug ?? newsSlug(title, news),
    title, date: field(form, "date"), body,
    ...(form.getAll("draft").includes("1") ? {draft: true} : {}),
    createdAt: current?.createdAt ?? now,
    ...(current ? {updatedAt: now} : {}),
  };
  const parsed = catalogNewsItemSchema.safeParse(item);
  if (!parsed.success) {
    const names = {title: "заголовок", date: "дата", body: "текст", slug: "адреса"};
    throw problem(`Перевір: ${[...new Set(parsed.error.issues.map(issue => names[issue.path[0]] ?? issue.path.join(".")))].join(", ")}.`);
  }
  await writeCatalogNews(current ? news.map(entry => entry.id === id ? parsed.data : entry) : [...news, parsed.data]);
  return {notice: "saved", id: parsed.data.id};
}
