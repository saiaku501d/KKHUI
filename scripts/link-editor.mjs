// Shared link rows for the game and developer editors.
// A row is collapsed by default; the platform comes from the shared registry and is detected from the URL,
// the label defaults to the platform name, and roles are derived from the platform.
import {
  isKnownPlatform, linkRoles, platformChoices, platformFromUrl, platformGroupLabels, platformKey, platformName,
} from "../src/lib/platforms.ts";
import {isValidPartialDate} from "./game-dates.mjs";

const esc = value => String(value ?? "").replace(/[&<>"']/g, ch => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[ch]);

const newLinkId = /^link-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function problem(message, status = 422) {
  return Object.assign(new Error(message), {status});
}

function exactlyOne(form, key) {
  const values = form.getAll(key);
  if (values.length !== 1 || typeof values[0] !== "string") throw problem(`Відсутнє або дубльоване поле «${key}».`);
  return values[0];
}

/** Platform list for the browser script: names, groups and hosts for URL detection. */
export function platformsAttribute() {
  return esc(JSON.stringify(platformChoices()));
}

function platformOptions(current) {
  const key = platformKey(current);
  const choices = platformChoices();
  const groups = Object.entries(platformGroupLabels).map(([group, label]) => {
    const items = choices.filter(item => item.group === group);
    return `<optgroup label="${esc(label)}">${items.map(item =>
      `<option value="${esc(item.key)}"${item.key === key ? " selected" : ""}>${esc(item.name)}</option>`).join("")}</optgroup>`;
  }).join("");
  // An old value outside the registry stays selectable until it is changed.
  const legacy = key && !isKnownPlatform(key) ? `<option value="${esc(current)}" selected>${esc(current)}</option>` : "";
  return `<option value=""${key ? "" : " selected"}>— Платформа —</option>${legacy}${groups}`;
}

function shortUrl(url) {
  const page = URL.parse(url ?? "");
  return page ? `${page.hostname.replace(/^www\./, "")}${page.pathname === "/" ? "" : page.pathname}` : "";
}

/**
 * One link row. `attributes` keeps the editor-specific hooks (e.g. `data-link-row`), `removeAttribute` the
 * delete button hook. Games show the «can be obtained here» switch, developers do not.
 */
export function linkRowHtml(link, index, {attributes, removeAttribute, distribution = false, open = false}) {
  const p = `links[${index}]`;
  const name = link.label || (link.platform ? platformName(link.platform) : "");
  const summary = [name || "Нове посилання", shortUrl(link.url)].filter(Boolean).join(" · ");
  return `<details class="link-row" ${attributes} data-link-editor${open ? " open" : ""}>
    <summary><span data-link-summary>${esc(summary)}</span><span class="link-badges"><span class="link-dead">не працює</span><span class="link-hidden" data-link-hidden${link.public ? " hidden" : ""}>приховане</span></span></summary>
    <div class="link-body">
      <input type="hidden" name="${p}.id" data-link-id value="${esc(link.id)}">
      <div class="field"><label>URL (http/https)<input name="${p}.url" type="url" maxlength="1500" required value="${esc(link.url)}" placeholder="https://…" data-link-url></label></div>
      <div class="grid">
        <div class="field"><label>Платформа<select name="${p}.platform" required data-link-platform>${platformOptions(link.platform)}</select></label>
          <small class="hint">Визначається за адресою; можна змінити.</small></div>
        <div class="field"><label>Підпис<input name="${p}.label" maxlength="200" required value="${esc(link.label)}" data-link-label></label>
          <small class="hint">За замовчуванням — назва платформи.</small></div>
      </div>
      ${distribution ? `<label class="check"><input type="checkbox" name="${p}.distribution" value="yes" data-link-distribution${link.roles?.includes("distribution") ? " checked" : ""}> Гру можна отримати або придбати тут</label>` : ""}
      <label class="check"><input type="checkbox" name="${p}.public" value="yes" data-link-public${link.public ? " checked" : ""}> Показувати на сайті</label>
      <label class="check"><input type="checkbox" name="${p}.inactive" value="yes" data-link-inactive${link.inactive ? " checked" : ""}> Не працює</label>
      <div class="grid inactive-fields">
        <div class="field"><label>З якого часу<input name="${p}.inactiveSince" maxlength="10" value="${esc(link.inactive?.since ?? new Date().toISOString().slice(0, 7))}" placeholder="2026-12"></label>
          <small class="hint">Рік, рік-місяць або повна дата.</small></div>
        <div class="field"><label>Що сталося (необов'язково)<input name="${p}.inactiveNote" maxlength="200" value="${esc(link.inactive?.note ?? "")}" placeholder="Акаунт видалено, сайт закрито…"></label></div>
      </div>
      <button type="button" class="delete" ${removeAttribute}>Видалити посилання</button>
    </div>
  </details>`;
}

export const linkEditorStyles = `
.link-row{border:1px solid #384455;background:#151b27;border-radius:10px;margin:8px 0;padding:0}
.link-row>summary{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 13px;cursor:pointer;font-weight:600;font-size:.88rem;overflow-wrap:anywhere}
.link-row[open]>summary{border-bottom:1px solid #2c3647}
.link-hidden{flex:none;font-weight:400;font-size:.75rem;color:#c9b27a;border:1px dashed #8d7a4c;border-radius:5px;padding:1px 6px}
.link-hidden[hidden]{display:none}
/* A link that no longer works: kept, shown apart on the site; its date and note only when marked. */
.link-badges{display:flex;gap:6px;flex:none}
.link-dead{display:none;font-weight:400;font-size:.75rem;color:#e3a3ad;border:1px dashed #8d4c58;border-radius:5px;padding:1px 6px}
.link-row:has([data-link-inactive]:checked) .link-dead{display:inline}
.link-body .inactive-fields{display:none}
.link-row:has([data-link-inactive]:checked) .inactive-fields{display:grid}
.link-body{padding:12px 13px}
.link-body label{display:flex;flex-direction:column;gap:6px}
.link-body label.check{flex-direction:row;align-items:center;gap:8px;margin:6px 0;font-weight:400}
.link-body label.check input{width:auto;margin:0;accent-color:#819bea}
.link-body .delete{margin-top:8px}
`;

/** Reads link rows from the form; platform keys are normalised and roles derived from the platform. */
export function readLinkRows(form, originalLinks, {distribution = false} = {}) {
  const existing = new Set(originalLinks.map(link => link.id));
  const indexes = new Set();
  for (const key of form.keys()) {
    const match = /^links\[(\d+)\]\.id$/.exec(key);
    if (match) indexes.add(Number(match[1]));
  }
  if (indexes.size > 300) throw problem("Забагато посилань (максимум 300).");
  const links = [];
  for (const index of [...indexes].sort((a, b) => a - b)) {
    const p = `links[${index}]`;
    const id = exactlyOne(form, `${p}.id`).trim();
    if (!existing.has(id) && !newLinkId.test(id)) throw problem(`Некоректний новий ID посилання: ${id}`);
    const url = exactlyOne(form, `${p}.url`).trim();
    const chosen = exactlyOne(form, `${p}.platform`).trim();
    const platform = platformKey(chosen || platformFromUrl(url) || "");
    if (!platform) throw problem(`Обери платформу для посилання ${url || id}.`);
    const label = exactlyOne(form, `${p}.label`).trim() || platformName(platform);
    const flags = name => {
      const values = form.getAll(`${p}.${name}`);
      if (values.length > 1 || values.some(value => value !== "yes")) throw problem(`Некоректний прапорець посилання ${id}.`);
      return values.length === 1;
    };
    // A link that no longer works keeps its address: since when, and optionally what happened.
    let inactive;
    if (flags("inactive")) {
      const since = (form.get(`${p}.inactiveSince`) ?? "").toString().trim();
      const note = (form.get(`${p}.inactiveNote`) ?? "").toString().trim();
      if (!isValidPartialDate(since)) throw problem(`Посилання ${url || id}: з якого часу не працює — рік, рік-місяць або повна дата.`);
      if (note.length > 200) throw problem(`Посилання ${url || id}: примітка — до 200 символів.`);
      inactive = {since, ...(note ? {note} : {})};
    }
    links.push({
      id, platform, label, url,
      roles: linkRoles(platform, distribution ? flags("distribution") : undefined),
      public: flags("public"),
      ...(inactive ? {inactive} : {}),
    });
  }
  if (new Set(links.map(link => link.id)).size !== links.length) throw problem("Повторювані ID посилань.");
  return links;
}
