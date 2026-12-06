const picker = document.querySelector("[data-target-picker]");
if (picker) {
  const search = picker.querySelector("[data-target-search]");
  const select = picker.elements.target;
  const fallback = picker.querySelector("button");
  const empty = picker.querySelector("[data-search-empty]");
  const allEntries = select.options[0].cloneNode(true);
  const originalGroups = [...select.querySelectorAll("optgroup")];
  const normalize = text => text.normalize("NFKC").toLocaleLowerCase("uk").replace(/[’ʼ]/g, "'");

  search.closest("label").hidden = false;
  fallback.hidden = true;
  select.addEventListener("change", () => picker.requestSubmit());
  search.addEventListener("input", () => {
    const terms = normalize(search.value.trim()).split(/\s+/).filter(Boolean);
    const activeValue = select.value;
    const groups = originalGroups.map(group => {
      const result = group.cloneNode(false);
      for (const entry of group.children) {
        const text = normalize(`${entry.textContent} ${entry.dataset.search ?? ""}`);
        if (terms.every(term => text.includes(term))) result.append(entry.cloneNode(true));
      }
      return result;
    }).filter(group => group.children.length);
    const placeholder = terms.length ? new Option("Обери зі знайдених записів", "", true, true) : allEntries.cloneNode(true);
    placeholder.disabled = terms.length > 0;
    select.replaceChildren(placeholder, ...groups);
    if ([...select.options].some(option => option.value === activeValue && !option.disabled)) {
      select.value = activeValue;
    } else {
      select.selectedIndex = 0;
    }
    select.disabled = !groups.length;
    empty.hidden = groups.length > 0;
  });
  picker.addEventListener("submit", event => {
    if (!search.value.trim() || select.value) return;
    const options = [...select.options].filter(option => !option.disabled);
    if (options.length === 1) select.value = options[0].value;
    else {
      event.preventDefault();
      if (!select.disabled) select.focus();
    }
  });
}

const fields = document.querySelector("[data-claim-fields]");
if (fields) {
  const reason = fields.elements.reason;
  const custom = fields.querySelector("[data-custom-fields]");
  function toggleCustom() {
    custom.hidden = reason.value !== "other";
    custom.open = !custom.hidden;
  }
  reason.addEventListener("change", toggleCustom);
  toggleCustom();
}
