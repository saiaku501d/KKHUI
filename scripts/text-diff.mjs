// Word-level difference of two texts for the review queue: what was removed and what was added.
// Long texts are compared by lines first, so the work stays small.

const tokens = text => String(text ?? "").match(/\s+|[^\s]+/g) ?? [];

/** Longest common subsequence of two token lists, as pairs of indexes. */
function common(a, b) {
  const rows = a.length + 1;
  const cols = b.length + 1;
  const table = new Uint16Array(rows * cols);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      table[i * cols + j] = a[i] === b[j] ? table[(i + 1) * cols + j + 1] + 1
        : Math.max(table[(i + 1) * cols + j], table[i * cols + j + 1]);
    }
  }
  const pairs = [];
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    if (a[i] === b[j]) { pairs.push([i, j]); i++; j++; }
    else if (table[(i + 1) * cols + j] >= table[i * cols + j + 1]) i++;
    else j++;
  }
  return pairs;
}

function diffTokens(a, b) {
  const parts = [];
  const push = (type, text) => {
    if (!text) return;
    const last = parts.at(-1);
    if (last?.type === type) last.text += text;
    else parts.push({type, text});
  };
  let i = 0;
  let j = 0;
  for (const [ci, cj] of common(a, b)) {
    push("removed", a.slice(i, ci).join(""));
    push("added", b.slice(j, cj).join(""));
    push("same", a[ci]);
    i = ci + 1;
    j = cj + 1;
  }
  push("removed", a.slice(i).join(""));
  push("added", b.slice(j).join(""));
  return parts;
}

/**
 * Parts of the difference: {type: "same" | "removed" | "added", text}. Texts too long for a word comparison
 * (over `limit` tokens) are compared line by line.
 */
export function textDiff(before, after, limit = 2500) {
  const a = tokens(before);
  const b = tokens(after);
  if (a.length * b.length <= limit * limit) return diffTokens(a, b);
  const lines = text => String(text ?? "").split(/(?<=\n)/);
  return diffTokens(lines(before), lines(after));
}
