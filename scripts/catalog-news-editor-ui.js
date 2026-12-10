// «Новини каталогу» in the local panel: markup buttons and a live preview made by the same code as the site.
import {renderNewsMarkup} from "/catalog-news-editor/markup.js";

const body = document.querySelector("[data-news-body]");
const preview = document.querySelector("[data-news-preview]");

function refresh() {
  // The markup escapes the text before adding its own tags (see news-markup.js).
  preview.innerHTML = renderNewsMarkup(body.value);
}

/** Puts marks around the selection, or around a placeholder when nothing is selected. */
function wrap(mark) {
  const {selectionStart: start, selectionEnd: end, value} = body;
  const text = value.slice(start, end) || "текст";
  body.setRangeText(`${mark}${text}${mark}`, start, end, "end");
  body.setSelectionRange(start + mark.length, start + mark.length + text.length);
}

/** Starts every selected line (or the current one) with a prefix; a numbered list counts 1, 2, 3. */
function prefixLines(prefix) {
  const {selectionStart, selectionEnd, value} = body;
  const from = value.lastIndexOf("\n", selectionStart - 1) + 1;
  const toBreak = value.indexOf("\n", selectionEnd);
  const to = toBreak === -1 ? value.length : toBreak;
  const lines = value.slice(from, to).split("\n").map((line, index) =>
    `${prefix === "1. " ? `${index + 1}. ` : prefix}${line.replace(/^(##\s+|[-*]\s+|\d{1,3}[.)]\s+)/, "")}`);
  body.setRangeText(lines.join("\n"), from, to, "select");
}

function link() {
  const {selectionStart: start, selectionEnd: end, value} = body;
  const address = prompt("Адреса: сторінка сайту (/games/…) або https://…", "/games/");
  if (!address) return;
  const text = value.slice(start, end) || "текст посилання";
  body.setRangeText(`[${text}](${address.trim()})`, start, end, "end");
}

document.querySelector(".toolbar")?.addEventListener("click", event => {
  const button = event.target.closest("button");
  if (!button) return;
  body.focus();
  if (button.dataset.wrap) wrap(button.dataset.wrap);
  else if (button.dataset.line) prefixLines(button.dataset.line);
  else if ("link" in button.dataset) link();
  refresh();
});

body?.addEventListener("input", refresh);
// Ctrl+B / Ctrl+I as in other editors.
body?.addEventListener("keydown", event => {
  if (!(event.ctrlKey || event.metaKey)) return;
  const mark = {b: "**", i: "*"}[event.key.toLowerCase()];
  if (!mark) return;
  event.preventDefault();
  wrap(mark);
  refresh();
});

for (const button of document.querySelectorAll("[data-confirm]")) {
  button.addEventListener("click", event => { if (!confirm(button.dataset.confirm)) event.preventDefault(); });
}
