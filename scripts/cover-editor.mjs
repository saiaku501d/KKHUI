// The «Обкладинка» block of the game editor: three sources, which one is shown, and the framing of each in the
// site's 2:3 frame. The browser part (cover-editor-ui.js) shows the previews and sets the point by a click.
import {imageUploadField, imageUploadStyles} from "./image-upload-field.mjs";
import {cleanCovers, coverAspect, coverCandidates, coverSourceLabels, coverSources, coversIssues, frameLimits, frameStyle} from "./covers-core.mjs";

const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"})[char]);
const problem = message => Object.assign(new Error(message), {status: 422});

const hints = {
  local: "«Завантажити файл…» покладе зображення в public/covers/ і впише шлях; можна й вручну /covers/<файл>. На сайті — з R2 (npm run covers:upload).",
  steam: "Адреса Steam CDN для AppID цієї гри; заповнює синхронізація Steam.",
  itch: "Адреса img.itch.zone; гра має мати посилання на itch.io.",
};
const placeholders = {local: "/covers/game.webp", steam: "https://shared.akamai.steamstatic.com/…", itch: "https://img.itch.zone/…"};
const useLabels = {"": "Авто: локальна → Steam → itch.io", ...coverSourceLabels};

/** Origins the editor page loads cover previews from (for its Content-Security-Policy). */
export const coverPreviewOrigins = ["https://shared.akamai.steamstatic.com", "https://img.itch.zone", "https://img.itch.io"];

export const coverEditorStyles = `${imageUploadStyles}
.cover-sources{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}
.cover-source{border:1px solid #384455;background:#151b27;border-radius:10px;padding:13px;min-width:0}
.cover-source[data-shown]{border-color:#7b93dc;box-shadow:0 0 0 1px #7b93dc}
.cover-source h4{margin:0 0 8px;font-size:.92rem;display:flex;justify-content:space-between;gap:8px}
.cover-source h4 span{font-weight:400;color:#9fb0c6;font-size:.78rem}
.cover-panes{display:grid;grid-template-columns:minmax(0,1fr) 96px;gap:10px;align-items:start;margin:10px 0}
/* The box hugs the image, so the point's percentages are the image's own. */
.cover-full{position:relative;width:fit-content;max-width:100%;cursor:crosshair;background:#0c1018;border-radius:6px;overflow:hidden;min-height:60px}
.cover-full img{display:block;max-width:100%;max-height:240px;width:auto;height:auto}
.cover-full .cover-empty{width:180px;max-width:100%}
.cover-full:focus-visible{outline:2px solid #8098de}
.cover-dot{position:absolute;width:16px;height:16px;margin:-8px 0 0 -8px;border:2px solid #fff;border-radius:50%;box-shadow:0 0 0 2px #0009;pointer-events:none}
.cover-result{position:relative;aspect-ratio:${coverAspect.width}/${coverAspect.height};overflow:hidden;border-radius:6px;background:#282d39;border:1px solid #364052}
.cover-result img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.cover-empty{display:flex;align-items:center;justify-content:center;color:#7f8ba0;font-size:.78rem;padding:12px;text-align:center}
/* Sliders: point in the frame (0–100 % of the image) and zoom, each with its value. */
.cover-sliders{display:grid;grid-template-columns:auto minmax(0,1fr) 3.6em;gap:6px 8px;align-items:center}
.cover-sliders label{font-size:.78rem;font-weight:400;color:#c4ccda}
.cover-sliders input{padding:0;margin:0;accent-color:#819bea}
.cover-sliders output{font-size:.78rem;color:#dfe6f2;font-variant-numeric:tabular-nums;text-align:right}
.cover-source .reset{background:#2f3747;padding:7px 10px;font-size:.8rem;margin-top:8px}
@media(max-width:900px){.cover-sources{grid-template-columns:1fr}}
`;

/** The block's HTML for a game's covers (none for a new game). */
export function coverEditorFields(covers = undefined, {slug = ""} = {}) {
  const shown = coverCandidates(covers)[0]?.source;
  const sources = coverSources.map(source => {
    const url = covers?.[source] ?? "";
    const frame = {x: 50, y: 50, zoom: 1, ...covers?.frames?.[source]};
    const id = `cover-${source}`;
    return `<div class="cover-source" data-cover-source="${source}"${shown === source ? " data-shown" : ""}>
      <h4><label for="${id}">${esc(coverSourceLabels[source])}</label><span data-cover-state>${shown === source ? "показується" : url ? "запасна" : ""}</span></h4>
      <input id="${id}" name="cover.${source}" value="${esc(url)}" placeholder="${esc(placeholders[source])}" autocomplete="off" data-cover-url>
      ${source === "local" ? imageUploadField({kind: "cover", target: id, name: slug, nameFrom: "#originalTitle"}) : ""}
      <small>${esc(hints[source])}</small>
      <div class="cover-panes">
        <div class="cover-full" data-cover-full tabindex="0" role="slider" aria-label="Точка в кадрі: клік по зображенню або стрілки"
          aria-valuetext="${frame.x}% × ${frame.y}%">
          ${url ? `<img src="${esc(url)}" alt="" referrerpolicy="no-referrer" data-cover-image>` : `<div class="cover-empty" data-cover-image-empty>Немає зображення</div>`}
          <span class="cover-dot" style="left:${frame.x}%;top:${frame.y}%" data-cover-dot${url ? "" : " hidden"}></span>
        </div>
        <div class="cover-result" title="Як на сайті (рамка ${coverAspect.width}:${coverAspect.height})">
          ${url ? `<img src="${esc(url)}" alt="" referrerpolicy="no-referrer" style="${esc(frameStyle(frame))}" data-cover-result>` : ""}
        </div>
      </div>
      <div class="cover-sliders">
        <label for="${id}-x">По горизонталі</label><input id="${id}-x" type="range" name="cover.${source}.x" min="0" max="100" step="0.1" value="${frame.x}" data-cover-x><output for="${id}-x" data-cover-x-out>${frame.x}%</output>
        <label for="${id}-y">По вертикалі</label><input id="${id}-y" type="range" name="cover.${source}.y" min="0" max="100" step="0.1" value="${frame.y}" data-cover-y><output for="${id}-y" data-cover-y-out>${frame.y}%</output>
        <label for="${id}-zoom">Масштаб</label><input id="${id}-zoom" type="range" name="cover.${source}.zoom" min="${frameLimits.zoomMin}" max="${frameLimits.zoomMax}" step="0.05" value="${frame.zoom}" data-cover-zoom><output for="${id}-zoom" data-cover-zoom-out>×${frame.zoom}</output>
      </div>
      <button type="button" class="reset" data-cover-reset>Скинути кадр</button>
    </div>`;
  }).join("");
  return `<section class="card" id="covers" data-cover-editor><h3>Обкладинка</h3>
    <p class="note">Рамка на сайті — ${coverAspect.width}:${coverAspect.height}. Показується обране джерело; якщо його зображення не завантажилося, — наступне заповнене. Клік по зображенню (або стрілки) задає точку, яка лишається в кадрі; смуги уточнюють її і масштаб навколо неї. Праворуч — як буде на сайті.</p>
    <div class="field"><label for="cover-use">Яке джерело показувати</label><select id="cover-use" name="cover.use" data-cover-use>${
      Object.entries(useLabels).map(([value, label]) => `<option value="${value}"${(covers?.use ?? "") === value ? " selected" : ""}>${esc(label)}</option>`).join("")
    }</select></div>
    <div class="cover-sources">${sources}</div>
  </section>`;
}

const number = (form, key, fallback) => {
  const raw = String(form.get(key) ?? "").trim();
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) throw problem(`Обкладинка: «${key}» має бути числом.`);
  return value;
};

/**
 * Covers from the form, cleaned (framing left at the default and choices of empty sources dropped) and checked
 * against the game as it will be saved. undefined when no source is filled.
 */
export function readCoversFromForm(form, game) {
  const uses = form.getAll("cover.use");
  if (uses.length !== 1) throw problem("Відсутнє або дубльоване поле «cover.use».");
  const use = String(uses[0]);
  if (use && !coverSources.includes(use)) throw problem("Обкладинка: невідоме джерело.");
  const raw = {frames: {}};
  for (const source of coverSources) {
    raw[source] = String(form.get(`cover.${source}`) ?? "").trim();
    raw.frames[source] = {x: number(form, `cover.${source}.x`, 50), y: number(form, `cover.${source}.y`, 50),
      zoom: number(form, `cover.${source}.zoom`, 1)};
  }
  if (use) raw.use = use;
  const covers = cleanCovers(raw);
  if (use && !covers?.[use]) throw problem(`Обкладинка: обране джерело «${coverSourceLabels[use]}» порожнє.`);
  const issues = coversIssues(covers, game);
  if (issues.length) throw problem(`Обкладинка: ${issues.join(" ")}`);
  return covers;
}
