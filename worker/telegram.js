// A note to the moderator in Telegram about a new visitor's suggestion. Optional: without the Worker's secrets
// TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID nothing is sent (TELEGRAM_THREAD_ID — a topic of a group with topics).
// The note says which game and which fields, never the values or the comment: those wait for the moderator's
// queue, Telegram being a service of its own. A failure to send is logged and does not touch the suggestion.
import {developerSuggestionFields, suggestionFields} from "./suggestions.js";
import {platformFromUrl, platformName} from "../src/lib/platforms.ts";

/** The game's name as the form sends it: a hint for the note only, plain text, no addresses in it. */
export function gameTitleHint(value) {
  const title = String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
  return /https?:|www\.|\.[a-z]{2,}\//i.test(title) ? "" : title;
}

/** The text of the note. */
export function suggestionNote({id, suggestion, title, origin}) {
  if (suggestion.kind === "game") return [
    `Нова гра ${id}: ${platformName(platformFromUrl(suggestion.url) ?? "website")}`,
    ...(suggestion.author ? [`Підпис: ${suggestion.author}`] : []),
    ...(suggestion.comment ? ["Є коментар"] : []),
    `${origin}/edits/?ref=${id}`,
  ].join("\n");
  if (suggestion.kind === "new_developer") return [
    `Новий розробник ${id}: ${gameTitleHint(suggestion.name) || "—"} (${platformName(platformFromUrl(suggestion.url) ?? "website")})`,
    ...(suggestion.author ? [`Підпис: ${suggestion.author}`] : []),
    ...(suggestion.comment ? ["Є коментар"] : []),
    `${origin}/edits/?ref=${id}`,
  ].join("\n");
  if (["claim", "dispute", "material"].includes(suggestion.kind)) return [
    `${{claim: "Нове твердження", dispute: "Оскарження твердження", material: "Новий матеріал"}[suggestion.kind]} ${id}: ${title || suggestion.subjectId}`,
    ...(suggestion.author ? [`Підпис: ${suggestion.author}`] : []),
    `${origin}/edits/?ref=${id}`,
  ].join("\n");
  if (suggestion.kind === "news") return [
    `Нова новина ${id}: ${title || "гра"} (${suggestion.gameId})`,
    ...(suggestion.author ? [`Підпис: ${suggestion.author}`] : []),
    ...(suggestion.comment ? ["Є коментар"] : []),
    `${origin}/edits/?ref=${id}`,
  ].join("\n");
  const developer = suggestion.kind === "developer";
  const labels = developer ? developerSuggestionFields : suggestionFields;
  const fields = Object.keys(suggestion.changes).map(key => labels[key]?.label ?? key);
  return [
    `Нова пропозиція ${id}`,
    developer ? `Розробник: ${title || "—"} (${suggestion.developerId})` : `${title || "Гра"} (${suggestion.gameId})`,
    `Поля: ${fields.join(", ")}`,
    ...(suggestion.author ? [`Підпис: ${suggestion.author}`] : []),
    ...(suggestion.comment ? ["Є коментар"] : []),
    `${origin}/edits/?ref=${id}`,
  ].join("\n");
}

/** Sends the note; returns whether Telegram took it. */
export async function notifyTelegram(env, text, fetcher = fetch) {
  const token = String(env.TELEGRAM_BOT_TOKEN ?? "").trim();
  const chat = String(env.TELEGRAM_CHAT_ID ?? "").trim();
  if (!token || !chat) return false;
  const thread = Number(String(env.TELEGRAM_THREAD_ID ?? "").trim());
  try {
    const response = await fetcher(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST", headers: {"content-type": "application/json"},
      body: JSON.stringify({chat_id: chat, text, link_preview_options: {is_disabled: true},
        ...(Number.isInteger(thread) && thread > 0 ? {message_thread_id: thread} : {})}),
    });
    if (response.ok) return true;
    // Telegram says why (e.g. «chat not found», «bot was blocked by the user»); the token is not in it.
    const answer = await response.json().catch(() => ({}));
    console.error("Telegram:", response.status, answer?.description ?? "");
  } catch (error) {
    console.error("Telegram:", error?.message ?? error);
  }
  return false;
}
