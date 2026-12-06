/** Date semantics for catalog editing. Does not write files or access the network. */
export const DATE_TYPES = Object.freeze({
  firstKnown: Object.freeze({
    first_public_mention: "Перші публічні відомості",
    announcement: "Анонс",
    development_started: "Підтверджений початок розробки",
    first_playable: "Перша доступна збірка",
  }),
  lastActivity: Object.freeze({
    game_update: "Оновлення гри / нова збірка",
    devlog: "Devlog про розробку",
    developer_statement: "Повідомлення розробника",
  }),
  releaseMilestone: Object.freeze({
    full_release: "Підтверджений повний реліз",
    version_1_0: "Версія 1.0 (завершеність не підтверджена)",
  }),
});

export const DATE_HEADINGS = Object.freeze({
  firstKnown: "Перші відомості про гру",
  lastActivity: "Остання підтверджена активність",
  releaseMilestone: "Релізний рубіж",
});

export function isValidPartialDate(input) {
  if (typeof input !== "string") return false;
  if (!/^(19\d{2}|20\d{2}|21\d{2})(?:-(0[1-9]|1[0-2])(?:-(0[1-9]|[12]\d|3[01]))?)?$/.test(input)) return false;
  const [year, month, day] = input.split("-").map(Number);
  if (day !== undefined) {
    const maxDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    if (day > maxDay) return false;
  }
  return true;
}

function userError(message) {
  const error = new Error(message);
  error.status = 422;
  return error;
}

function field(form, name) {
  const values = form.getAll(name);
  if (values.length !== 1 || typeof values[0] !== "string") {
    throw userError(`Відсутнє або повторюване поле дати: ${name}`);
  }
  return values[0].trim();
}

function sourceIsValid(value) {
  try {
    const u = new URL(value);
    return u.protocol === "https:" && Boolean(u.hostname) && !u.username && !u.password;
  } catch {
    return false;
  }
}

export function readGameDatesFromForm(form) {
  const dates = {};
  for (const [slot, kinds] of Object.entries(DATE_TYPES)) {
    const date = field(form, `dates.${slot}.date`);
    const kind = field(form, `dates.${slot}.kind`);
    const sourceUrl = field(form, `dates.${slot}.sourceUrl`);
    if (!date && !kind && !sourceUrl) continue;
    if (!date) throw userError(`${DATE_HEADINGS[slot]}: вкажи дату або очисти весь рядок.`);
    if (!isValidPartialDate(date)) throw userError(`${DATE_HEADINGS[slot]}: потрібна реальна дата YYYY, YYYY-MM або YYYY-MM-DD.`);
    if (!Object.hasOwn(kinds, kind)) throw userError(`${DATE_HEADINGS[slot]}: вибери тип події.`);
    if (sourceUrl && !sourceIsValid(sourceUrl)) throw userError(`${DATE_HEADINGS[slot]}: джерело має бути HTTPS URL.`);
    dates[slot] = { date, kind, ...(sourceUrl ? { sourceUrl } : {}) };
  }
  return Object.keys(dates).length ? dates : undefined;
}

export function resolveReleaseYear(year, dates) {
  if (dates?.releaseMilestone?.kind !== "full_release") return year;
  const releaseYear = Number(dates.releaseMilestone.date.slice(0, 4));
  if (year !== null && year !== undefined && year !== releaseYear) {
    throw userError(`Рік виходу (${year}) суперечить даті повного релізу (${releaseYear}). Виправ поле «Рік виходу».`);
  }
  return releaseYear;
}

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, c => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[c]);

export function renderGameDateFields(dates = {}) {
  const lines = Object.entries(DATE_TYPES).map(([slot, kinds]) => {
    const item = dates?.[slot] ?? {};
    const options = ['<option value="">— Тип події не вибрано —</option>',
      ...Object.entries(kinds).map(([value, label]) =>
        `<option value="${esc(value)}" ${item.kind === value ? "selected" : ""}>${esc(label)}</option>`),
    ].join("");
    return `<fieldset class="edit-row"><legend>${esc(DATE_HEADINGS[slot])}</legend>
      <div class="grid">
        <div class="field"><label>Дата (рік / рік-місяць / повна дата)
          <input type="text" name="dates.${slot}.date" value="${esc(item.date ?? "")}" placeholder="2024 або 2024-05 або 2024-05-17" maxlength="10" autocomplete="off"></label></div>
        <div class="field"><label>Що саме відбулося
          <select name="dates.${slot}.kind">${options}</select></label></div>
      </div>
      <div class="field"><label>Посилання на джерело (HTTPS, якщо є)
        <input type="url" name="dates.${slot}.sourceUrl" value="${esc(item.sourceUrl ?? "")}" placeholder="https://example.org/devlog" autocomplete="off"></label></div>
      </fieldset>`;
  });
  return `<section class="card"><h3>Хронологія гри</h3>
    <p class="note">Заповнюй лише відомі факти. Рік анонсу ≠ рік виходу. Останній devlog ≠ дата припинення розробки. Поле «Рік виходу» синхронізується лише з підтвердженим повним релізом.</p>
    ${lines.join("\n")}
    </section>`;
}
