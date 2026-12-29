// npm run sync:auto -- --ci | npm run sync:local: runs the syncs of the sources one after another, each with a time
// limit; a failed one does not stop the rest (as before, a source that failed keeps its last data). Writes the summary
// of the run: --summary <file> (Markdown) and --json <file> (for the Telegram note, scripts/sync-notify.mjs).
// The scheduled run on GitHub: .github/workflows/sync-sources.yml.
import {spawn, spawnSync} from "node:child_process";
import {readFile, writeFile, appendFile} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import {deadCandidates, linkCheckPath} from "./link-check-core.mjs";
import {stampSync} from "./sync-stamp.mjs";
import {hasNews, onlyCheckDates, porcelainPaths, sortChanges, stepsFor, summaryMarkdown} from "./sync-auto-core.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const args = process.argv.slice(2);
const option = name => {
  const at = args.indexOf(name);
  return at === -1 ? null : args[at + 1];
};
const where = args.includes("--ci") ? "ci" : args.includes("--local") ? "local" : null;
const only = option("--only")?.split(",");
if (!where) {
  console.error("Команда: npm run sync:auto -- --ci | --local [--only steam,kuli [--stamp]] [--summary файл.md] [--json файл.json]");
  process.exit(1);
}

/** Runs one step, showing its output as it goes and keeping the last lines for the summary. */
function runStep(step) {
  return new Promise(resolve => {
    const started = Date.now();
    const tail = [];
    let networkBroken = false;
    const keep = chunk => {
      for (const line of String(chunk).split(/\r?\n/)) {
        if (line.includes("Забагато посилань не відкрилося")) networkBroken = true;
        if (line.trim()) tail.push(line);
      }
      tail.splice(0, Math.max(0, tail.length - 20));
    };
    const child = spawn(process.execPath, step.args, {
      cwd: root, windowsHide: true, env: {...process.env, NODE_USE_ENV_PROXY: process.env.NODE_USE_ENV_PROXY ?? "1"},
    });
    child.stdout.on("data", chunk => { process.stdout.write(chunk); keep(chunk); });
    child.stderr.on("data", chunk => { process.stderr.write(chunk); keep(chunk); });
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; child.kill("SIGTERM"); }, step.minutes * 60000);
    child.on("error", error => keep(error.message));
    child.on("close", code => {
      clearTimeout(timer);
      resolve({...step, ok: code === 0 && !timedOut, timedOut, ms: Date.now() - started, tail, networkBroken});
    });
  });
}

const startedAt = new Date().toISOString();
const steps = [];
for (const step of stepsFor(where).filter(item => !only || only.includes(item.id))) {
  console.log(`\n▶ ${step.label}`);
  steps.push(await runStep(step));
}

const status = spawnSync("git", ["status", "--porcelain", "--untracked-files=all", "--", "."], {cwd: root, encoding: "utf8"});
const changes = sortChanges(status.status === 0 ? porcelainPaths(status.stdout) : []);
for (const path of [...changes.direct, ...changes.queue, ...changes.report]) {
  const diff = spawnSync("git", ["diff", "--unified=0", "--", path], {cwd: root, encoding: "utf8"});
  if (diff.status === 0 && onlyCheckDates(diff.stdout)) changes.datesOnly.push(path);
}
const linkState = await readFile(new URL(`../${linkCheckPath}`, import.meta.url), "utf8").then(JSON.parse, () => ({entries: {}}));
const run = {
  where, startedAt, steps: steps.map(({tail, networkBroken, ...step}) => ({...step, tail: step.ok ? [] : tail})), changes,
  candidates: deadCandidates(linkState.entries),
  linksBroken: steps.some(step => step.id === "links" && step.networkBroken),
};
// For the workflow: whether to open a pull request at all.
run.news = hasNews(changes);
const markdown = summaryMarkdown(run);
console.log(`\n${markdown}`);
const summaryPath = option("--summary");
const jsonPath = option("--json");
if (summaryPath) await writeFile(summaryPath, markdown);
if (jsonPath) await writeFile(jsonPath, JSON.stringify(run, null, 2));
if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, markdown);

// A local run of every step tells the site when the sources were checked (on GitHub a step of the workflow does it):
// a few steps (--only) are not «the sources checked», unless --stamp says so.
if (where === "local" && (!only || args.includes("--stamp"))) {
  try { process.loadEnvFile(fileURLToPath(new URL("../.env", import.meta.url))); }
  catch (error) { if (error.code !== "ENOENT") throw error; }
  try {
    const saved = await stampSync();
    if (saved) console.log(`Час перевірки передано на сайт: ${saved}.`);
  } catch (error) { console.error(error.message); }
}
