// The scheduled check of the sources (npm run sync:auto, GitHub Actions on Mondays and Thursdays) and its local
// counterpart (npm run sync:local): which syncs run where, and the summary of a run for the pull request and Telegram.

/**
 * The steps, in order. where: «ci» runs on GitHub's servers, «local» on the editor's computer (npm run sync:local runs
 * every step). optional: on the servers the site may turn requests away (itch.io answers 429 to clouds): a failure is
 * expected there and points to the local run.
 */
export const syncSteps = [
  {id: "steam", label: "Steam: дати, мови, регіон, обкладинки", args: ["scripts/sync-steam-catalog.mjs"], where: ["ci", "local"], minutes: 25},
  {id: "steam-descriptions", label: "Steam: короткі описи", args: ["scripts/sync-steam-descriptions.mjs"], where: ["ci", "local"], minutes: 10},
  {id: "news-steam", label: "Steam: новини", args: ["scripts/sync-game-news.mjs", "--source", "steam"], where: ["ci", "local"], minutes: 10},
  {id: "ratings-steam", label: "Steam: оцінки", args: ["scripts/sync-ratings.mjs", "--source", "steam"], where: ["ci", "local"], minutes: 10},
  {id: "curator", label: "Куратор «Кривавий GameDev»", args: ["scripts/sync-steam-curator.mjs"], where: ["ci", "local"], minutes: 15,
    note: "На серверах — лише публічний список: відгуки на ігри для дорослих потребують входу в Steam (STEAM_LOGIN_SECURE у .env)."},
  {id: "kuli", label: "КУЛІ через «Ігровий пристанок»", args: ["scripts/sync-kuli.mjs"], where: ["ci", "local"], minutes: 5},
  // GRAVK turns GitHub's servers away (HTTP 403): only on the editor's computer.
  {id: "gravk", label: "GRAVK: сторінки ігор і розробників", args: ["scripts/sync-gravk.mjs"], where: ["local"], minutes: 15},
  {id: "itch-descriptions", label: "itch.io: описи", args: ["scripts/sync-itch-descriptions.mjs"], where: ["ci", "local"], minutes: 20, optional: true},
  {id: "news-itch", label: "itch.io: девлоги", args: ["scripts/sync-game-news.mjs", "--source", "itch"], where: ["ci", "local"], minutes: 20, optional: true},
  {id: "ratings-itch", label: "itch.io: оцінки", args: ["scripts/sync-ratings.mjs", "--source", "itch"], where: ["ci", "local"], minutes: 20, optional: true},
  {id: "ratings-dlsite", label: "DLsite: оцінки", args: ["scripts/sync-ratings.mjs", "--source", "dlsite"], where: ["local"], minutes: 10},
  {id: "ratings-f95", label: "F95zone: оцінки", args: ["scripts/sync-ratings.mjs", "--source", "f95zone"], where: ["local"], minutes: 15},
  {id: "links", label: "Перевірка посилань", args: ["scripts/check-links.mjs"], where: ["ci", "local"], minutes: 30},
  // New games into this computer's queue: itch.io, Steam bundles through «Ігровий пристанок», developers' Steam pages (with the login).
  {id: "discovery", label: "Пошук нових ігор", args: ["scripts/discover-games.mjs"], where: ["local"], minutes: 30},
  {id: "suggestions", label: "Пропозиції відвідувачів", args: ["scripts/suggestions-sync.mjs"], where: ["local"], minutes: 5},
  {id: "queue", label: "Редакторська черга", args: ["scripts/review-queue.mjs", "build"], where: ["local"], minutes: 5},
];

export const stepsFor = where => syncSteps.filter(step => step.where.includes(where));

/** Files a run may change and how they reach the site: directly after the merge, or through the editor's queue. */
const direct = [
  "data/external/game-news.json", "data/external/game-ratings.json", "data/external/kuli.json", "data/external/steam-curator.json",
  "data/external/gravk.json",
];
const report = ["data/reports/link-check.json"];

/** Changed files (paths from `git status --porcelain`) by what they mean for the editor. */
export function sortChanges(paths) {
  const groups = {direct: [], queue: [], report: [], outside: [], datesOnly: []};
  for (const path of paths) {
    if (direct.includes(path)) groups.direct.push(path);
    else if (report.includes(path)) groups.report.push(path);
    else if (path.startsWith("data/")) groups.queue.push(path);
    else groups.outside.push(path);
  }
  return groups;
}

/** Keys that only say when a source was read: a file where nothing else changed brings nothing new. */
const dateKeys = /^\s*"(checkedAt|fetchedAt|observedAt|lastCheckedAt|generatedAt|startedAt)"\s*:/;

/** Whether a file's `git diff --unified=0` changes nothing but the dates of reading. */
export function onlyCheckDates(diff) {
  const lines = diff.split("\n").filter(line => /^[+-]/.test(line) && !/^(\+\+\+|---)( |$)/.test(line));
  return lines.length > 0 && lines.every(line => dateKeys.test(line.slice(1)));
}

/** Whether a run brings anything for the site or the editor: a changed file of data/ beyond the dates of reading. */
export const hasNews = changes => [...changes.direct, ...changes.queue, ...changes.report].some(path => !changes.datesOnly?.includes(path));

/** Paths out of `git status --porcelain` lines (renames give the new path). */
export const porcelainPaths = text => text.split("\n").filter(Boolean)
  .map(line => line.slice(3).split(" -> ").pop().replace(/^"|"$/g, ""));

const minutes = ms => (ms < 60000 ? `${Math.max(1, Math.round(ms / 1000))} с` : `${Math.round(ms / 60000)} хв`);
const stateText = step => (step.ok ? "✅ готово" : step.timedOut ? "⏱ перевищено час" : step.optional ? "⚠️ не вдалося (очікувано на серверах)" : "❌ помилка");

/**
 * The summary of a run, as Markdown for the pull request and GitHub's job page.
 * @param {{where: string, startedAt: string, steps: any[], changes: ReturnType<typeof sortChanges>, candidates: any[], linksBroken?: boolean, checks?: Record<string, string>}} run
 */
export function summaryMarkdown(run) {
  const lines = [`Перевірка джерел · ${run.startedAt.slice(0, 10)} · ${run.where === "ci" ? "сервери GitHub" : "локально"}`, ""];
  lines.push("| Джерело | Результат | Час |", "| --- | --- | --- |");
  for (const step of run.steps) lines.push(`| ${step.label} | ${stateText(step)} | ${minutes(step.ms)} |`);
  const datesOnly = run.changes.datesOnly ?? [];
  const news = path => !datesOnly.includes(path);
  const now = run.changes.direct.filter(news);
  const queue = run.changes.queue.filter(news);
  const reports = run.changes.report.filter(news);
  const {outside} = run.changes;
  lines.push("", "**Що змінилося**", "");
  if (!now.length && !queue.length && !reports.length) lines.push("- Нічого нового.");
  if (now.length) lines.push(`- Після злиття одразу на сайті: ${now.map(path => `\`${path}\``).join(", ")}.`);
  if (queue.length) {
    lines.push(`- Знімки для редакторської черги (${queue.length}): після оновлення гілки переглянь правки в панелі — \`npm run admin:local\` → http://127.0.0.1:4311/.`);
  }
  if (reports.length) lines.push("- Стан перевірки посилань: `data/reports/link-check.json`.");
  if (datesOnly.length) lines.push(`- Лише дата перевірки: ${datesOnly.map(path => `\`${path}\``).join(", ")}.`);
  if (outside.length) lines.push(`- ⚠️ Змінилося поза \`data/\` (до pull request не додано): ${outside.map(path => `\`${path}\``).join(", ")}.`);
  if (run.checks && Object.keys(run.checks).length) {
    lines.push("", "**Перевірки**", "", ...Object.entries(run.checks).map(([name, outcome]) => `- ${name}: ${outcome === "success" ? "✅" : "❌"}`));
  }
  lines.push("", "**Посилання**", "");
  if (run.linksBroken) lines.push("- ⚠️ Забагато посилань не відкрилося за раз — схоже на збій мережі; ці невдачі не враховано.");
  if (run.candidates.length) {
    lines.push(`- Кандидати в «не працює» (не відкрилися кілька перевірок поспіль) — познач у редакторі гри чи розробника (http://127.0.0.1:4311/game-editor):`);
    for (const item of run.candidates) {
      lines.push(`  - ${item.url} — ${item.note}; ${item.where.map(place => `${place.name}${place.kind === "material" ? ` (матеріал «${place.label}»)` : ""}`).join(", ")}`);
    }
  } else if (!run.linksBroken) lines.push("- Кандидатів у «не працює» немає.");
  const failed = run.steps.filter(step => !step.ok);
  if (failed.length) {
    lines.push("", "**Невдалі кроки**", "");
    for (const step of failed) {
      lines.push(`<details><summary>${step.label}</summary>`, "", "```", ...step.tail, "```", "", "</details>");
    }
    if (failed.some(step => step.optional) && run.where === "ci") lines.push("", "Джерела з ⚠️ можна оновити на своєму комп'ютері: `npm run sync:local`.");
  }
  const notes = run.steps.filter(step => step.note).map(step => `- ${step.label}: ${step.note}`);
  if (notes.length) lines.push("", "**Примітки**", "", ...notes);
  return `${lines.join("\n")}\n`;
}

/** A short plain-text note for the moderator's Telegram. */
export function telegramText(run, pullUrl) {
  const failed = run.steps.filter(step => !step.ok);
  const news = path => !(run.changes.datesOnly ?? []).includes(path);
  const direct = run.changes.direct.filter(news).length;
  const queue = run.changes.queue.filter(news).length;
  const changed = direct + queue + run.changes.report.filter(news).length;
  return [
    `Перевірка джерел ${run.startedAt.slice(0, 10)}`,
    changed ? `Змінено файлів: ${changed} (на сайт одразу: ${direct}, для черги: ${queue}).` : "Нового немає.",
    run.candidates.length ? `Кандидатів у «не працює»: ${run.candidates.length}.` : "",
    failed.length ? `Не вдалося: ${failed.map(step => step.label).join("; ")}.` : "Усі джерела відповіли.",
    run.checks && Object.values(run.checks).some(outcome => outcome !== "success") ? "⚠️ Перевірки даних не пройшли — подивись pull request." : "",
    pullUrl ?? "",
  ].filter(Boolean).join("\n");
}
