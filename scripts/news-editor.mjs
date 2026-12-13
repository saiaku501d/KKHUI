// Local panel page for hand-picked Telegram news: paste a post address, take its text, add a title, save.
import {randomUUID} from "node:crypto";
import {readFile, rename, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {detectLanguage} from "./language-detect.js";
import {
  allowedChannels, fetchTelegramPost, manualNewsKinds, manualNewsPath, manualNewsSchema, manualNewsTextLimit, parseTelegramPost,
  telegramChannelOf,
} from "./telegram-news.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const at = path => join(root, path);
const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"})[char]);
const problem = (message, status = 422) => Object.assign(new Error(message), {status});
const languages = {uk: "Українська", en: "Англійська", other: "Інша"};

async function loadState() {
  const [games, developers, participation, news] = await Promise.all(
    ["src/data/games.json", "src/data/developers.json", "src/data/participation.json", manualNewsPath]
      .map(path => readFile(at(path), "utf8").then(JSON.parse, error => error.code === "ENOENT" && path === manualNewsPath ? [] : Promise.reject(error))));
  return {games, developers, participation, news: manualNewsSchema.parse(news)};
}

const styles = `
:root{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;color-scheme:dark;background:#0e1119;color:#eff2f8}
*{box-sizing:border-box}body{margin:0}a{color:#aabcf8}header{background:#151a24;padding:22px 25px;border-bottom:1px solid #303948}
header nav{display:flex;gap:14px;flex-wrap:wrap}header h1{font-size:1.5rem;margin:0 0 12px}main{max-width:900px;margin:25px auto;padding:0 20px}
.card{background:#1b202b;border:1px solid #303948;border-radius:10px;padding:20px;margin-bottom:16px}h2{font-size:1.15rem;margin:0 0 10px}
label{display:block;margin:12px 0 6px;font-weight:600;font-size:.9rem}input,select,textarea{width:100%;padding:10px;background:#101722;border:1px solid #485162;border-radius:7px;color:#eff2f8;font:inherit}
textarea{min-height:200px;resize:vertical}.row{display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px}
button{border:0;background:#566fb9;border-radius:7px;color:#fff;padding:10px 14px;cursor:pointer;margin-top:15px;font:inherit}button.delete{background:#793f4c;margin:0}
.note{background:#232d40;border-left:3px solid #6279bd;padding:11px;color:#c8d3e6;line-height:1.5}.notice{background:#28364c;border:1px solid #566e9c;border-radius:8px;padding:12px;margin-bottom:15px}
.error{background:#4a2730;border:1px solid #93505f;border-radius:8px;padding:12px;margin-bottom:15px;white-space:pre-line}
.list{list-style:none;margin:0;padding:0}.list li{display:flex;justify-content:space-between;gap:12px;padding:12px 0;border-top:1px solid #303948}
small{color:#afbdd0}@media(max-width:700px){.row{grid-template-columns:1fr}}
`;

const gameName = game => game.title || game.originalTitle || game.id;
const options = (entries, selected) => entries.map(([value, label]) =>
  `<option value="${esc(value)}"${value === selected ? " selected" : ""}>${esc(label)}</option>`).join("");

/** The page; `draft` is the post read by «Підтягнути текст», ready to be titled and saved. */
export async function renderNewsEditor(csrfToken, {notice = "", gameId = "", url = "", draft = null, error = ""} = {}) {
  const {games, news} = await loadState();
  const gameChoices = [["", "— Обери гру —"], ...games.map(game => [game.id, gameName(game)])];
  const selectedGame = draft?.gameId ?? gameId;
  const shown = news.filter(item => !selectedGame || item.gameId === selectedGame).sort((a, b) => b.date.localeCompare(a.date));
  const names = new Map(games.map(game => [game.id, gameName(game)]));
  const token = `<input type="hidden" name="token" value="${esc(csrfToken)}">`;
  return `<!doctype html><html lang="uk"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Новини з Telegram · Локальна панель</title><style>${styles}</style></head><body>
  <header><h1>Новини з Telegram</h1><nav><a href="/">Черга</a><a href="/game-editor">Ігри</a><a href="/developer-editor">Розробники</a><a href="/news-editor">Новини</a><a href="/materials-editor">Матеріали</a></nav></header>
  <main>
  ${notice ? `<div class="notice">${esc({saved: "Новину збережено.", deleted: "Новину видалено."}[notice] ?? notice)}</div>` : ""}
  ${error ? `<div class="error">${esc(error)}</div>` : ""}
  <p class="note">Допис добирається вручну: канал має бути серед посилань гри, її розробників, людей з внеском у гру або учасників її команд. Текст підтягується з публічної сторінки допису; заголовок пишеш ти. Текст можна виправити або скоротити.</p>
  <section class="card"><h2>1. Допис</h2>
    <form method="post" action="/news-editor/fetch">${token}
      <label>Гра</label><select name="gameId" required>${options(gameChoices, selectedGame)}</select>
      <label>Посилання на допис</label><input name="url" type="url" required placeholder="https://t.me/канал/123" value="${esc(draft?.url ?? url)}">
      <button type="submit">Підтягнути текст</button>
    </form>
  </section>
  ${draft ? `<section class="card"><h2>2. Новина</h2>
    <form method="post" action="/news-editor/save">${token}
      <input type="hidden" name="gameId" value="${esc(draft.gameId)}"><input type="hidden" name="url" value="${esc(draft.url)}">
      <p><small>${esc(names.get(draft.gameId) ?? draft.gameId)} · <a href="${esc(draft.url)}" target="_blank" rel="noopener noreferrer">${esc(draft.url)}</a></small></p>
      <label>Заголовок</label><input name="title" maxlength="200" required value="${esc(draft.title ?? "")}" placeholder="Наприклад: Оновлення 0.8 — нова гілка сюжету">
      <label>Текст (до ${manualNewsTextLimit} символів; на сторінці гри — початок)</label><textarea name="text" maxlength="${manualNewsTextLimit}">${esc(draft.text)}</textarea>
      <div class="row">
        <div><label>Дата допису</label><input name="date" type="date" required value="${esc(draft.date ?? "")}"></div>
        <div><label>Категорія</label><select name="kind">${options([["", "Новина"], ...Object.entries(manualNewsKinds)], draft.kind ?? "")}</select></div>
        <div><label>Мова</label><select name="language">${options(Object.entries(languages), draft.language)}</select></div>
      </div>
      <button type="submit">Зберегти новину</button>
    </form></section>` : ""}
  <section class="card"><h2>Збережені новини${selectedGame ? ` гри ${esc(names.get(selectedGame) ?? selectedGame)}` : ""} (${shown.length})</h2>
    <ul class="list">${shown.map(item => `<li><div><strong>${esc(item.title)}</strong><br>
      <small>${esc(item.date)} · ${esc(names.get(item.gameId) ?? item.gameId)}${item.kind ? ` · ${esc(manualNewsKinds[item.kind])}` : ""} · <a href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">допис</a></small></div>
      <form method="post" action="/news-editor/save">${token}<input type="hidden" name="delete" value="${esc(item.id)}"><button class="delete" type="submit">Видалити</button></form></li>`).join("") || "<li>Новин ще немає.</li>"}</ul>
  </section></main></body></html>`;
}

/** Checks the game and the post address: the channel must be one of the game's or its developers' links. */
async function checkPost(form) {
  const {games, developers, participation, news} = await loadState();
  const game = games.find(item => item.id === form.get("gameId"));
  if (!game) throw problem("Обери гру.");
  const post = parseTelegramPost(form.get("url"));
  if (!post) throw problem("Посилання має бути на допис: https://t.me/<канал>/<номер>.");
  const channels = allowedChannels(game, developers, participation);
  if (!channels.has(post.channel.toLowerCase())) {
    throw problem(`Каналу @${post.channel} немає серед посилань гри, її розробників і учасників${channels.size ? ` (є: ${[...channels].map(name => `@${name}`).join(", ")})` : ""}. Спершу додай його в посилання.`);
  }
  return {game, post, news};
}

/** «Підтягнути текст»: reads the post; when Telegram gives no text, the editor can paste it by hand. */
export async function fetchNewsDraft(form, fetcher = fetch) {
  const {game, post, news} = await checkPost(form);
  if (news.some(item => item.url === post.url)) throw problem("Цей допис уже збережено.");
  let read = {text: "", date: null};
  let error = "";
  try {
    read = await fetchTelegramPost(post, fetcher);
    if (!read.text) error = "Telegram не віддав тексту допису (можливо, у ньому лише зображення або канал закритий). Встав текст вручну.";
  } catch (cause) {
    error = `Не вдалося прочитати допис: ${cause.message} Встав текст вручну.`;
  }
  const text = read.text.slice(0, manualNewsTextLimit);
  const detected = detectLanguage(text);
  return {draft: {gameId: game.id, url: post.url, text, date: read.date, language: ["uk", "en"].includes(detected) ? detected : "other"}, error};
}

async function writeNews(news) {
  const path = at(manualNewsPath);
  const tmp = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(tmp, JSON.stringify(manualNewsSchema.parse(news), null, 2) + "\n", {flag: "wx"});
    await rename(tmp, path);
  } finally { await rm(tmp, {force: true}); }
}

/** Saves a titled post, or deletes one (field «delete»). */
export async function saveNews(form) {
  if (form.get("delete")) {
    const {news} = await loadState();
    const next = news.filter(item => item.id !== form.get("delete"));
    if (next.length === news.length) throw problem("Новину не знайдено.", 404);
    await writeNews(next);
    return {notice: "deleted"};
  }
  const {game, post, news} = await checkPost(form);
  if (news.some(item => item.url === post.url)) throw problem("Цей допис уже збережено.");
  const text = String(form.get("text") ?? "").replace(/\r\n?/g, "\n").trim();
  if (detectLanguage(text) === "ru") throw problem("Російськомовні тексти на сайті не публікуються.");
  const kind = String(form.get("kind") ?? "");
  const item = {
    id: `news-${randomUUID()}`, gameId: game.id, source: "telegram", url: post.url,
    date: String(form.get("date") ?? ""), title: String(form.get("title") ?? "").trim(), text,
    ...(kind ? {kind} : {}), language: String(form.get("language") ?? "other"), addedAt: new Date().toISOString(),
  };
  const parsed = manualNewsSchema.safeParse([item]);
  if (!parsed.success) throw problem(parsed.error.issues.map(issue => issue.message).join("\n"));
  await writeNews([...news, item]);
  return {notice: "saved", gameId: game.id};
}

export {telegramChannelOf};
