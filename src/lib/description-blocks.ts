// A description as blocks for the page: paragraphs and lists. Descriptions come with every kind of list marker
// (-, *, •, ►…); two or more such lines in a row become one list with the site's own markers.
// An em dash «—» is not a marker: in Ukrainian it opens direct speech.

export type DescriptionBlock = { type: 'p'; text: string } | { type: 'ul' | 'ol'; items: string[] };

const bullet = /^\s*[-*•·▪●◦►▸‣⁃]\s*(?=\S)(.*)$/u;
const numbered = /^\s*\d{1,3}[.)]\s+(\S.*)$/u;

type Line = { kind: 'ul' | 'ol' | 'text' | 'blank'; text: string };

function classify(line: string): Line {
  if (!line.trim()) return { kind: 'blank', text: '' };
  const listed = numbered.exec(line);
  if (listed) return { kind: 'ol', text: listed[1].trim() };
  const marked = bullet.exec(line);
  // «-Text» without a space is a marker too, but not a negative number or a word joined by a hyphen.
  if (marked && !/^\s*-\d/.test(line)) return { kind: 'ul', text: marked[1].trim() };
  return { kind: 'text', text: line.trim() };
}

export function descriptionBlocks(text: string): DescriptionBlock[] {
  const raw = String(text ?? '').replace(/\r\n?/g, '\n').split('\n');
  const lines = raw.map(classify);
  const blocks: DescriptionBlock[] = [];
  let paragraph: string[] = [];
  const flush = () => {
    if (paragraph.length) blocks.push({ type: 'p', text: paragraph.join('\n') });
    paragraph = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.kind === 'blank') { flush(); continue; }
    if (line.kind === 'ul' || line.kind === 'ol') {
      // A list needs two items; blank lines between its items do not end it.
      const items = [line.text];
      let j = i + 1;
      for (; j < lines.length; j++) {
        if (lines[j].kind === line.kind) items.push(lines[j].text);
        else if (lines[j].kind !== 'blank' || lines.slice(j).find(next => next.kind !== 'blank')?.kind !== line.kind) break;
      }
      if (items.length >= 2) {
        flush();
        blocks.push({ type: line.kind, items });
        i = j - 1;
        continue;
      }
    }
    // A single marked line stays as written, inside its paragraph.
    paragraph.push(raw[i].trim());
  }
  flush();
  return blocks;
}
