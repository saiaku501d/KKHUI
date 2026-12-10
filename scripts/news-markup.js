// The text of a catalog news item: a tiny markup the panel's buttons write and the site turns into HTML.
// No imports, so the same file runs on the site (build) and in the panel's preview (browser).
//
//   ## Підзаголовок          — a subheading
//   - пункт                  — a bulleted list (also «* пункт»)
//   1. пункт                 — a numbered list
//   **жирний**, *курсив*, ==виділення==, [текст](https://… або /games/…)
//   « -- » між пробілами (або на початку рядка) — довге тире «—»
//   an empty line            — a new paragraph; a single line break stays a line break
//
// Everything is escaped first, so the text can never carry its own HTML.

const escapeHtml = text => String(text ?? "").replace(/[&<>"']/g, char => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[char]);

/** A link target the text may use: a page of the site («/games/…») or an https address. */
export function isNewsLink(target) {
  if (/^\/(?!\/)[^\s]*$/.test(target)) return true;
  const url = URL.parse(target);
  return Boolean(url && url.protocol === "https:" && !url.username && !url.password);
}

/** « -- » with spaces around it (or at the start of a line) as a long dash; a «--» inside a word or an address stays. */
const dashes = text => text.replace(/(^|\s)--(?=\s|$)/g, "$1—");

function inline(text) {
  let html = escapeHtml(dashes(text));
  html = html.replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, (whole, label, target) => {
    const raw = target.replace(/&amp;/g, "&");
    if (!isNewsLink(raw)) return whole;
    const external = !raw.startsWith("/");
    return `<a href="${escapeHtml(raw)}"${external ? ' target="_blank" rel="noopener noreferrer"' : ""}>${label}</a>`;
  });
  html = html.replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, "<strong>$1</strong>");
  html = html.replace(/(^|[^*\w])\*(?=\S)([^*\n]*?\S)\*(?![*\w])/g, "$1<em>$2</em>");
  html = html.replace(/==(?=\S)([^=\n]*?\S)==/g, "<mark>$1</mark>");
  return html;
}

const bullet = /^\s*[-*]\s+(.*)$/;
const numbered = /^\s*\d{1,3}[.)]\s+(.*)$/;
const subheading = /^##\s+(.*)$/;

/** The text as HTML: paragraphs, subheadings, lists and inline emphasis. */
export function renderNewsMarkup(text) {
  const lines = String(text ?? "").replace(/\r\n?/g, "\n").split("\n");
  const blocks = [];
  let paragraph = [];
  let list = null;
  const flush = () => {
    if (paragraph.length) blocks.push(`<p>${paragraph.map(inline).join("<br>")}</p>`);
    if (list) blocks.push(`<${list.tag}>${list.items.map(item => `<li>${inline(item)}</li>`).join("")}</${list.tag}>`);
    paragraph = [];
    list = null;
  };
  for (const line of lines) {
    if (!line.trim()) { flush(); continue; }
    const heading = subheading.exec(line);
    if (heading) { flush(); blocks.push(`<h2>${inline(heading[1].trim())}</h2>`); continue; }
    const item = bullet.exec(line) ?? numbered.exec(line);
    if (item) {
      const tag = bullet.test(line) ? "ul" : "ol";
      if (paragraph.length || (list && list.tag !== tag)) flush();
      list ??= {tag, items: []};
      list.items.push(item[1].trim());
      continue;
    }
    // A line right after a list item continues that item.
    if (list) { list.items[list.items.length - 1] += ` ${line.trim()}`; continue; }
    paragraph.push(line.trim());
  }
  flush();
  return blocks.join("\n");
}

/**
 * The text without markup, for a short preview and the page description. Subheadings are left out: run into the
 * text, they read as part of a sentence («Цифри У каталозі…»).
 */
export function newsPlainText(text) {
  return String(text ?? "").replace(/\r\n?/g, "\n").split("\n")
    .filter(line => !subheading.test(line))
    .map(line => line.replace(bullet, "$1").replace(numbered, "$1"))
    .join(" ")
    .replace(/\[([^\]\n]+)\]\([^)\s]+\)/g, "$1")
    .replace(/\*\*|==|(?<!\w)\*(?=\S)|(?<=\S)\*(?!\w)/g, "")
    .replace(/(^|\s)--(?=\s|$)/g, "$1—")
    .replace(/\s+/g, " ").trim();
}

/** The beginning of the text, cut at a word, with «…» when cut. */
export function newsExcerpt(text, limit = 220) {
  const plain = newsPlainText(text);
  if (plain.length <= limit) return plain;
  const room = plain.slice(0, limit - 1);
  const cut = room.lastIndexOf(" ");
  return `${(cut > limit / 2 ? room.slice(0, cut) : room).replace(/[\s,.;:—–-]+$/, "")}…`;
}
