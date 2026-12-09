// The cover block of the game editor: previews follow the addresses, a click on the full image (or the arrow keys)
// sets the point kept in the 2:3 frame, the slider sets the zoom. The server checks everything again on save.
(() => {
  const root = document.querySelector("[data-cover-editor]");
  if (!root) return;
  const sources = ["local", "steam", "itch"];
  const use = root.querySelector("[data-cover-use]");
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const round = value => Math.round(value * 10) / 10;

  function frameStyle(x, y, zoom) {
    return `object-position:${x}% ${y}%${zoom !== 1 ? `;transform:scale(${zoom});transform-origin:${x}% ${y}%` : ""}`;
  }

  function block(source) { return root.querySelector(`[data-cover-source="${source}"]`); }

  function update(card) {
    const url = card.querySelector("[data-cover-url]").value.trim();
    const x = clamp(Number(card.querySelector("[data-cover-x]").value) || 0, 0, 100);
    const y = clamp(Number(card.querySelector("[data-cover-y]").value) || 0, 0, 100);
    const zoom = clamp(Number(card.querySelector("[data-cover-zoom]").value) || 1, 1, 3);
    const full = card.querySelector("[data-cover-full]");
    const result = card.querySelector(".cover-result");
    let image = full.querySelector("[data-cover-image]");
    let framed = result.querySelector("[data-cover-result]");
    if (url) {
      if (!image) {
        full.querySelector("[data-cover-image-empty]")?.remove();
        image = Object.assign(document.createElement("img"), {alt: "", referrerPolicy: "no-referrer"});
        image.dataset.coverImage = "";
        full.prepend(image);
      }
      if (!framed) {
        framed = Object.assign(document.createElement("img"), {alt: "", referrerPolicy: "no-referrer"});
        framed.dataset.coverResult = "";
        result.append(framed);
      }
      // A local path is served by this panel from public/covers/, like the site does in development.
      if (image.getAttribute("src") !== url) { image.src = url; framed.src = url; }
      framed.setAttribute("style", frameStyle(x, y, zoom));
    } else {
      image?.remove();
      framed?.remove();
      if (!full.querySelector("[data-cover-image-empty]")) {
        const empty = Object.assign(document.createElement("div"), {className: "cover-empty", textContent: "Немає зображення"});
        empty.dataset.coverImageEmpty = "";
        full.prepend(empty);
      }
    }
    card.querySelector("[data-cover-x-out]").textContent = `${x}%`;
    card.querySelector("[data-cover-y-out]").textContent = `${y}%`;
    card.querySelector("[data-cover-zoom-out]").textContent = `×${zoom}`;
    const dot = card.querySelector("[data-cover-dot]");
    dot.hidden = !url;
    dot.style.left = `${x}%`;
    dot.style.top = `${y}%`;
    full.setAttribute("aria-valuetext", `${x}% × ${y}%`);
  }

  function markShown() {
    const filled = sources.filter(source => block(source).querySelector("[data-cover-url]").value.trim());
    const shown = use.value && filled.includes(use.value) ? use.value : filled[0];
    for (const source of sources) {
      const card = block(source);
      const filledHere = filled.includes(source);
      card.toggleAttribute("data-shown", source === shown);
      card.querySelector("[data-cover-state]").textContent = source === shown ? "показується" : filledHere ? "запасна" : "";
    }
  }

  function setPoint(card, x, y) {
    card.querySelector("[data-cover-x]").value = round(clamp(x, 0, 100));
    card.querySelector("[data-cover-y]").value = round(clamp(y, 0, 100));
    update(card);
  }

  for (const source of sources) {
    const card = block(source);
    const full = card.querySelector("[data-cover-full]");
    card.querySelector("[data-cover-url]").addEventListener("input", () => { update(card); markShown(); });
    for (const input of card.querySelectorAll("[data-cover-x],[data-cover-y],[data-cover-zoom]"))
      input.addEventListener("input", () => update(card));
    full.addEventListener("click", event => {
      const image = full.querySelector("[data-cover-image]");
      if (!image) return;
      const box = image.getBoundingClientRect();
      setPoint(card, (event.clientX - box.left) / box.width * 100, (event.clientY - box.top) / box.height * 100);
    });
    full.addEventListener("keydown", event => {
      const step = event.shiftKey ? 10 : 2;
      const moves = {ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step]};
      if (!moves[event.key] || !full.querySelector("[data-cover-image]")) return;
      event.preventDefault();
      const x = Number(card.querySelector("[data-cover-x]").value) || 0;
      const y = Number(card.querySelector("[data-cover-y]").value) || 0;
      setPoint(card, x + moves[event.key][0], y + moves[event.key][1]);
    });
    card.querySelector("[data-cover-reset]").addEventListener("click", () => {
      card.querySelector("[data-cover-zoom]").value = 1;
      setPoint(card, 50, 50);
    });
  }
  use.addEventListener("change", markShown);
})();
