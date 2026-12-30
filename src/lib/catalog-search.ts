// Shared with KHUK (saiaku501d/khuk, src/lib/catalog-search.ts): kept the same, so that a fix there can be copied here as is.
// The search of the catalogs (games, developers, export): the same word is found in Ukrainian and in Latin letters, whichever way it is written.
// Every word is brought to one rough spelling («хентай», «hentai», «khentai» → «hentai»), so there is no single correct
// transliteration to know. Latin words have two readings: by letters («kosplei») and by English sound («cosplay»,
// «Horny Jail» → «хорні джейл»). Runs in the browser and in tests; what each record gives it — src/lib/search-texts.ts.

/** «𝕿𝖍𝖊» and other decorative letters are searched as plain ones (NFKC). */
export const normalizeSearch = (text: string) => text.normalize('NFKC').toLocaleLowerCase('uk-UA').replace(/\s+/g, ' ').trim();

/** What a card gives to the search: `names` count first, `links` are only for a pasted address. */
export type SearchTexts = { names: string; about: string; links: string };
/** The same texts with every word in all its spellings. */
export type SearchIndex = SearchTexts;

const cyrillic: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', ґ: 'g', д: 'd', е: 'e', є: 'ie', ж: 'zh', з: 'z', и: 'i', і: 'i', ї: 'i', й: 'i',
  к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch',
  ш: 'sh', щ: 'shch', ю: 'iu', я: 'ia', ы: 'i', э: 'e', ё: 'io', ъ: '',
};

type Rule = [RegExp, string];
const apply = (word: string, rules: Rule[]) => rules.reduce((result, [from, to]) => result.replace(from, to), word);

/** How an English word sounds, in the letters a Ukrainian would write it with: «game» → «geim», «vibe» → «vaib». */
const englishSound: Rule[] = [
  [/ck/g, 'k'], [/c(?=[eiy])/g, 's'], [/c(?!h)/g, 'k'], [/x/g, 'ks'], [/j/g, 'dzh'], [/qu/g, 'kv'], [/(?<!e)a[iy]/g, 'ei'], [/igh/g, 'ai'],
  [/a([b-df-hj-np-tv-z])e(s?)$/g, 'ei$1$2'], [/(?<![aeiou])i([b-df-hj-np-tv-z])e(s?)$/g, 'ai$1$2'],
  [/oo/g, 'u'], [/ee|ea/g, 'i'], [/ou/g, 'au'],
];
/** «cycki» → «цицьки», «xtyvyi» → «хтивий». */
const byLetters: Rule[] = [[/c(?!h)/g, 'ts'], [/x/g, 'h']];
/** The letters that people transliterate differently are one here; a doubled letter is a single one. */
const rough: Rule[] = [
  [/ph/g, 'f'], [/th/g, 't'], [/wh?/g, 'v'], [/[kg]h/g, 'h'], [/g/g, 'h'], [/shch|sch/g, 'sh'], [/q/g, 'k'], [/[yj]/g, 'i'], [/([a-z])\1+/g, '$1'],
  // «ьо»: «цицьок» is «tsytsok», «tsytsiok» or «tsytsyok».
  [/(?<=[b-df-hk-np-tvz])io/g, 'o'],
];

/** The words of a text without punctuation; «й» stays a letter, loose accents and ornaments go. */
const wordsOf = (text: string) => normalizeSearch(text).replace(/\p{M}|[ʼ’'`ʹ´]/gu, '').match(/[\p{L}\p{N}]+/gu) ?? [];

/** The spellings a word is known by: as written, and the rough ones of both readings; `plain` — without the English one. */
function readings(word: string): { plain: string[]; all: string[] } {
  const letters = word.replace(/(?<=\p{L})0(?=\p{L})/gu, 'o').replace(/ь/g, '');
  const reading = (rules: Rule[]) => apply(
    [...apply(letters, rules)].map(ch => cyrillic[ch] ?? ch).join('').normalize('NFKD').replace(/\p{M}/gu, ''), rough);
  const plain = [word, reading(byLetters)].filter(Boolean);
  return { plain, all: [...new Set([...plain, reading(englishSound)])].filter(Boolean) };
}
/** The same words stand in many cards (categories, tags, platforms): each is read once. */
const known = new Map<string, string[]>();
function spellings(word: string): string[] {
  let found = known.get(word);
  if (!found) {
    known.set(word, found = readings(word).all);
  }
  return found;
}

/** All spellings of all words of a text, each after a space: « слово slovo». */
const spelled = (text: string) => [...new Set([...new Set(wordsOf(text))].flatMap(spellings))].map(word => ` ${word}`).join('');
export const searchIndex = ({ names, about, links }: SearchTexts): SearchIndex => ({ names: spelled(names), about: spelled(about), links: links.toLowerCase() });

/** Without its ending: «хтивий» also finds «Хтива», «новини» — «Новина». Short words stay whole, and so does «-е»: «аніме» is not «Анімації». */
const stem = (word: string) => word.replace(/^(.{4,}?)[aiou]+$/, '$1');

/** «t.me/name» or «https://…», and not «арт/косплей». */
const isAddress = /^([a-z]+:\/\/|[a-z0-9-]+(\.[a-z0-9-]+)+\/)/;
const addressOf = (part: string) => part.replace(/^[a-z]+:\/\//, '').replace(/^www\./, '').replace(/^t\.me\/s\//, 't.me/').replace(/[?#].*$/, '').replace(/\/+$/, '');

type Term = { address: string | null; words: { exact: string[]; stems: string[]; inside: string[] }[] };
/** A query is read once and then compared with every card. */
export function parseSearch(query: string): Term[] {
  return normalizeSearch(query).split(' ').filter(Boolean).map(part => ({
    address: isAddress.test(part) ? addressOf(part) : null,
    // Inside a name only what is typed is looked for: a guess at its sound would find anything there.
    words: wordsOf(part).map(readings).map(({ plain, all }) => ({ exact: all, stems: all.map(stem), inside: plain.filter(item => item.length > 2) })),
  }));
}

/**
 * How well a card fits: 0 — each word begins a word of its names, more — found inside a name, by another ending or only
 * in the rest of the texts; null — some word is not found at all.
 */
export function searchRank(index: SearchIndex, terms: Term[]): number | null {
  let rank = 0;
  for (const { address, words } of terms) {
    if (address !== null) {
      // The address itself, its beginning or something under it, as a post of the channel.
      if (index.links.split(' ').some(link => `${link}/`.startsWith(address) || address.startsWith(`${link}/`))) continue;
      return null;
    }
    // A sign alone («+», «—») asks for nothing.
    for (const { exact, stems, inside } of words) {
      const begins = (text: string, all: string[]) => all.some(word => text.includes(` ${word}`));
      if (begins(index.names, exact)) continue;
      if (begins(index.names, stems) || inside.some(word => index.names.includes(word))) rank += 1;
      else if (begins(index.about, exact)) rank += 2;
      else if (begins(index.about, stems)) rank += 3;
      else return null;
    }
  }
  return rank;
}
