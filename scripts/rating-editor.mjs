// Ratings added by hand in the game editor (games.json, field ratings): sources the sync does not read,
// such as a small store or F95zone without its address. See manualRatingSchema in game-ratings-core.mjs.
import {randomUUID} from "node:crypto";
import {manualRatingIssues, manualRatingSchema} from "./game-ratings-core.mjs";
import {platformChoices, platformName} from "../src/lib/platforms.ts";

const esc = value => String(value ?? "").replace(/[&<>"']/g, ch => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[ch]);

function problem(message, status = 422) {
  return Object.assign(new Error(message), {status});
}

/** The scales the editor offers; a range keeps its lowest and highest value. */
export const ratingScales = {
  percent: {label: "Відсоток позитивних (0–100)", scale: "percent"},
  stars5: {label: "Зірки 1–5", scale: "range", min: 1, max: 5},
  points10: {label: "Бали 1–10", scale: "range", min: 1, max: 10},
  points10zero: {label: "Бали 0–10", scale: "range", min: 0, max: 10},
  votes: {label: "Голоси за / проти", scale: "votes"},
};

/** The editor's scale of a stored rating; a range outside the presets keeps its own key, e.g. «range:0-100». */
export function scaleKeyOf(rating) {
  if (rating.scale !== "range") return rating.scale;
  const preset = Object.entries(ratingScales).find(([, item]) => item.min === rating.min && item.max === rating.max);
  return preset ? preset[0] : `range:${rating.min}-${rating.max}`;
}

function scaleOf(key) {
  if (Object.hasOwn(ratingScales, key)) return ratingScales[key];
  const custom = /^range:([01])-(\d{1,3})$/.exec(key);
  if (custom) return {scale: "range", min: Number(custom[1]), max: Number(custom[2])};
  throw problem(`Невідома шкала оцінки: ${key}`);
}

const ratingPlatforms = () => platformChoices().filter(item => ["store", "other"].includes(item.group));

function ratingRow(rating, index) {
  const p = `ratings[${index}]`;
  const key = scaleKeyOf(rating);
  const scales = {...Object.fromEntries(Object.entries(ratingScales).map(([value, item]) => [value, item.label])),
    ...(Object.hasOwn(ratingScales, key) ? {} : {[key]: `Шкала ${rating.min}–${rating.max}`})};
  const platformOptions = [`<option value="">— Інше джерело —</option>`, ...ratingPlatforms().map(item =>
    `<option value="${esc(item.key)}"${item.key === rating.platform ? " selected" : ""}>${esc(item.name)}</option>`)].join("");
  const number = (name, value, attributes = "") =>
    `<input name="${p}.${name}" inputmode="decimal" value="${esc(value ?? "")}" ${attributes}>`;
  return `<div class="edit-row" data-rating-row data-scale="${esc(scaleOf(key).scale)}">
    <div class="row-title"><strong>${esc(rating.label || "Нова оцінка")}</strong><button type="button" class="delete" data-remove-rating>Видалити</button></div>
    <input type="hidden" name="${p}.id" value="${esc(rating.id ?? "")}">
    <div class="grid">
      <div class="field"><label>Платформа<select name="${p}.platform" data-rating-platform>${platformOptions}</select></label>
        <small class="hint">Значок і назва на сайті. Для джерела поза списком — «Інше» й підпис.</small></div>
      <div class="field"><label>Підпис<input name="${p}.label" maxlength="80" required value="${esc(rating.label ?? "")}" data-rating-label></label></div>
      <div class="field"><label>Шкала<select name="${p}.scale" data-rating-scale>${Object.entries(scales).map(([value, label]) =>
        `<option value="${esc(value)}"${value === key ? " selected" : ""}>${esc(label)}</option>`).join("")}</select></label></div>
      <div class="field"><label>Дата перегляду<input type="date" name="${p}.observedOn" required value="${esc(rating.observedOn ?? new Date().toISOString().slice(0, 10))}"></label></div>
      <div class="field" data-scale-field="value"><label>Значення${number("value", rating.value)}</label>
        <small class="hint">Як на джерелі: 87 для відсотка, 4,5 для зірок.</small></div>
      <div class="field" data-scale-field="count"><label>Кількість оцінок${number("count", rating.count, 'inputmode="numeric"')}</label></div>
      <div class="field" data-scale-field="votes"><label>Голосів «за»${number("positive", rating.positive, 'inputmode="numeric"')}</label></div>
      <div class="field" data-scale-field="votes"><label>Голосів «проти»${number("negative", rating.negative, 'inputmode="numeric"')}</label></div>
    </div>
    <div class="field"><label>Джерело (необов'язково)<input name="${p}.url" type="url" maxlength="1500" value="${esc(rating.url ?? "")}" placeholder="https://…"></label>
      <small class="hint">Сторінка гри в магазині. Посилань на F95zone не додаємо: у темах ігор є завантаження.</small></div>
  </div>`;
}

/** The «Оцінки з інших джерел» section of the game editor. */
export function ratingsSectionHtml(ratings = []) {
  return `<section class="card" id="game-ratings"><h3>Оцінки з інших джерел</h3>
    <p class="note">Steam, itch.io, DLsite і теми F95zone серед посилань гри читає <code>npm run sync:ratings</code>; вручну — решта джерел (наприклад, F95zone без посилання в грі чи невеликий магазин). Оцінка тієї самої платформи, яку прочитала синхронізація, на сайті не показується: прочитана новіша. На сайті значення переводиться у відсотки: найнижче на шкалі — 0 %, найвище — 100 %; «за / проти» — частка «за».</p>
    <div id="ratings-list">${ratings.map((rating, i) => ratingRow(rating, i)).join("")}</div>
    <button class="add-row" type="button" id="add-rating">+ Додати оцінку</button>
    <template id="rating-template">${ratingRow({label: "", scale: "range", min: 1, max: 5}, "__INDEX__")}</template>
  </section>`;
}

function one(form, key) {
  const values = form.getAll(key);
  if (values.length > 1) throw problem(`Поле «${key}» повторюється.`);
  return String(values[0] ?? "").trim();
}

const numberOf = text => text === "" ? undefined : Number(text.replace(/\s/g, "").replace(",", "."));

/** The ratings from the form, checked; an empty list when there are none. */
export function readRatingRows(form) {
  const indexes = new Set();
  for (const key of form.keys()) {
    const match = /^ratings\[(\d+)\]\.label$/.exec(key);
    if (match) indexes.add(Number(match[1]));
  }
  if (indexes.size > 20) throw problem("Забагато оцінок (максимум 20).");
  const ratings = [...indexes].sort((a, b) => a - b).map(index => {
    const p = `ratings[${index}]`;
    const scale = scaleOf(one(form, `${p}.scale`));
    const platform = one(form, `${p}.platform`);
    const label = one(form, `${p}.label`) || (platform ? platformName(platform) : "");
    const id = one(form, `${p}.id`);
    const url = one(form, `${p}.url`);
    const rating = {
      id: id || `rating-${randomUUID()}`, label, ...(platform ? {platform} : {}), ...(url ? {url} : {}),
      observedOn: one(form, `${p}.observedOn`), scale: scale.scale,
      ...(scale.scale === "votes"
        ? {positive: numberOf(one(form, `${p}.positive`)), negative: numberOf(one(form, `${p}.negative`))}
        : {value: numberOf(one(form, `${p}.value`)), ...(scale.scale === "range" ? {min: scale.min, max: scale.max} : {}),
          count: numberOf(one(form, `${p}.count`))}),
    };
    const where = `Оцінка ${index + 1} («${label || "без підпису"}»)`;
    const whole = value => Number.isInteger(value) && value >= 0;
    if (!label) throw problem(`${where}: потрібен підпис або платформа.`);
    if (scale.scale === "votes" && (!whole(rating.positive) || !whole(rating.negative)))
      throw problem(`${where}: вкажи цілі числа голосів «за» і «проти».`);
    if (scale.scale !== "votes" && !Number.isFinite(rating.value)) throw problem(`${where}: вкажи значення числом.`);
    if (scale.scale !== "votes" && !(whole(rating.count) && rating.count > 0)) throw problem(`${where}: вкажи кількість оцінок цілим числом.`);
    if (scale.scale === "percent" && (rating.value < 0 || rating.value > 100)) throw problem(`${where}: відсоток має бути від 0 до 100.`);
    const parsed = manualRatingSchema.safeParse(rating);
    if (!parsed.success) {
      throw problem(`${where}: перевір дату, адресу й значення.`);
    }
    return parsed.data;
  });
  const issues = manualRatingIssues(ratings);
  if (issues.length) throw problem(issues.join("\n"));
  return ratings;
}

export const ratingEditorStyles = `
[data-rating-row] .field small{display:block}
[data-rating-row][data-scale="votes"] [data-scale-field="value"],[data-rating-row][data-scale="votes"] [data-scale-field="count"]{display:none}
[data-rating-row]:not([data-scale="votes"]) [data-scale-field="votes"]{display:none}
`;
