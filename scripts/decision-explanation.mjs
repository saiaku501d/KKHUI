// The moderator's public explanation of a decision: why a suggestion or an edit was changed or rejected. Unlike the
// note (for the moderator alone, never published), it is shown on the site: in the edit history (an applied edit)
// and on «Долучитися» (a visitor's suggestion). Plain text, one paragraph or a few lines.

/** The longest explanation: a few sentences, not an article. */
export const explanationLimit = 500;

/** The explanation as it is kept: line breaks of one kind, no spaces at line ends, no empty lines; "" for none. */
export function cleanExplanation(text) {
  return String(text ?? "").replace(/\r\n?/g, "\n").split("\n").map(line => line.replace(/\s+/g, " ").trim())
    .filter(Boolean).join("\n");
}
