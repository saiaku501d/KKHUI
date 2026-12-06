// Превʼю аватара оновлюється одразу під час введення адреси. Остаточну перевірку робить сервер.
(() => {
  const input = document.getElementById("dev-avatar");
  const preview = document.querySelector("[data-avatar-preview]");
  if (!input || !preview) return;
  const allowed = value => /^https:\/\/i\.postimg\.cc\/[^/]+\/[^/]+\.(?:jpe?g|png|webp|gif)(?:\?t=\d+)?$/i.test(value)
    || /^\/avatars\/[a-z0-9_./-]+\.(?:jpe?g|png|webp|gif)$/i.test(value);
  const update = () => {
    const value = input.value.trim();
    preview.hidden = !allowed(value);
    if (!preview.hidden && preview.getAttribute("src") !== value) preview.src = value;
  };
  preview.addEventListener("error", () => { preview.hidden = true; });
  input.addEventListener("input", update);
  update();
})();

// Додавання і видалення посилань розробника. Перевірка даних виконується сервером.
(() => {
  const list = document.getElementById("dev-links-list");
  const button = document.getElementById("dev-add-link");
  const template = document.getElementById("dev-link-template");
  if (!list || !button || !template) return;

  let index = Math.max(0, ...[...list.querySelectorAll('[data-dev-link-row] input[name$=".id"]')]
    .map(input => Number(/\[(\d+)\]/.exec(input.name)?.[1] ?? -1) + 1));

  button.addEventListener("click", () => {
    const wrapper = document.createElement("div");
    wrapper.innerHTML = template.innerHTML
      .replaceAll("__INDEX__", String(index++))
      .replaceAll("__NEW_LINK_ID__", `link-${crypto.randomUUID()}`);
    if (wrapper.firstElementChild) list.append(wrapper.firstElementChild);
  });

  list.addEventListener("click", event => {
    const trigger = event.target.closest("[data-dev-remove]");
    if (trigger) trigger.closest("[data-dev-link-row]")?.remove();
  });

  const aliases = document.getElementById("dev-aliases-list");
  const addAlias = document.getElementById("dev-add-alias");
  const aliasTemplate = document.getElementById("dev-alias-template");
  if (!aliases || !addAlias || !aliasTemplate) return;

  let aliasIndex = Math.max(0, ...[...aliases.querySelectorAll('[data-dev-alias-row] input[name$=".name"]')]
    .map(input => Number(/\[(\d+)\]/.exec(input.name)?.[1] ?? -1) + 1));

  addAlias.addEventListener("click", () => {
    const wrapper = document.createElement("div");
    wrapper.innerHTML = aliasTemplate.innerHTML.replaceAll("__INDEX__", String(aliasIndex++));
    if (wrapper.firstElementChild) aliases.append(wrapper.firstElementChild);
  });

  aliases.addEventListener("click", event => {
    const trigger = event.target.closest("[data-dev-alias-remove]");
    if (trigger) trigger.closest("[data-dev-alias-row]")?.remove();
  });

  document.addEventListener("admin:draft-rows-restored", () => {
    index = Math.max(index, ...[...list.querySelectorAll('input[name$=".id"]')]
      .map(input => Number(/\[(\d+)\]/.exec(input.name)?.[1] ?? -1) + 1));
    aliasIndex = Math.max(aliasIndex, ...[...aliases.querySelectorAll('input[name$=".name"]')]
      .map(input => Number(/\[(\d+)\]/.exec(input.name)?.[1] ?? -1) + 1));
  });
})();
