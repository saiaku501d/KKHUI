// «Новини каталогу» in the local panel: markup buttons and a live preview made by the same code as the site.
import {newsExcerpt, renderNewsMarkup} from "/catalog-news-editor/markup.js";

const body = document.querySelector("[data-news-body]");
const preview = document.querySelector("[data-news-preview]");

const excerpt = document.querySelector("[data-news-excerpt]");

function refresh() {
  // The markup escapes the text before adding its own tags (see news-markup.js).
  preview.innerHTML = renderNewsMarkup(body.value);
  if (excerpt) excerpt.textContent = newsExcerpt(body.value);
}

/**
 * Puts the «---» excerpt break on a line of its own: after the line the cursor is in, or before it when the cursor is
 * at the start of a line, so that no line is cut in two. An earlier break is moved here.
 */
function excerptBreak() {
  const {value, selectionStart} = body;
  const atLineStart = selectionStart === 0 || value[selectionStart - 1] === "\n";
  const lineEnd = value.indexOf("\n", selectionStart);
  const position = atLineStart ? selectionStart : lineEnd === -1 ? value.length : lineEnd;
  const before = body.value.slice(0, position).replace(/\n[ \t]*---[ \t]*(?=\n|$)/g, "");
  const after = body.value.slice(position).replace(/(^|\n)[ \t]*---[ \t]*(?=\n|$)/g, "");
  const head = before.replace(/\s+$/, "");
  const tail = after.replace(/^\s+/, "");
  // Three or more line breaks in a row (left where an earlier break was) read the same as two.
  body.value = `${head}\n\n---\n\n${tail}`.replace(/\n{3,}/g, "\n\n");
  const cursor = body.value.indexOf("\n---\n") + 6;
  body.setSelectionRange(cursor, cursor);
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

// «Гра чи розробник»: a search over the catalog; the chosen page becomes a link, its text the selection or the name.
const picker = document.querySelector("[data-picker]");
const pickerSearch = document.querySelector("[data-picker-search]");
const pickerList = document.querySelector("[data-picker-list]");
const targets = JSON.parse(document.getElementById("news-link-targets")?.textContent ?? "[]");
const kindLabels = {game: "гра", developer: "розробник"};
const normalize = text => String(text ?? "").toLocaleLowerCase("uk").replace(/[’'`ʼ]/g, "'").replace(/\s+/g, " ").trim();
let pickRange = [0, 0];

function matches(query) {
  const words = normalize(query).split(" ").filter(Boolean);
  return targets.filter(target => {
    const haystack = normalize([target.name, ...target.other].join(" "));
    return words.every(word => haystack.includes(word));
  }).slice(0, 40);
}

function insertLink(target) {
  const [start, end] = pickRange;
  const text = body.value.slice(start, end).trim() || target.name;
  // «]» would end the link text early: it is left out of the name.
  body.focus();
  body.setRangeText(`[${text.replace(/[\[\]]/g, "")}](${target.path})`, start, end, "end");
  picker.close();
  refresh();
}

function showMatches() {
  pickerList.replaceChildren(...matches(pickerSearch.value).map(target => {
    const item = document.createElement("li");
    const button = Object.assign(document.createElement("button"), {type: "button"});
    button.append(Object.assign(document.createElement("span"), {textContent: target.name}),
      Object.assign(document.createElement("small"), {textContent: kindLabels[target.kind]}));
    button.addEventListener("click", () => insertLink(target));
    item.append(button);
    return item;
  }));
}

function openPicker() {
  pickRange = [body.selectionStart, body.selectionEnd];
  pickerSearch.value = body.value.slice(...pickRange).trim();
  showMatches();
  picker.showModal();
  pickerSearch.select();
}

pickerSearch?.addEventListener("input", showMatches);
pickerSearch?.addEventListener("keydown", event => {
  if (event.key !== "Enter") return;
  event.preventDefault();
  const [first] = matches(pickerSearch.value);
  if (first) insertLink(first);
});

document.querySelector(".toolbar")?.addEventListener("click", event => {
  const button = event.target.closest("button");
  if (!button) return;
  if ("pick" in button.dataset) { openPicker(); return; }
  body.focus();
  if (button.dataset.wrap) wrap(button.dataset.wrap);
  else if (button.dataset.line) prefixLines(button.dataset.line);
  else if ("link" in button.dataset) link();
  else if ("break" in button.dataset) excerptBreak();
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
