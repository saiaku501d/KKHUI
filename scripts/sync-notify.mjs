// The end of a scheduled check (.github/workflows/sync-sources.yml): the pull request's text with the outcome of the
// data checks, and the short note to the moderator's Telegram.
//   node scripts/sync-notify.mjs --json run.json [--checks "Дані=success,Тести=failure"] [--body body.md] [--send] [--pr URL] [--run URL]
//   node scripts/sync-notify.mjs --failed --send --run URL   (the run stopped before its summary)
// --send needs TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID (and TELEGRAM_THREAD_ID for a topic of a group): GitHub's secrets
// of the repository, the same values as the Worker's. Without them nothing is sent.
import {readFile, writeFile} from "node:fs/promises";
import {summaryMarkdown, telegramText} from "./sync-auto-core.mjs";

const args = process.argv.slice(2);
const option = name => {
  const at = args.indexOf(name);
  return at === -1 ? null : args[at + 1];
};
const runUrl = option("--run");
let text;
if (args.includes("--failed")) {
  text = `Перевірка джерел зупинилася з помилкою.${runUrl ? `\n${runUrl}` : ""}`;
} else {
  const run = JSON.parse(await readFile(option("--json"), "utf8"));
  run.checks = Object.fromEntries((option("--checks") ?? "").split(",").filter(Boolean).map(pair => pair.split("=")));
  const body = option("--body");
  if (body) await writeFile(body, summaryMarkdown(run) + (runUrl ? `\nЖурнал запуску: ${runUrl}\n` : ""));
  text = telegramText(run, option("--pr") || runUrl);
}

if (args.includes("--send")) {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const chat = process.env.TELEGRAM_CHAT_ID?.trim();
  const thread = process.env.TELEGRAM_THREAD_ID?.trim();
  if (!token || !chat) {
    console.log("Telegram: TELEGRAM_BOT_TOKEN або TELEGRAM_CHAT_ID не задано — повідомлення не надіслано.");
  } else {
    const response = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST", headers: {"content-type": "application/json"},
      body: JSON.stringify({chat_id: chat, ...(thread ? {message_thread_id: Number(thread)} : {}),
        text, link_preview_options: {is_disabled: true}}),
    });
    // The token is part of the address: only the status is printed.
    if (!response.ok) {
      console.error(`Telegram відповів HTTP ${response.status}.`);
      process.exitCode = 1;
    } else console.log("Telegram: повідомлення надіслано.");
  }
}
