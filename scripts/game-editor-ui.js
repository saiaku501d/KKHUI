// Локальний інтерфейс рядків. Дані перевіряються сервером перед записом.
(() => {
  const linksList = document.getElementById("links-list");
  const regionsList = document.getElementById("regions-list");
  if (!linksList || !regionsList) return;

  let nextLink = linksList.querySelectorAll("[data-link-row]").length;
  let nextRegion = regionsList.querySelectorAll("[data-region-row]").length;

  function cloneTemplate(id, index) {
    const template = document.getElementById(id);
    const wrapper = document.createElement("div");
    wrapper.innerHTML = template.innerHTML
      .replaceAll("__INDEX__", String(index))
      .replaceAll("__NEW_LINK_ID__", `link-${crypto.randomUUID()}`);
    return wrapper.firstElementChild;
  }

  function availableLinks() {
    return [...linksList.querySelectorAll("[data-link-row]")].map(row => ({
      id: row.querySelector("[data-link-id]").value.trim(),
      label: row.querySelector("[data-link-label]").value.trim(),
      platform: row.querySelector("[data-link-platform]").value.trim(),
    })).filter(link => link.id);
  }

  function refreshRegionSelectors() {
    const links = availableLinks();
    for (const select of regionsList.querySelectorAll("[data-region-link]")) {
      const current = select.value;
      select.replaceChildren(new Option("— Обери майданчик —", ""));
      for (const link of links) {
        select.add(new Option(link.label || link.platform || link.id, link.id));
      }
      select.value = links.some(link => link.id === current) ? current : "";
    }
  }

  document.getElementById("add-link")?.addEventListener("click", () => {
    linksList.append(cloneTemplate("link-template", nextLink++));
    refreshRegionSelectors();
  });

  document.getElementById("add-region")?.addEventListener("click", () => {
    const row = cloneTemplate("region-template", nextRegion++);
    regionsList.append(row);
    refreshRegionSelectors();
  });

  document.addEventListener("click", event => {
    const button = event.target.closest("[data-remove-row]");
    if (!button) return;
    const row = button.closest("[data-link-row], [data-region-row]");
    if (!row) return;
    if (row.matches("[data-link-row]")) {
      const id = row.querySelector("[data-link-id]")?.value;
      const used = [...regionsList.querySelectorAll("[data-region-link]")]
        .some(select => select.value === id);
      if (used && !confirm(
        "Цей ресурс використовується в регіональній доступності. " +
        "Після видалення потрібно обрати інший ресурс або видалити відповідний запис. Продовжити?"
      )) return;
      row.remove();
      refreshRegionSelectors();
    } else {
      row.remove();
    }
  });

  linksList.addEventListener("input", event => {
    if (event.target.matches("[data-link-label], [data-link-platform]")) {
      refreshRegionSelectors();
    }
  });

  // Відновлення браузерної чернетки теж має перебудувати список майданчиків.
  document.addEventListener("admin:draft-rows-restored", () => {
    const nextIndex = (selector, fallback) => Math.max(fallback, ...[
      ...document.querySelectorAll(selector)
    ].map(input => Number(/\[(\d+)\]/.exec(input.name)?.[1] ?? -1) + 1));
    nextLink = nextIndex('#links-list [name$=".id"]', nextLink);
    nextRegion = nextIndex('#regions-list [name$=".linkId"]', nextRegion);
    refreshRegionSelectors();
  });

  // Збереження не змінює порядок рядків, але гарантуємо коректні назви.
  refreshRegionSelectors();
})();

// Вибір основних розробників: пошук за назвою чи псевдонімом і підсумок обраних у заголовку згорнутого списку.
(() => {
  const picker = document.querySelector("[data-developer-picker]");
  if (!picker) return;
  const search = picker.querySelector("[data-developer-search]");
  const summary = picker.querySelector("[data-developer-summary]");
  const empty = picker.querySelector("[data-developer-empty]");
  const options = [...picker.querySelectorAll("[data-developer-option]")];

  function refreshSummary() {
    const names = options.filter(option => option.querySelector("input").checked)
      .map(option => option.querySelector("span").firstChild.textContent.trim());
    summary.textContent = names.join(", ") || "нікого";
  }

  search.addEventListener("input", () => {
    const query = search.value.trim().toLocaleLowerCase("uk");
    let shown = 0;
    for (const option of options) {
      option.hidden = Boolean(query) && !option.dataset.search.includes(query) && !option.querySelector("input").checked;
      if (!option.hidden) shown++;
    }
    empty.hidden = shown > 0;
  });
  picker.addEventListener("change", refreshSummary);
  // «Пов'язати» біля розробника зі Steam / itch.io відмічає його у списку.
  for (const button of document.querySelectorAll("[data-link-developer]")) {
    button.addEventListener("click", () => {
      const input = options.map(option => option.querySelector("input")).find(item => item.value === button.dataset.linkDeveloper);
      if (!input) return;
      input.checked = true;
      refreshSummary();
      button.replaceWith(Object.assign(document.createElement("span"), {className: "muted", textContent: "Відмічено — збережи правку"}));
    });
  }
  // Enter у полі пошуку не повинен надсилати всю форму.
  search.addEventListener("keydown", event => { if (event.key === "Enter") event.preventDefault(); });
  refreshSummary();
})();

// Оцінки з інших джерел: додавання й видалення рядків, поля за шкалою, підпис з платформи.
(() => {
  const list = document.getElementById("ratings-list");
  const template = document.getElementById("rating-template");
  if (!list || !template) return;
  let next = Math.max(0, ...[...list.querySelectorAll('[name$=".label"]')].map(input => Number(/\[(\d+)\]/.exec(input.name)?.[1] ?? -1) + 1));
  const scaleKind = value => value === "votes" || value === "percent" ? value : "range";
  document.getElementById("add-rating")?.addEventListener("click", () => {
    const wrapper = document.createElement("div");
    wrapper.innerHTML = template.innerHTML.replaceAll("__INDEX__", String(next++));
    list.append(wrapper.firstElementChild);
  });
  list.addEventListener("click", event => {
    const button = event.target.closest("[data-remove-rating]");
    if (button) button.closest("[data-rating-row]")?.remove();
  });
  list.addEventListener("change", event => {
    const row = event.target.closest("[data-rating-row]");
    if (!row) return;
    if (event.target.matches("[data-rating-scale]")) row.dataset.scale = scaleKind(event.target.value);
    if (event.target.matches("[data-rating-platform]")) {
      const label = row.querySelector("[data-rating-label]");
      const previous = label.dataset.fromPlatform;
      // Підпис змінюється з платформою, доки його не правили вручну.
      if (!label.value || label.value === previous) {
        label.value = event.target.value ? event.target.selectedOptions[0].textContent : "";
        label.dataset.fromPlatform = label.value;
      }
    }
  });
})();
