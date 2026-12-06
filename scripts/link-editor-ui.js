// Link rows in the game and developer editors: the platform is detected from the URL, the label defaults to the
// platform name, and the collapsed row title follows the fields. The server repeats all checks.
(() => {
  const source = document.querySelector("[data-platforms]");
  if (!source) return;
  let platforms = [];
  try { platforms = JSON.parse(source.dataset.platforms); } catch { return; }
  const byKey = new Map(platforms.map(item => [item.key, item]));

  function detect(url) {
    let host;
    try { host = new URL(url).hostname.toLowerCase().replace(/^www\./, ""); } catch { return undefined; }
    return platforms.find(item => item.hosts.some(entry => host === entry || host.endsWith(`.${entry}`)))?.key;
  }

  function shortUrl(url) {
    try {
      const page = new URL(url);
      return page.hostname.replace(/^www\./, "") + (page.pathname === "/" ? "" : page.pathname);
    } catch { return ""; }
  }

  function field(row, name) {
    return row.querySelector(`[data-link-${name}]`);
  }

  function refreshSummary(row) {
    const label = field(row, "label")?.value.trim();
    const platform = byKey.get(field(row, "platform")?.value)?.name;
    const text = [label || platform || "Нове посилання", shortUrl(field(row, "url")?.value.trim() ?? "")].filter(Boolean).join(" · ");
    const summary = field(row, "summary");
    if (summary) summary.textContent = text;
    const hidden = field(row, "hidden");
    if (hidden) hidden.hidden = field(row, "public")?.checked ?? true;
  }

  // The label and the «can be obtained here» switch follow the platform until the editor changes them by hand.
  function applyPlatform(row) {
    const platform = byKey.get(field(row, "platform").value);
    const label = field(row, "label");
    const auto = row.dataset.autoLabel ?? (label.value === "" ? "" : undefined);
    if (platform && platform.key !== "other" && (label.value.trim() === "" || label.value === auto)) {
      label.value = platform.name;
      row.dataset.autoLabel = platform.name;
      label.dispatchEvent(new Event("input", {bubbles: true}));
    }
    const distribution = field(row, "distribution");
    if (distribution && platform && row.dataset.distributionTouched !== "yes" && row.hasAttribute("data-new-link")) {
      distribution.checked = platform.group === "store";
    }
  }

  document.addEventListener("input", event => {
    const row = event.target.closest("[data-link-editor]");
    if (!row) return;
    if (event.target.matches("[data-link-url]")) {
      const key = detect(event.target.value.trim());
      const select = field(row, "platform");
      if (key && (select.value === "" || select.value === row.dataset.autoPlatform)) {
        select.value = key;
        row.dataset.autoPlatform = key;
        applyPlatform(row);
      }
    } else if (event.target.matches("[data-link-platform]")) {
      applyPlatform(row);
    } else if (event.target.matches("[data-link-distribution]")) {
      row.dataset.distributionTouched = "yes";
    }
    refreshSummary(row);
  });
  document.addEventListener("change", event => {
    const row = event.target.closest("[data-link-editor]");
    if (row) refreshSummary(row);
  });
  for (const row of document.querySelectorAll("[data-link-editor]")) refreshSummary(row);
})();
