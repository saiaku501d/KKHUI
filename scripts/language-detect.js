// Guess the language of a pasted description. Used by the editors in the browser and on the server,
// so it is plain JavaScript without dependencies. The editor can always change the result.
export const descriptionLanguages = {
  uk: "Українська",
  en: "Англійська",
  ru: "Російська",
  other: "Інша",
};

/** Returns "uk", "ru", "en", "other" or "" when the text gives no reliable hint. */
export function detectLanguage(text) {
  const letters = String(text ?? "").match(/\p{L}/gu) ?? [];
  if (letters.length < 3) return "";
  const count = pattern => letters.filter(letter => pattern.test(letter)).length;
  const cyrillic = count(/\p{Script=Cyrillic}/u);
  const latin = count(/\p{Script=Latin}/u);
  if (cyrillic >= latin && cyrillic > 0) {
    const ukrainian = count(/[іїєґІЇЄҐ]/u);
    const russian = count(/[ыэъёЫЭЪЁ]/u);
    if (ukrainian > russian) return "uk";
    if (russian > ukrainian) return "ru";
    return "";
  }
  if (latin > 0) return "en";
  return "other";
}
