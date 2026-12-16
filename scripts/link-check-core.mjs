// Whether the catalog's links still open: the public working links of games and developers and the materials about
// them. A check only reports: a link becomes a candidate for «не працює» after failing on several runs in a row,
// and an editor marks it in the panel. The state between runs is kept in data/reports/link-check.json.
export const linkCheckPath = "data/reports/link-check.json";
/** Runs in a row a link must fail on before it is a candidate: one failure is often a site's bad moment. */
export const deadAfter = 2;
export const userAgent = "Mozilla/5.0 (compatible; LinkCheck/1.0)";

const hostOf = url => URL.parse(url)?.hostname.replace(/^www\./, "") ?? "";

/**
 * Sites whose pages cannot be told apart from missing ones without signing in or running their scripts, or that turn
 * automated requests away: they are not checked.
 */
const unverifiable = [
  [/^(x|twitter)\.com$/, "X віддає сторінку й для неіснуючих профілів"],
  [/(^|\.)instagram\.com$/, "Instagram вимагає входу"],
  [/^t\.me$/, "Telegram віддає сторінку й для неіснуючих каналів"],
  [/^bsky\.app$/, "Bluesky віддає сторінку й для неіснуючих профілів"],
  [/(^|\.)f95zone\.to$/, "F95zone перевіряє відвідувачів"],
  [/^vk\.(com|ru)$/, "VK вимагає входу"],
  [/(^|\.)facebook\.com$/, "Facebook вимагає входу"],
];

/** How a link is checked: skipped (with why), through Discord's API for an invite, or by opening the page. */
export function checkPlan(url) {
  const parsed = URL.parse(url);
  if (!parsed || !/^https?:$/.test(parsed.protocol)) return {skip: "Не адреса сторінки"};
  const host = hostOf(url);
  const rule = unverifiable.find(([pattern]) => pattern.test(host));
  if (rule) return {skip: rule[1]};
  const invite = host === "discord.gg" ? parsed.pathname.split("/")[1]
    : (host === "discord.com" || host === "discordapp.com") && parsed.pathname.startsWith("/invite/") ? parsed.pathname.split("/")[2] : null;
  if (invite) return {kind: "discord-invite", request: `https://discord.com/api/v10/invites/${encodeURIComponent(invite)}`};
  if (host === "discord.com" || host === "discordapp.com") return {skip: "Профіль Discord видно лише після входу"};
  return {kind: "page", request: url};
}

const steamPages = /^\/(app|developer|publisher|curator|franchise)\//;

/**
 * What an answer says: ok, dead (the page is gone) or unsure (the site did not let us know: 403, 429, 5xx, a timeout).
 * @param {{kind: string, request: string}} plan
 * @param {{status?: number, finalUrl?: string, error?: {code?: string, name?: string, message?: string}}} answer
 */
export function classify(plan, {status, finalUrl, error}) {
  if (error) {
    const code = error.code ?? error.cause?.code;
    if (code === "ENOTFOUND") return {result: "dead", note: "Домену не існує"};
    if (error.name === "TimeoutError" || error.name === "AbortError") return {result: "unsure", note: "Сайт не відповів вчасно"};
    return {result: "unsure", note: `Помилка з'єднання${code ? ` (${code})` : ""}`};
  }
  if (plan.kind === "discord-invite") {
    if (status === 200) return {result: "ok"};
    if (status === 404) return {result: "dead", note: "Запрошення Discord недійсне"};
    return {result: "unsure", note: `Discord відповів HTTP ${status}`};
  }
  if (status === 404 || status === 410) return {result: "dead", note: `HTTP ${status}`};
  if (status >= 200 && status < 400) {
    // Steam sends a page that is gone to its home page.
    const from = URL.parse(plan.request);
    const to = finalUrl ? URL.parse(finalUrl) : null;
    if (from && to && hostOf(plan.request) === "store.steampowered.com" && steamPages.test(from.pathname) && to.pathname === "/") {
      return {result: "dead", note: "Steam перенаправив на головну: сторінки немає (або вона закрита в регіоні перевірки)"};
    }
    return {result: "ok"};
  }
  return {result: "unsure", note: `HTTP ${status}`};
}

/** Opens a link as planned; the body is not read. */
export async function checkUrl(plan, {fetcher = fetch, timeout = 15000} = {}) {
  try {
    const response = await fetcher(plan.request, {
      redirect: "follow", signal: AbortSignal.timeout(timeout),
      headers: {"user-agent": userAgent, accept: plan.kind === "discord-invite" ? "application/json" : "text/html,*/*;q=0.8"},
    });
    await response.body?.cancel().catch(() => {});
    return classify(plan, {status: response.status, finalUrl: response.url});
  } catch (error) {
    return classify(plan, {error});
  }
}

/**
 * The links to check: public working links of games and developers, and materials, each address once with
 * every place it is in.
 */
export function linkTargets(games, developers, materials = []) {
  const targets = new Map();
  const add = (url, place) => {
    const entry = targets.get(url) ?? {url, where: []};
    entry.where.push(place);
    targets.set(url, entry);
  };
  const working = links => (links ?? []).filter(link => link.public !== false && !link.inactive);
  for (const game of games) for (const link of working(game.links)) {
    add(link.url, {kind: "game", id: game.id, name: game.title || game.originalTitle || game.id, label: link.label || hostOf(link.url)});
  }
  for (const developer of developers) for (const link of working(developer.links)) {
    add(link.url, {kind: "developer", id: developer.id, name: developer.name, label: link.label || hostOf(link.url)});
  }
  for (const material of materials) {
    const subject = material.gameId ? games.find(game => game.id === material.gameId) : developers.find(item => item.id === material.developerId);
    add(material.url, {
      kind: "material", id: material.id, label: material.title,
      name: subject ? (subject.title || subject.originalTitle || subject.name || subject.id) : "",
    });
  }
  return [...targets.values()];
}

/** A link's state after a check: failures in a row and since when the result holds. */
export function nextState(previous, {result, note}, today) {
  const failures = result === "dead" ? (previous?.result === "dead" ? previous.failures : 0) + 1 : 0;
  const since = previous?.result === result ? previous.since : today;
  return {result, ...(note ? {note} : {}), failures, since};
}

/**
 * A run where too many links failed at once says more about the network of the machine than about the sites (a broken
 * DNS, a blocked host): its failures do not count.
 */
export function guardRun(results, {share = 0.3, minimum = 5} = {}) {
  const checked = [...results.values()].filter(outcome => outcome.result !== "skipped");
  const dead = checked.filter(outcome => outcome.result === "dead").length;
  if (dead < minimum || dead <= checked.length * share) return {results, broken: false};
  const note = `Забагато невдач за один запуск (${dead} із ${checked.length}) — схоже на збій мережі, не враховано`;
  return {broken: true, results: new Map([...results].map(([url, outcome]) => [url, outcome.result === "dead" ? {result: "unsure", note} : outcome]))};
}

/** Links that failed often enough to be marked «не працює». */
export const deadCandidates = entries => Object.entries(entries)
  .filter(([, entry]) => entry.result === "dead" && entry.failures >= deadAfter)
  .map(([url, entry]) => ({url, ...entry}));

/**
 * Checks the targets: one request at a time per site with a pause, a few sites at once.
 * @param {{url: string, where: object[]}[]} targets
 */
export async function checkTargets(targets, {fetcher = fetch, pause = ms => new Promise(done => setTimeout(done, ms)), gap = 1500, sites = 4, onResult = () => {}} = {}) {
  const results = new Map();
  const byHost = new Map();
  for (const target of targets) {
    const plan = checkPlan(target.url);
    if (plan.skip) {
      results.set(target.url, {result: "skipped", note: plan.skip});
      continue;
    }
    const host = hostOf(plan.request);
    byHost.set(host, [...(byHost.get(host) ?? []), {target, plan}]);
  }
  const queues = [...byHost.values()];
  async function worker() {
    for (let queue = queues.shift(); queue; queue = queues.shift()) {
      for (const [index, {target, plan}] of queue.entries()) {
        if (index) await pause(gap);
        const outcome = await checkUrl(plan, {fetcher});
        results.set(target.url, outcome);
        onResult(target, outcome);
      }
    }
  }
  await Promise.all(Array.from({length: Math.min(sites, queues.length)}, worker));
  return results;
}
