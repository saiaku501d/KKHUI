// Descriptions copied from a developer's or game's own resources. Each one is tied to a link of the same
// record, so its platform and source URL come from the link list. Russian texts are kept in the data
// for tracking but never shown on the site. A game's Steam text comes from Steam sync instead.
import {descriptionLanguages, detectLanguage} from "./language-detect.js";
import {platformName, sortLinks} from "../src/lib/platforms.ts";

export const sourceDescriptionLimit = 8000;

const esc = value => String(value ?? "").replace(/[&<>"']/g, ch => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[ch]);

function problem(message, status = 422) {
  return Object.assign(new Error(message), {status});
}

function exactlyOne(form, key) {
  const values = form.getAll(key);
  if (values.length !== 1 || typeof values[0] !== "string") throw problem(`Відсутнє або дубльоване поле «${key}».`);
  return values[0];
}

const steamAppOf = url => {
  const page = URL.parse(url ?? "");
  return page?.origin === "https://store.steampowered.com" ? page.pathname.match(/^\/app\/(\d+)(?:\/|$)/)?.[1] : undefined;
};

/** A game's own Steam page: its description is synced, not entered by hand. */
export function isSyncedSteamLink(link, record) {
  return record?.steam?.appId != null && steamAppOf(link?.url) === String(record.steam.appId);
}

const linkName = link => link.label || platformName(link.platform);

function linkOptions(links, selected, record) {
  const choices = sortLinks(links).filter(link => !isSyncedSteamLink(link, record));
  return `<option value="">— Посилання-джерело —</option>${choices.map(link =>
    `<option value="${esc(link.id)}"${link.id === selected ? " selected" : ""}>${esc(linkName(link))}</option>`).join("")}`;
}

function languageOptions(current) {
  return `<option value=""${current ? "" : " selected"}>— Мова —</option>${Object.entries(descriptionLanguages).map(([code, label]) =>
    `<option value="${esc(code)}"${code === current ? " selected" : ""}>${esc(label)}</option>`).join("")}`;
}

export function descriptionRowHtml(entry, index, links, record, {open = false} = {}) {
  const p = `sourceDescriptions[${index}]`;
  const link = links.find(item => item.id === entry.linkId);
  const summary = [link ? linkName(link) : "Новий опис", descriptionLanguages[entry.language]].filter(Boolean).join(" · ");
  return `<details class="link-row" data-description-row${open ? " open" : ""}>
    <summary><span data-description-summary>${esc(summary)}</span></summary>
    <div class="link-body">
      <div class="grid">
        <div class="field"><label>Джерело<select name="${p}.linkId" required data-description-link>${linkOptions(links, entry.linkId, record)}</select></label>
          <small class="hint">Список береться з посилань вище.</small></div>
        <div class="field"><label>Мова<select name="${p}.language" required data-description-language>${languageOptions(entry.language)}</select></label>
          <small class="hint">Визначається за текстом; можна змінити. Російськомовні описи на сайті не показуються.</small></div>
      </div>
      <div class="field"><label>Текст<textarea name="${p}.text" rows="6" maxlength="${sourceDescriptionLimit}" required data-description-text>${esc(entry.text)}</textarea></label></div>
      <div class="field"><label>Дата, коли текст узято<input name="${p}.observedOn" type="date" required value="${esc(entry.observedOn)}"></label></div>
      <button type="button" class="delete" data-description-remove>Видалити опис</button>
    </div>
  </details>`;
}

export function descriptionsSectionHtml(record, links, kind) {
  const entries = record?.sourceDescriptions ?? [];
  const today = new Date().toISOString().slice(0, 10);
  const note = kind === "game"
    ? "Опис зі сторінки Steam цієї гри підтягує синхронізація, тому її тут немає."
    : "Наприклад, текст «Про нас» зі Steam, itch.io чи Patreon.";
  return `<section class="card"><h3>Описи з джерел</h3>
    <p class="note">Обери посилання, з якого взято текст, і встав його. ${note} Нове посилання спершу додай у списку посилань.</p>
    <div id="source-descriptions-list"${kind === "game" && record?.steam?.appId != null ? ` data-steam-app="${esc(record.steam.appId)}"` : ""}>${entries.map((entry, i) => descriptionRowHtml(entry, i, links, record)).join("")}</div>
    <button class="add-row" type="button" id="add-source-description">+ Додати опис</button>
    <template id="source-description-template">${descriptionRowHtml({linkId: "", language: "", text: "", observedOn: today}, "__INDEX__", links, record, {open: true})}</template>
  </section>`;
}

/** Problems of the stored descriptions of one record: unknown or synced links, repeats. */
export function sourceDescriptionIssues(record, kind) {
  const issues = [];
  const seen = new Set();
  for (const entry of record.sourceDescriptions ?? []) {
    const link = record.links?.find(item => item.id === entry.linkId);
    if (!link) issues.push(`опис посилається на відсутнє посилання «${entry.linkId}»`);
    else if (kind === "game" && isSyncedSteamLink(link, record))
      issues.push("опис зі сторінки Steam цієї гри підтягує синхронізація, вручну його не вносять");
    if (seen.has(entry.linkId)) issues.push(`для посилання «${entry.linkId}» вже є опис`);
    seen.add(entry.linkId);
  }
  return issues;
}

/** Reads description rows; the language is detected when the editor left it empty. */
export function readSourceDescriptions(form, record, kind) {
  const indexes = new Set();
  for (const key of form.keys()) {
    const match = /^sourceDescriptions\[(\d+)\]\.linkId$/.exec(key);
    if (match) indexes.add(Number(match[1]));
  }
  if (indexes.size > 50) throw problem("Забагато описів (максимум 50).");
  const entries = [];
  for (const index of [...indexes].sort((a, b) => a - b)) {
    const p = `sourceDescriptions[${index}]`;
    const linkId = exactlyOne(form, `${p}.linkId`).trim();
    const text = exactlyOne(form, `${p}.text`).replace(/\r\n?/g, "\n").trim();
    const observedOn = exactlyOne(form, `${p}.observedOn`).trim();
    const language = exactlyOne(form, `${p}.language`).trim() || detectLanguage(text);
    if (!linkId) throw problem("Обери посилання-джерело для кожного опису.");
    if (!text || text.length > sourceDescriptionLimit) throw problem(`Текст опису має містити від 1 до ${sourceDescriptionLimit} символів.`);
    if (!Object.hasOwn(descriptionLanguages, language)) throw problem("Обери мову опису.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(observedOn)) throw problem("Вкажи дату, коли текст узято.");
    entries.push({linkId, language, text, observedOn});
  }
  // Same order as the links, so the stored data does not depend on the order of entry.
  const order = sortLinks(record.links ?? []).map(link => link.id);
  entries.sort((a, b) => order.indexOf(a.linkId) - order.indexOf(b.linkId));
  const issues = sourceDescriptionIssues({...record, sourceDescriptions: entries}, kind);
  if (issues.length) throw problem(`Описи з джерел: ${issues.join("; ")}.`);
  return entries;
}

/** Tabs for the public page: only public links, Russian texts left out, in link order. */
export function publicSourceDescriptions(record) {
  const links = sortLinks((record.links ?? []).filter(link => link.public));
  return links.flatMap(link => (record.sourceDescriptions ?? [])
    .filter(entry => entry.linkId === link.id && entry.language !== "ru")
    .map(entry => ({id: link.id, platform: link.platform, label: linkName(link), url: link.url,
      language: entry.language, text: entry.text, observedOn: entry.observedOn})));
}
