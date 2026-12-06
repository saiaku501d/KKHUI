import { randomBytes } from "node:crypto";

// Єдина логіка для консольного генератора та локальної адмінпанелі.
const chars = {
  а: "a", б: "b", в: "v", г: "h", ґ: "g", д: "d", е: "e",
  є: "ye", ж: "zh", з: "z", и: "y", і: "i", ї: "yi", й: "y",
  к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r",
  с: "s", т: "t", у: "u", ф: "f", х: "kh", ц: "ts",
  ч: "ch", ш: "sh", щ: "shch", ь: "", ю: "yu", я: "ya",
  ё: "yo", ы: "y", э: "e", ъ: "",
};

export function slugify(value) {
  const latin = [...value.normalize("NFKD").toLowerCase()]
    .map((character) => chars[character] ?? character)
    .join("");

  return latin
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/['’ʼ`]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function generateIdentifiers(kind, name, records) {
  if (!["game", "developer"].includes(kind)) {
    throw new Error(`Непідтримуваний тип: ${kind}`);
  }
  if (!Array.isArray(records)) throw new Error("Очікується масив записів.");
  const usedIds = new Set(records.map(record => record.id));
  const usedSlugs = new Set(records.map(record => record.slug));

  const base = slugify(String(name || "").trim()) || kind;
  // Стабільний людськочитний ID: тип + фрагмент назви + 64 біти випадковості.
  // Суфікс не хеш від назви: дві однойменні сутності мають незалежні ID.
  const stem = base.slice(0, 36).replace(/-+$/g, "") || kind;
  let id;
  do {
    id = `${kind === "game" ? "game" : "dev"}-${stem}-${randomBytes(8).toString("hex")}`;
  } while (usedIds.has(id));

  let slug = base;
  let number = 2;
  while (usedSlugs.has(slug)) slug = `${base}-${number++}`;

  return { id, slug };
}
