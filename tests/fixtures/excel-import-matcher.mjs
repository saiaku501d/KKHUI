// Чисті функції попереднього зіставлення. Не читають і не записують файлів.

export function nameKey(value) {
  return String(value ?? "")
    .normalize("NFKC")
    .toLocaleLowerCase("uk-UA")
    .replace(/[\u200b-\u200d\ufeff]/g, "")
    .replace(/\s+/gu, " ")
    .trim();
}

// Лише пошук можливих збігів. НЕ є доказом ідентичності.
export function looseKey(value) {
  return nameKey(value).replace(/[\p{P}\p{S}\s]+/gu, "");
}

function appendIndex(index, key, entity, evidence) {
  if (!key) return;
  const group = index.get(key) ?? new Map();
  if (!group.has(entity.id)) group.set(entity.id, { entity, evidence: new Set() });
  group.get(entity.id).evidence.add(evidence);
  index.set(key, group);
}

function buildDeveloperIndex(developers) {
  const exact = new Map();
  const loose = new Map();
  for (const dev of developers) {
    appendIndex(exact, nameKey(dev.name), dev, "основна назва");
    appendIndex(loose, looseKey(dev.name), dev, "схожа основна назва");
    for (const alias of (dev.aliases ?? [])) {
      const name = typeof alias === "string" ? alias : alias?.name;
      appendIndex(exact, nameKey(name), dev, "підтверджений псевдонім");
      appendIndex(loose, looseKey(name), dev, "схожий псевдонім");
    }
  }
  return { exact, loose };
}

function buildGameIndex(games) {
  const titles = new Map();
  const loose = new Map();
  const steam = new Map();
  for (const game of games) {
    for (const field of ["title", "originalTitle"]) {
      appendIndex(titles, nameKey(game[field]), game, field === "title" ? "українська назва" : "оригінальна назва");
      appendIndex(loose, looseKey(game[field]), game, "схожа назва");
    }
    const appId = normalizeSteamId(game.steam?.appId);
    if (appId) appendIndex(steam, appId, game, "Steam AppID");
  }
  return { titles, loose, steam };
}

export function normalizeSteamId(value) {
  const text = String(value ?? "").trim();
  if (!text) return "";
  const match = text.match(/^https?:\/\/(?:store\.steampowered\.com|steamcommunity\.com)\/app\/(\d+)(?:[/?#]|$)/i);
  const numeric = match?.[1] ?? text;
  if (!/^\d{1,12}$/.test(numeric)) return null;
  return numeric.replace(/^0+(?=\d)/, "");
}

function entries(map, key) {
  return [...(map.get(key)?.values() ?? [])];
}

function uniqueEntries(...groups) {
  const byId = new Map();
  for (const group of groups) {
    for (const entry of group) {
      const prev = byId.get(entry.entity.id);
      if (!prev) byId.set(entry.entity.id, { entity: entry.entity, evidence: new Set(entry.evidence) });
      else for (const evidence of entry.evidence) prev.evidence.add(evidence);
    }
  }
  return [...byId.values()];
}

function gameCandidate(entry) {
  const game = entry.entity;
  return {
    id: game.id,
    slug: game.slug,
    title: game.title || game.originalTitle || "(без назви)",
    originalTitle: game.originalTitle || "",
    appId: game.steam?.appId ?? null,
    evidence: [...entry.evidence],
  };
}

function developerCandidate(entry) {
  const dev = entry.entity;
  return {
    id: dev.id,
    slug: dev.slug,
    name: dev.name,
    type: dev.type ?? "unknown",
    evidence: [...entry.evidence],
  };
}

export function matchGame(row, index) {
  const rawAppId = String(row.steamAppId ?? "").trim();
  const appId = normalizeSteamId(rawAppId);
  const notes = [];
  if (rawAppId && appId === null) notes.push("Некоректний Steam AppID або URL Steam.");

  const exactTitle = uniqueEntries(
    entries(index.titles, nameKey(row.title)),
    entries(index.titles, nameKey(row.originalTitle)),
  );
  const looseTitle = uniqueEntries(
    entries(index.loose, looseKey(row.title)),
    entries(index.loose, looseKey(row.originalTitle)),
  );
  const exactSteam = appId ? entries(index.steam, appId) : [];
  const combined = uniqueEntries(exactSteam, exactTitle, looseTitle);

  if (!row.title && !row.originalTitle && !appId) {
    return { status: "missing", reason: "Не вказано назви гри або Steam AppID.", candidates: [], notes };
  }

  if (rawAppId && appId === null) {
    return { status: "review", reason: "Steam AppID потрібно перевірити вручну.", candidates: combined.map(gameCandidate), notes };
  }

  if (exactSteam.length > 1) {
    return { status: "review", reason: "Один Steam AppID належить кільком записам каталогу.", candidates: combined.map(gameCandidate), notes };
  }
  if (exactSteam.length === 1) {
    const appMatch = exactSteam[0].entity.id;
    if (exactTitle.some(entry => entry.entity.id !== appMatch)) {
      return { status: "review", reason: "Steam AppID та назва вказують на різні ігри.", candidates: combined.map(gameCandidate), notes };
    }
    if ((row.title || row.originalTitle) && !exactTitle.some(entry => entry.entity.id === appMatch)) {
      notes.push("Назва в Excel відрізняється від обох назв у каталозі. Перевір перед підтвердженням.");
    }
    return { status: "matched", reason: "Точний збіг Steam AppID.", candidates: exactSteam.map(gameCandidate), notes };
  }
  if (exactTitle.length === 1) {
    const candidate = exactTitle[0].entity;
    const existingId = normalizeSteamId(candidate.steam?.appId);
    if (appId && existingId && existingId !== appId) {
      return { status: "review", reason: "Назва збігається, але Steam AppID відрізняється.", candidates: exactTitle.map(gameCandidate), notes };
    }
    if (appId && !existingId) notes.push("У каталозі цієї гри Steam AppID ще не зазначений.");
    return { status: "matched", reason: "Точний збіг назви гри.", candidates: exactTitle.map(gameCandidate), notes };
  }
  if (exactTitle.length > 1) {
    return { status: "review", reason: "Назва відповідає кільком іграм у каталозі.", candidates: exactTitle.map(gameCandidate), notes };
  }
  if (looseTitle.length > 0) {
    return { status: "review", reason: "Схожа назва. Автоматично не об'єднуємо.", candidates: looseTitle.map(gameCandidate), notes };
  }
  return { status: "new", reason: "Не знайдено підтверджених збігів у каталозі.", candidates: [], notes };
}

export function matchDeveloper(name, index) {
  const exact = entries(index.exact, nameKey(name));
  if (!nameKey(name)) {
    return { name, status: "missing", reason: "Назва розробника порожня.", candidates: [] };
  }
  if (exact.length === 1) {
    return { name, status: "matched", reason: `Збіг: ${[...exact[0].evidence].join(", ")}.`, candidates: exact.map(developerCandidate) };
  }
  if (exact.length > 1) {
    return { name, status: "review", reason: "Одна назва/псевдонім належить кільком сутностям.", candidates: exact.map(developerCandidate) };
  }
  const loose = entries(index.loose, looseKey(name));
  if (loose.length) {
    return { name, status: "review", reason: "Схожа назва чи форматування — потрібне підтвердження.", candidates: loose.map(developerCandidate) };
  }
  return { name, status: "new", reason: "Немає збігу; можливий новий розробник.", candidates: [] };
}

export function splitDeveloperNames(value, separator = ";") {
  const text = String(value ?? "").trim();
  if (!text) return [];
  if (!separator || typeof separator !== "string") throw new Error("developerSeparator має бути непорожнім рядком.");
  return [...new Set(text.split(separator).map(s => s.trim()).filter(Boolean))];
}

export function analyzeRows(sourceRows, games, developers) {
  if (![sourceRows, games, developers].every(Array.isArray)) throw new Error("Некоректні масиви для аналізу.");
  const gamesIndex = buildGameIndex(games);
  const devIndex = buildDeveloperIndex(developers);
  const seenSource = new Map();
  const rows = sourceRows.map(row => {
    const gameMatch = matchGame(row, gamesIndex);
    const developerMatches = (row.developerNames ?? []).map(name => matchDeveloper(name, devIndex));
    const warnings = [];
    if (!developerMatches.length) warnings.push("Немає імені розробника — зв'язки не створюватимуться.");
    const appId = normalizeSteamId(row.steamAppId);
    const titleKey = nameKey(row.originalTitle || row.title);
    const sourceKey = appId || (titleKey ? `title:${titleKey}` : null);
    if (sourceKey) {
      const previous = seenSource.get(sourceKey);
      if (previous) warnings.push(`Можливий повтор рядка Excel №${previous}. Якщо гра має кількох розробників, перевір групування.`);
      else seenSource.set(sourceKey, row.rowNumber);
    }
    return { ...row, gameMatch, developerMatches, warnings };
  });
  const counts = {
    total: rows.length,
    games: { matched: 0, review: 0, new: 0, missing: 0 },
    developers: { matched: 0, review: 0, new: 0, missing: 0 },
    rowsWithWarnings: 0,
  };
  for (const row of rows) {
    counts.games[row.gameMatch.status]++;
    for (const match of row.developerMatches) counts.developers[match.status]++;
    if (row.warnings.length || row.gameMatch.notes.length) counts.rowsWithWarnings++;
  }
  return { summary: counts, rows };
}
