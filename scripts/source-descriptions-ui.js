// Description rows in the game and developer editors. The source list follows the link rows on the same page,
// and the language is detected from the text until the editor picks it by hand. The server checks everything again.
import {descriptionLanguages, detectLanguage} from "/admin/language-detect.js";

const list = document.getElementById("source-descriptions-list");
const template = document.getElementById("source-description-template");
const addButton = document.getElementById("add-source-description");

if (list && template && addButton) {
  const steamApp = list.dataset.steamApp ?? "";
  let developerLinks = {};
  try { developerLinks = JSON.parse(list.dataset.developerLinks ?? "{}"); } catch { developerLinks = {}; }
  let next = Math.max(0, ...[...list.querySelectorAll('[name$=".linkId"]')]
    .map(input => Number(/\[(\d+)\]/.exec(input.name)?.[1] ?? -1) + 1));

  const isSyncedSteam = url => {
    if (!steamApp) return false;
    try {
      const page = new URL(url);
      return page.origin === "https://store.steampowered.com" && page.pathname.match(/^\/app\/(\d+)(?:\/|$)/)?.[1] === steamApp;
    } catch { return false; }
  };

  function currentLinks() {
    const own = [...document.querySelectorAll("[data-link-editor]")].map(row => {
      const select = row.querySelector("[data-link-platform]");
      return {
        id: row.querySelector("[data-link-id]")?.value.trim(),
        label: row.querySelector("[data-link-label]")?.value.trim() || select?.selectedOptions[0]?.textContent.trim(),
        url: row.querySelector("[data-link-url]")?.value.trim() ?? "",
      };
    }).filter(link => link.id && !isSyncedSteam(link.url));
    // A game can also cite the links of the developers ticked in «Основні розробники гри».
    const fromDevelopers = [...document.querySelectorAll('input[name="developerIds"]:checked')].flatMap(input => {
      const developer = developerLinks[input.value];
      return developer ? developer.links.map(link => ({id: link.id, label: `${link.label} · розробник ${developer.name}`})) : [];
    });
    return [...own, ...fromDevelopers];
  }

  function refreshSummary(row) {
    const link = row.querySelector("[data-description-link]");
    const language = row.querySelector("[data-description-language]").value;
    const name = link.value ? link.selectedOptions[0]?.textContent : "Новий опис";
    row.querySelector("[data-description-summary]").textContent =
      [name, descriptionLanguages[language]].filter(Boolean).join(" · ");
  }

  function refreshSources() {
    const links = currentLinks();
    for (const select of list.querySelectorAll("[data-description-link]")) {
      const current = select.value;
      select.replaceChildren(new Option("— Посилання-джерело —", ""));
      for (const link of links) select.add(new Option(link.label || link.url || link.id, link.id));
      select.value = links.some(link => link.id === current) ? current : "";
      refreshSummary(select.closest("[data-description-row]"));
    }
  }

  addButton.addEventListener("click", () => {
    const wrapper = document.createElement("div");
    wrapper.innerHTML = template.innerHTML.replaceAll("__INDEX__", String(next++));
    const row = wrapper.firstElementChild;
    list.append(row);
    refreshSources();
  });

  list.addEventListener("click", event => {
    event.target.closest("[data-description-remove]")?.closest("[data-description-row]")?.remove();
  });

  list.addEventListener("input", event => {
    const row = event.target.closest("[data-description-row]");
    if (!row) return;
    if (event.target.matches("[data-description-language]")) row.dataset.languageTouched = "yes";
    if (event.target.matches("[data-description-text]") && row.dataset.languageTouched !== "yes") {
      const language = detectLanguage(event.target.value);
      if (language) row.querySelector("[data-description-language]").value = language;
    }
    refreshSummary(row);
  });

  // Link rows change on the same page: keep the source lists in step with them.
  document.addEventListener("input", event => {
    if (event.target.closest("[data-link-editor]")) refreshSources();
  });
  document.addEventListener("change", event => {
    if (event.target.matches('input[name="developerIds"]')) refreshSources();
  });
  document.addEventListener("click", event => {
    if (event.target.closest("#add-link, #dev-add-link, [data-remove-row], [data-dev-remove]")) queueMicrotask(refreshSources);
  });
  document.addEventListener("admin:draft-rows-restored", () => {
    next = Math.max(next, ...[...list.querySelectorAll('[name$=".linkId"]')]
      .map(input => Number(/\[(\d+)\]/.exec(input.name)?.[1] ?? -1) + 1));
    refreshSources();
  });
}
