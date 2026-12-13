import {createHash, randomUUID} from "node:crypto";
import {copyFile, mkdir, readFile, rename, rm, writeFile} from "node:fs/promises";
import {basename} from "node:path";
import {fileURLToPath} from "node:url";
import {z} from "zod";
import {
  claimAssessments, claimPolarities, defaultClaimPoints, duplicatesSyncedLanguage, polarityOf, standardRule, standardsIssues,
  syncedLanguageSourceMessage, warningClaimSchemaFor, warningStandardSchema,
} from "./warning-claims-core.mjs";
import {localizationConflicts, localizationLanguages, localizationReviewRows} from "./localization-review.mjs";

const claimsFile = fileURLToPath(new URL("../src/data/warning-claims.json", import.meta.url));
const standardsFile = fileURLToPath(new URL("../src/data/warning-standards.json", import.meta.url));
const backups = new URL("../data/backups/manual/", import.meta.url);
const states = {pending: "На перевірці", confirmed: "Підтверджено", rejected: "Відхилено"};
const polarities = claimPolarities;
const signedPoints = (assessment, points) => points === 0 || polarityOf(assessment) === "neutral" ? "0" : `${polarityOf(assessment) === "positive" ? "+" : "−"}${points}`;
const unprovenLabel = "Без доказів";
const esc = value => String(value ?? "").replace(/[&<>"']/g, ch => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[ch]);
const fingerprint = claim => createHash("sha256").update(JSON.stringify(claim)).digest("hex");
const readData = name => readFile(new URL(`../src/data/${name}.json`, import.meta.url), "utf8");
const hidden = (name, value) => `<input type="hidden" name="${name}" value="${esc(value)}">`;
const option = (value, label, current, search) =>
  `<option value="${esc(value)}"${value === current ? " selected" : ""}${search ? ` data-search="${esc(search)}"` : ""}>${esc(label)}</option>`;
const pageHref = (target, claim) => `/warning-claims?${new URLSearchParams({target, ...(claim ? {claim} : {})})}`;
const standardsHref = id => `/warning-standards${id ? `?standard=${encodeURIComponent(id)}` : ""}`;

async function loadStandards() {
  const raw = await readFile(standardsFile, "utf8");
  const standards = z.array(warningStandardSchema).parse(JSON.parse(raw));
  const issues = standardsIssues(standards);
  if (issues.length) throw problem(issues.join("\n"));
  return {raw, standards};
}

async function load() {
  const [raw, gamesText, developersText, {standards}] = await Promise.all([
    readFile(claimsFile, "utf8"), readData("games"), readData("developers"), loadStandards(),
  ]);
  const games = JSON.parse(gamesText);
  const targets = [
    ...games.map(game => ({
      kind: "game", subjectId: game.id, value: `game:${game.id}`,
      label: game.title?.trim() || game.originalTitle?.trim() || game.id,
      search: game.originalTitle,
    })),
    ...JSON.parse(developersText).map(developer => ({
      kind: "developer", subjectId: developer.id, value: `developer:${developer.id}`, label: developer.name,
      search: developer.aliases?.map(alias => alias.name).join(" "),
    })),
  ];
  const claimSchema = warningClaimSchemaFor(standards);
  return {raw, claims: z.array(claimSchema).parse(JSON.parse(raw)), games, targets, standards, claimSchema};
}

async function loadLocalizationReview() {
  const [catalog, evidence, steamText] = await Promise.all([
    load(), readData("evidence"), readFile(new URL("../data/derived/steam-facts.json", import.meta.url), "utf8"),
  ]);
  const {games, claims, standards} = catalog;
  const steam = JSON.parse(steamText).entries;
  const evidenceItems = JSON.parse(evidence);
  const rows = localizationReviewRows(games, claims, standards, steam, evidenceItems);
  return {...catalog, rows, conflicts: localizationConflicts(games, claims, steam, evidenceItems)};
}

function problem(message, status = 422) {
  return Object.assign(new Error(message), {status});
}

function formValue(form, key) {
  const values = form.getAll(key);
  if (values.length !== 1) throw problem(`Поле «${key}» має бути передане один раз.`);
  return values[0];
}

function assessmentOptions(assessment) {
  return Object.entries(claimAssessments).map(([id,label]) => option(id, label, assessment)).join("");
}

function groupedList(items, assessmentOf, render) {
  return Object.entries(polarities).map(([polarity, label]) => {
    const group = items.filter(item => polarityOf(assessmentOf(item)) === polarity);
    if (!group.length) return "";
    return `<section data-polarity="${polarity}"><h3 class="group-title">${label} (${group.length})</h3>${group.map(render).join("")}</section>`;
  }).join("");
}

/** A visitor's claim from the queue link: only well-formed values, cut to the form's limits. */
function claimPrefill(params) {
  const text = (name, max) => (params.get(name) ?? "").slice(0, max);
  const sourceUrl = text("sourceUrl", 1800);
  const observedOn = text("observedOn", 10);
  return {
    sourceUrl: /^https:\/\//.test(sourceUrl) ? sourceUrl : "",
    description: text("description", 2000),
    observedOn: /^\d{4}-\d{2}-\d{2}$/.test(observedOn) ? observedOn : "",
  };
}

/**
 * The fields of a claim. `prefill` — what a visitor's claim says (from the review queue): its source, text and date,
 * for a new claim only; the editor checks and saves it as any other.
 */
function fieldsForm(target, claim, token, standards, preferredReason, prefill = {}) {
  const reasons = standards.filter(item => !standardRule(item.id)?.kind || standardRule(item.id).kind === target.kind);
  const currentReason = claim?.reason ?? (reasons.some(item => item.id === preferredReason) ? preferredReason : "");
  const currentPoints = claim?.reason === "other" ? claim.points ?? defaultClaimPoints[claim.assessment] : "";
  const groups = Object.entries(polarities).map(([polarity,label]) => {
    const choices = reasons.filter(item => polarityOf(item.assessment) === polarity);
    if (!choices.length) return "";
    return `<optgroup label="${label}">${choices.map(item =>
      option(item.id, `${item.label} (${signedPoints(item.assessment, item.points)})`, currentReason)).join("")}</optgroup>`;
  }).join("");
  return `<form method="post" action="/warning-claims/save" class="claim-form" data-claim-fields>
    ${hidden("token", token)}${hidden("target", target.value)}
    ${hidden("action", claim ? "update" : "create")}
    ${hidden("claim", claim?.id ?? "")}${hidden("version", claim ? fingerprint(claim) : "")}
    <label>Твердження <select name="reason" required>${option("", "Обери стандартне або власне", currentReason)}
      ${groups}
      ${option("other", "Власне твердження", currentReason)}</select></label>
    <details data-custom-fields${currentReason === "other" ? " open" : ""}><summary>Поля для власного твердження</summary>
      <label>Тип <select name="assessment">${assessmentOptions(claim?.assessment ?? "warning")}</select></label>
      <label>Бали <input name="points" type="number" min="0" step="1" value="${esc(currentPoints)}"></label>
      <small>Порожнє поле дає 1 бал, а для серйозного застереження — 5.</small>
    </details>
    <label>Короткий підпис <input name="summary" maxlength="180" value="${esc(claim?.summary)}">
      <small>Для стандартного твердження можна залишити поле порожнім. Тоді використовується назва зі списку.</small></label>
    <label>Пояснення <textarea name="description" maxlength="2000" required>${esc(claim?.description ?? prefill.description)}</textarea></label>
    <label class="checkbox"><input type="checkbox" name="unproven" value="1"${claim?.unproven ? " checked" : ""}> ${unprovenLabel}
      <small>Твердження показується на сайті з позначкою «${unprovenLabel}» і дає 0 балів. Зніми позначку, коли знайдеш доказ.</small></label>
    <label>Посилання на джерело <input name="sourceUrl" type="url" maxlength="1800" required value="${esc(claim?.sourceUrl ?? prefill.sourceUrl)}"></label>
    <label>Дата спостереження <input name="observedOn" type="date" required value="${esc(claim?.observedOn ?? prefill.observedOn)}"></label>
    <button type="submit">${claim ? "Зберегти зміни" : "Створити твердження"}</button>
  </form>`;
}

function reviewForm(target, claim, token) {
  return `<form method="post" action="/warning-claims/save" class="claim-form">
    ${hidden("token", token)}${hidden("target", target.value)}
    ${hidden("claim", claim.id)}${hidden("version", fingerprint(claim))}
    <label>Примітка до рішення <input name="note" maxlength="500"></label>
    <div class="buttons">
      <button name="action" value="confirm">Підтвердити</button>
      <button name="action" value="reject" class="secondary">Відхилити</button>
    </div>
  </form>`;
}

export async function renderWarningClaims(url, token, styles) {
  const {claims, targets, standards} = await load();
  const target = targets.find(item => item.value === url.searchParams.get("target"));
  const requestedId = url.searchParams.get("claim");
  const selected = target && claims.find(item => item.id === requestedId && item.kind === target.kind && item.subjectId === target.subjectId);
  const notice = url.searchParams.get("saved") === "1" ? "Зміни збережено." : "";
  const targetByKey = new Map(targets.map(item => [item.value,item]));
  const standardById = new Map(standards.map(item => [item.id, item]));
  const assessmentOf = claim => standardById.get(claim.reason)?.assessment ?? claim.assessment;
  const pointsOf = claim => claim.unproven ? `0 · ${unprovenLabel.toLowerCase()}` : signedPoints(assessmentOf(claim),
    standardById.get(claim.reason)?.points ?? claim.points ?? defaultClaimPoints[claim.assessment]);
  const scoped = target ? claims.filter(item => item.kind === target.kind && item.subjectId === target.subjectId) : claims;
  const list = groupedList(scoped, assessmentOf, claim => {
    const key = `${claim.kind}:${claim.subjectId}`;
    const summary = claim.summary ?? standardById.get(claim.reason)?.label;
    return `<a class="item${claim.id === selected?.id ? " selected" : ""}"${claim.id === selected?.id ? ' aria-current="page"' : ""} href="${esc(pageHref(key,claim.id))}">
      <div class="claim-label"><strong>${esc(summary)}</strong><span>${pointsOf(claim)}</span></div>
      <div class="mini">${esc(targetByKey.get(key)?.label ?? claim.subjectId)} · ${states[claim.status]}</div>
    </a>`;
  });
  const groups = [["game","Ігри"],["developer","Розробники"]].map(([kind,label]) =>
    `<optgroup label="${label}">${targets.filter(item => item.kind === kind)
      .sort((a,b) => a.label.localeCompare(b.label,"uk"))
      .map(item => option(item.value,item.label,target?.value,item.search)).join("")}</optgroup>`).join("");
  const detail = !target ? "<p>Обери гру або розробника, щоб додати твердження.</p>"
    : `<p class="muted">${esc(target.label)}</p>
      ${selected ? `<p class="claim-state" data-polarity="${polarityOf(assessmentOf(selected))}"><strong>${pointsOf(selected)} б.</strong> · ${states[selected.status]} · ${selected.origin === "automatic" ? "Автоматично зібрано" : "Внесено вручну"}</p>
        <p><a href="${esc(selected.sourceUrl)}" target="_blank" rel="noopener noreferrer">Відкрити джерело</a></p>
        ${selected.review ? `<p class="muted">${selected.review.by === "editor" ? "Рішення редактора" : "Перевірений факт"}
          · <time datetime="${esc(selected.review.at)}">${esc(selected.review.at.slice(0,10))}</time>
          ${selected.review.note ? ` — ${esc(selected.review.note)}` : ""}</p>` : ""}
        ${reviewForm(target,selected,token)}` : ""}
      ${fieldsForm(target,selected,token,standards,url.searchParams.get("reason"),claimPrefill(url.searchParams))}`;
  return frame("Твердження", `<section class="panel"><h2 class="panel-title">Записи (${scoped.length})</h2>
    <form method="get" action="/warning-claims" class="filters target-picker" data-target-picker>
      <label hidden>Пошук гри або розробника <input type="search" data-target-search placeholder="Назва або псевдонім" autocomplete="off"></label>
      <label>Гра або розробник <select name="target">${option("", "Усі записи",target?.value ?? "")}${groups}</select></label>
      <button type="submit">Відкрити</button>
      <p class="mini" role="status" data-search-empty hidden>Збігів немає.</p>
    </form>
    <div class="list">${list || '<p class="empty">Тверджень поки немає.</p>'}</div></section>
    <section class="panel"><div class="panel-title claim-toolbar">
      <h2>${selected ? "Редагування твердження" : target ? "Нове твердження" : "Твердження"}</h2>
      ${selected ? `<a class="button" href="${esc(pageHref(target.value))}">+ Нове твердження</a>` : ""}
    </div>
    <div class="details">${notice ? `<p role="status">${notice}</p>` : ""}${detail}</div></section>`, styles);
}

function frame(title, content, styles) {
  return `<!doctype html><html lang="uk"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>${title} · Редакторська панель</title><style>${styles}
    .claim-form{display:grid;gap:12px;margin:14px 0}.claim-form label{display:grid;gap:5px}
    .claim-form button{justify-self:start}.claim-form label.checkbox{display:block}.claim-form label.checkbox input{width:auto}
    .claim-form label.checkbox small{display:block;margin-top:4px}.claim-form details label{margin-top:8px}
    .target-picker{grid-template-columns:1fr}.target-picker label:not([hidden]){display:grid;gap:5px}
    .target-picker p{margin:0}.claim-toolbar,.claim-label{display:flex;align-items:baseline;justify-content:space-between;gap:12px}
    .claim-toolbar{flex-wrap:wrap}.claim-toolbar h2{font:inherit;margin:0}.claim-toolbar .button{font-size:.88rem;text-decoration:none}
    [data-polarity="positive"]{--tone:#a1e5be;--surface:#263d35}
    [data-polarity="negative"]{--tone:#ffc2aa;--surface:#412f33}
    .group-title{font-size:.86rem;margin:0;padding:8px 18px;background:var(--surface);color:var(--tone)}
    .claim-label span,.claim-state strong{color:var(--tone);font-weight:700;white-space:nowrap}
    .localization-panel{grid-column:1/-1}.language-table{overflow:auto}.language-table th,.language-table td{vertical-align:middle}
    .language-table input[type="checkbox"]{width:auto}.language-table select{min-width:130px}
    .language-links{display:flex;flex-wrap:wrap;gap:7px}.language-actions{display:flex;flex-wrap:wrap;align-items:end;gap:12px;margin-top:16px}
    .language-nav{display:flex;flex-wrap:wrap;gap:8px}.language-nav a{padding:7px 11px;border:1px solid #485162;border-radius:7px}
    .language-nav a[aria-current="page"]{background:#314673;color:white;text-decoration:none}
    .conflicts{margin:16px 0;padding:12px 14px;border:1px solid #8a642d;border-radius:8px}.conflicts h3{margin:0 0 6px}
    </style><script src="/warning-claims/ui.js" defer></script></head><body><header><h1>${title}</h1><p><a href="/">Редакторська черга</a> · <a href="/game-editor">Ігри</a> ·
    <a href="/developer-editor">Розробники</a> · <a href="/warning-claims">Твердження</a> · <a href="/localization-review">Перевірка мов</a> · <a href="/warning-standards">Налаштування тверджень</a></p></header>
    <main>${content}</main></body></html>`;
}

const localizationReviewPath = "/localization-review";
const localizationReviewHref = (language, saved) => `${localizationReviewPath}?${new URLSearchParams({
  lang:language, ...(saved ? {saved:String(saved)} : {}),
})}`;
const localizationCanConfirm = row => row.sources.length > 0 && !row.existing;
const localToday = () => new Intl.DateTimeFormat("sv-SE", {year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());

const steamStates = {listed: "зазначено", not_listed: "не зазначено"};
const steamNote = row => !row.hasSteam ? ""
  : row.steam ? `<p class="mini">Steam: <a href="${esc(row.steam.sourceUrl)}" target="_blank" rel="noopener noreferrer">${esc(steamStates[row.steam.state] ?? row.steam.state)}</a>
      · <time datetime="${esc(row.steam.checkedAt)}">${esc(row.steam.checkedAt.slice(0,10))}</time></p>`
  : '<p class="mini">Steam: даних синхронізації немає. Запусти <code>npm run sync:steam:catalog</code>.</p>';

function conflictsSection(conflicts) {
  if (!conflicts.length) return "";
  const rows = conflicts.map(item => `<tr>
      <td><a href="/game-editor?id=${encodeURIComponent(item.gameId)}">${esc(item.title)}</a></td>
      <td><a href="${esc(item.claim.sourceUrl)}" target="_blank" rel="noopener noreferrer">Джерело</a>
        · <time datetime="${esc(item.claim.review.at)}">${esc(item.claim.review.at.slice(0,10))}</time></td>
      <td><a href="${esc(item.steam.sourceUrl)}" target="_blank" rel="noopener noreferrer">${esc(steamStates[item.steam.state] ?? item.steam.state)}</a>
        · <time datetime="${esc(item.steam.checkedAt)}">${esc(item.steam.checkedAt.slice(0,10))}</time></td>
      <td><a href="${esc(pageHref(`game:${item.gameId}`, item.claim.id))}">Відкрити твердження</a></td>
    </tr>`).join("");
  return `<section class="conflicts" aria-labelledby="language-conflicts">
    <h3 id="language-conflicts">Суперечності зі Steam (${conflicts.length})</h3>
    <p>Новіші дані Steam не підтверджують мову з ручного твердження. Відкрий твердження й відхили його, якщо правий Steam,
      або підтверди повторно, щоб залишити.</p>
    <div class="language-table"><table class="changes"><thead><tr><th scope="col">Гра</th><th scope="col">Ручне твердження</th>
      <th scope="col">Steam</th><th scope="col">Дія</th></tr></thead><tbody>${rows}</tbody></table></div>
  </section>`;
}

export async function renderLocalizationReview(url, token, styles) {
  const {rows: reviewRows, conflicts: allConflicts} = await loadLocalizationReview();
  const requested = url.searchParams.get("lang");
  const language = Object.hasOwn(localizationLanguages, requested) ? requested : "uk";
  const rows = reviewRows.filter(row => row.code === language);
  const conflicts = allConflicts.filter(item => item.code === language);
  const navigation = Object.entries(localizationLanguages).map(([code,label]) => {
    const count = reviewRows.filter(row => row.code === code).length + allConflicts.filter(item => item.code === code).length;
    return `<a href="${esc(localizationReviewHref(code))}"${code === language ? ' aria-current="page"' : ""}>${label} (${count})</a>`;
  }).join("");
  const entries = rows.map(row => {
    const target = `game:${row.gameId}`;
    const details = row.existing ? pageHref(target, row.existing.id)
      : `/warning-claims?${new URLSearchParams({target, reason:row.reason})}`;
    const name = `${row.title} · ${localizationLanguages[language]}`;
    const sourceLinks = row.sources.map(({url,label}) =>
      `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${label}</a>`).join("");
    const choice = localizationCanConfirm(row) && row.sources.length > 1
      ? `<select name="${esc(`source:${row.key}`)}" aria-label="${esc(`Джерело · ${name}`)}">
        ${option("", "Обери джерело", "")}${row.sources.map(({url,label}) => option(url,label)).join("")}</select>`
      : "";
    return `<tr>
      <td>${localizationCanConfirm(row) ? `<input name="entry" type="checkbox" value="${esc(row.key)}" aria-label="${esc(name)}">` : ""}</td>
      <td><a href="/game-editor?id=${encodeURIComponent(row.gameId)}">${esc(row.title)}</a></td>
      ${language === "ru" ? `<td>${row.countsForScore ? "Враховується" : "Без бала"}</td>` : ""}
      <td><div class="language-links">${sourceLinks || "Без сторінки itch.io"}</div>${choice}${steamNote(row)}</td>
      <td><a href="${esc(details)}">${row.existing ? states[row.existing.status] : "Окреме твердження"}</a></td>
    </tr>`;
  }).join("");
  const canConfirm = rows.filter(localizationCanConfirm).length;
  const gameCount = new Set(rows.map(row => row.gameId)).size;
  const saved = Number(url.searchParams.get("saved"));
  const today = localToday();
  return frame("Перевірка мов", `<section class="panel localization-panel">
    <h2 class="panel-title">Без підтвердження · Ігор — ${gameCount} · Позначок — ${rows.length}</h2>
    <div class="details">
      <nav class="language-nav" aria-label="Мова для перевірки">${navigation}</nav>
      ${Number.isSafeInteger(saved) && saved > 0 ? `<p role="status" class="notice">Позначок підтверджено — ${saved}.</p>` : ""}
      ${language === "ru" ? "<p>Застереження за російську локалізацію враховується для ігор, що вийшли після 24.02.2022 або ще не вийшли (анонс, розробка, ранній доступ).</p>" : ""}
      ${conflictsSection(conflicts)}
      ${entries ? `<p>Відкрий сторінку магазину й відміть мови, які там зазначено. Якщо є кілька магазинів, вибери джерело.
          Мови зі Steam підтверджує синхронізація; для іншого джерела (сайт, Patreon, сама гра) відкрий окреме твердження.</p>
        <form method="post" action="${localizationReviewPath}/confirm">
          ${hidden("token",token)}${hidden("lang",language)}${hidden("version",fingerprint(rows))}
          <div class="language-table"><table class="changes"><thead><tr><th scope="col">Вибір</th><th scope="col">Гра</th>
            ${language === "ru" ? '<th scope="col">У підрахунку</th>' : ""}<th scope="col">Джерело</th><th scope="col">Твердження</th></tr></thead>
            <tbody>${entries}</tbody></table></div>
          ${canConfirm ? `<div class="language-actions">
            <label>Дата перевірки <input type="date" name="observedOn" value="${today}" max="${today}" required></label>
            <button type="submit">Підтвердити вибрані</button>
          </div>` : ""}
        </form>` : "<p>Усі позначки «Є» для цієї мови підтверджено.</p>"}
    </div></section>`, styles);
}

export async function confirmLocalizations(form) {
  const language = formValue(form,"lang");
  if (!Object.hasOwn(localizationLanguages, language)) throw problem("Невідома мова.");
  const {raw, claims, claimSchema, standards, rows:reviewRows} = await loadLocalizationReview();
  const rows = reviewRows.filter(row => row.code === language);
  if (formValue(form,"version") !== fingerprint(rows))
    throw problem("Черга змінилася. Онови сторінку й перевір вибрані записи.", 409);
  const keys = form.getAll("entry");
  if (!keys.length || new Set(keys).size !== keys.length) throw problem("Вибери мовні позначки для підтвердження.");
  const observedOn = formValue(form,"observedOn");
  if (observedOn > localToday()) throw problem("Дата перевірки має бути сьогоднішньою або ранішою.");
  const at = new Date().toISOString();
  const byKey = new Map(rows.filter(localizationCanConfirm).map(row => [row.key,row]));
  const added = keys.map(key => {
    const row = byKey.get(key);
    if (!row) throw problem("Запис недоступний для пакетного підтвердження.", 409);
    const sourceUrl = row.sources.length === 1 ? row.sources[0].url : formValue(form,`source:${key}`);
    const source = row.sources.find(item => item.url === sourceUrl);
    if (!source) throw problem(`Обери джерело для «${row.title}».`);
    const standard = standards.find(item => item.id === row.reason);
    return parse(claimSchema, {
      id: randomUUID(), kind: "game", subjectId: row.gameId, reason: row.reason, assessment: standard.assessment,
      description: `Мова зазначена на сторінці гри в ${source.label}.`,
      sourceUrl: source.url, observedOn, origin: "manual", status: "confirmed",
      review: {by:"editor", at, note:"Підтверджено в черзі перевірки мов."},
    });
  });
  await saveData(claimsFile,raw,[...claims,...added]);
  return localizationReviewHref(language, added.length);
}

export async function saveWarningClaim(form) {
  const {raw, claims, games, targets, standards, claimSchema} = await load();
  const targetValue = formValue(form, "target");
  const target = targets.find(item => item.value === targetValue);
  if (!target) throw problem("Гру або розробника не знайдено.", 404);
  const id = formValue(form, "claim");
  const version = formValue(form, "version");
  const action = formValue(form, "action");
  const index = claims.findIndex(claim => claim.id === id && claim.kind === target.kind && claim.subjectId === target.subjectId);
  const current = claims[index];
  if (action === "create" && (id || version))
    throw problem("Відкрий форму «Нове твердження», щоб створити окремий запис.", 409);
  if (["update","confirm","reject"].includes(action) && (!current || fingerprint(current) !== version))
    throw problem("Твердження змінилося після відкриття форми. Онови сторінку.", 409);

  let candidate;
  if (action === "create" || action === "update") {
    const keys = ["reason", "summary", "description", "sourceUrl", "observedOn"];
    const update = Object.fromEntries(keys.map(key => [key,formValue(form,key).trim()]));
    if (!update.summary) delete update.summary;
    const unproven = form.getAll("unproven");
    if (unproven.length > 1) throw problem("Поле «unproven» має бути передане один раз.");
    if (unproven.length) update.unproven = true;
    const standard = standards.find(item => item.id === update.reason);
    if (update.reason === "other") {
      update.assessment = formValue(form, "assessment");
      update.points = formPoints(form, update.assessment);
    } else if (standard) {
      update.assessment = standard.assessment;
    } else {
      throw problem("Обери стандартне або власне твердження.");
    }
    const customChanged = update.reason === "other" && current &&
      (update.assessment !== current.assessment || update.points !== (current.points ?? defaultClaimPoints[current.assessment]));
    if (current && !customChanged && [...keys, "unproven"].every(key => update[key] === current[key]))
      return pageHref(target.value,current.id);
    candidate = {
      id: current?.id ?? randomUUID(), kind: target.kind, subjectId: target.subjectId,
      ...update, origin: current?.origin ?? "manual", status: "pending",
    };
  } else if (current && ["confirm","reject"].includes(action)) {
    candidate = {
      ...current, status: action === "confirm" ? "confirmed" : "rejected",
      review: {by: "editor", at: new Date().toISOString(), note: formValue(form,"note")},
    };
  } else {
    throw problem("Невідома дія для цього твердження.");
  }

  const claim = parse(claimSchema, candidate);
  if (claim.kind === "game" && duplicatesSyncedLanguage(claim, games.find(game => game.id === claim.subjectId)))
    throw problem(syncedLanguageSourceMessage);
  if (current) claims[index] = claim;
  else claims.push(claim);

  await saveData(claimsFile, raw, claims);
  return pageHref(target.value,claim.id) + "&saved=1";
}

function formPoints(form, assessment) {
  const value = formValue(form, "points").trim();
  if (!value && Object.hasOwn(defaultClaimPoints, assessment)) return defaultClaimPoints[assessment];
  if (!/^\d+$/.test(value)) throw problem("Вкажи кількість балів цілим невід’ємним числом.");
  return Number(value);
}

function parse(schema, candidate) {
  const result = schema.safeParse(candidate);
  if (!result.success)
    throw problem(result.error.issues.map(issue => issue.path.join(".") + " — " + issue.message).join("\n"));
  return result.data;
}

async function saveData(file, raw, items) {
  const suffix = randomUUID();
  const temp = file + "." + suffix + ".tmp";
  try {
    await writeFile(temp, JSON.stringify(items,null,2) + "\n", {encoding:"utf8",flag:"wx"});
    await mkdir(backups, {recursive:true});
    await copyFile(file, new URL(`${basename(file, ".json")}-${suffix}.json`,backups));
    if (await readFile(file,"utf8") !== raw)
      throw problem("Файл змінився під час збереження. Онови сторінку.", 409);
    await rename(temp,file);
  } finally {
    await rm(temp,{force:true});
  }
}

export async function renderWarningStandards(url, token, styles) {
  const {standards} = await loadStandards();
  const selected = standards.find(item => item.id === url.searchParams.get("standard"));
  const fixed = selected && standardRule(selected.id)?.assessment;
  const list = groupedList(standards, item => item.assessment, item =>
    `<a class="item${selected === item ? " selected" : ""}"${selected === item ? ' aria-current="page"' : ""} href="${esc(standardsHref(item.id))}">
      <div class="claim-label"><strong>${esc(item.label)}</strong><span>${signedPoints(item.assessment, item.points)}</span></div>
    </a>`);
  const notice = url.searchParams.get("saved") === "1" ? '<p role="status">Зміни збережено.</p>' : "";
  return frame("Налаштування тверджень", `<section class="panel"><h2 class="panel-title">Стандартні твердження</h2>
    <div class="list">${list}</div></section>
    <section class="panel"><div class="panel-title claim-toolbar">
      <h2>${selected ? esc(selected.label) : "Нове стандартне твердження"}</h2>
      ${selected ? '<a class="button" href="/warning-standards">+ Нове стандартне твердження</a>' : ""}
    </div>
    <div class="details">${notice}<p>Опис і бали зберігаються для всього каталогу. Зміна балів застосовується до всіх записів із цим твердженням.</p>
      <form method="post" action="/warning-standards/save" class="claim-form">
        ${hidden("token", token)}${hidden("action", selected ? "update" : "create")}
        ${hidden("standard", selected?.id ?? "")}${hidden("version", selected ? fingerprint(selected) : "")}
        <label>Назва <input name="label" maxlength="180" required value="${esc(selected?.label)}"></label>
        <label>Публічний опис <textarea name="description" maxlength="2000" required>${esc(selected?.description)}</textarea></label>
        ${fixed ? `<p>Тип для автоматичної перевірки · ${claimAssessments[fixed]}</p>${hidden("assessment", fixed)}`
          : `<label>Тип <select name="assessment">${assessmentOptions(selected?.assessment ?? "warning")}</select></label>`}
        <label>Бали <input name="points" type="number" min="0" step="1" value="${selected?.points ?? ""}"></label>
        <small>Порожнє поле дає 1 бал, а для серйозного застереження — 5.</small>
        ${standardRule(selected?.id)?.kind === "developer" ? "" : `<label class="checkbox"><input type="checkbox" name="spreadsToDeveloperGames" value="1"${selected?.spreadsToDeveloperGames ? " checked" : ""}> Стосується розробника: переходить на інші його ігри</label>
        <small>Лише для застережень про те, як працює розробник (як-от російська локалізація). Факти про одну гру (регіон, відгук куратора) не позначай. Однакове твердження рахується один раз.</small>`}
        <button type="submit">${selected ? "Зберегти зміни" : "Створити стандартне твердження"}</button>
      </form></div></section>`, styles);
}

export async function saveWarningStandard(form) {
  const {raw, standards} = await loadStandards();
  const id = formValue(form, "standard");
  const action = formValue(form, "action");
  const version = formValue(form, "version");
  const index = standards.findIndex(item => item.id === id);
  const current = standards[index];
  if (action !== "create" && action !== "update") throw problem("Невідома дія для цього твердження.");
  if (action === "create" && (id || version))
    throw problem("Відкрий форму «Нове стандартне твердження», щоб створити окремий запис.", 409);
  if (action === "update" && (!current || fingerprint(current) !== version))
    throw problem("Налаштування змінилися після відкриття форми. Онови сторінку.", 409);
  const assessment = formValue(form, "assessment");
  const standard = parse(warningStandardSchema, {
    id: current?.id ?? `standard-${randomUUID()}`,
    label: formValue(form, "label"),
    description: formValue(form, "description"),
    assessment,
    points: formPoints(form, assessment),
    // An unticked checkbox is not sent at all.
    ...(form.getAll("spreadsToDeveloperGames").includes("1") ? {spreadsToDeveloperGames: true} : {}),
  });
  if (current && fingerprint(current) === fingerprint(standard)) return standardsHref(standard.id);
  if (current) standards[index] = standard;
  else standards.push(standard);
  await saveData(standardsFile, raw, standards);
  return standardsHref(standard.id) + "&saved=1";
}
