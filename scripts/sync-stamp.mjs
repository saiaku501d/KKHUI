// Tells the site when the sources were last checked: «Долучитися» shows the time, so that the catalog does not look
// abandoned between edits (worker/index.js, /api/sync-status). Run by the scheduled check on GitHub and at the end of
// npm run sync:local. Needs SUGGESTIONS_URL (the site's address) and SUGGESTIONS_TOKEN (the Worker's secret): in .env
// locally, among the repository's secrets on GitHub. Without them it does nothing.
import {fileURLToPath} from "node:url";

/** Sends the stamp; the time is the Worker's own. Returns the time it saved, or null when not configured. */
export async function stampSync(env = process.env, fetcher = fetch) {
  const base = String(env.SUGGESTIONS_URL ?? "").trim().replace(/\/+$/, "");
  const token = String(env.SUGGESTIONS_TOKEN ?? "").trim();
  if (!base || !token) return null;
  if (!/^https:\/\/[^/\s]+$/.test(base)) throw new Error("SUGGESTIONS_URL — адреса сайту, як-от https://khtyva-ihroteka.saik0.workers.dev");
  const response = await fetcher(`${base}/api/sync-status`, {method: "POST", headers: {authorization: `Bearer ${token}`}});
  if (!response.ok) throw new Error(`Сайт не записав час перевірки: HTTP ${response.status}${response.status === 401 ? " (перевір SUGGESTIONS_TOKEN)" : ""}.`);
  return (await response.json()).checkedAt ?? null;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try { process.loadEnvFile(fileURLToPath(new URL("../.env", import.meta.url))); }
  catch (error) { if (error.code !== "ENOENT") throw error; }
  const saved = await stampSync();
  console.log(saved ? `Час перевірки на сайті: ${saved}.` : "SUGGESTIONS_URL або SUGGESTIONS_TOKEN не задано — час перевірки на сайт не передано.");
}
