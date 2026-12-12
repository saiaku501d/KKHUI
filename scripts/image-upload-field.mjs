// The «Завантажити файл…» button of the editors (avatar of a developer, local cover of a game) and its styles; the
// browser part is image-upload-ui.js, the panel's side is image-upload.mjs. No Node imports: HTML text only.
const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"})[char]);

/**
 * The button for an image file: `target` — the ID of the field that gets the file's path; `name` — the record's slug
 * (the start of the file name), or `nameFrom` — a selector of the field with the record's name while it is new.
 */
export function imageUploadField({kind, target, name = "", nameFrom = "#name"}) {
  return `<div class="image-upload" data-upload><label class="upload-button">Завантажити файл…<input type="file" accept="image/jpeg,image/png,image/webp,image/gif"
    data-image-upload="${esc(kind)}" data-upload-target="${esc(target)}" data-upload-name="${esc(name)}" data-upload-name-from="${esc(nameFrom)}"></label>
    <small class="upload-status" data-upload-status role="status"></small></div>`;
}

export const imageUploadStyles = `.image-upload{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;margin:6px 0}
.upload-button{display:inline-flex!important;flex-direction:row!important;position:relative;overflow:hidden;padding:7px 12px;border:1px solid #4a5a78;border-radius:7px;background:#243149;color:#dce7ff;font-size:.84rem;cursor:pointer}
.upload-button:hover{background:#2f4062}
.upload-button input{position:absolute;inset:0;opacity:0;cursor:pointer}
.upload-status{font-size:.8rem;color:#9fb0c6}
.upload-status[data-tone="ok"]{color:#bdf0d2}.upload-status[data-tone="error"]{color:#ffc2c8}
`;
