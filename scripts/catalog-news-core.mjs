// News of the catalog itself (an announcement, interesting facts about what the catalog holds): written in the local
// panel (/catalog-news-editor), kept in src/data/catalog-news.json, shown on /news/ and on the home page.
// The text uses the small markup of news-markup.js. A draft stays off the site — but, like everything in the public
// repository, its text is public in git.
import {z} from "zod";
import {slugify} from "./id-utils.mjs";
import {isNewsLink} from "./news-markup.js";
import {detectLanguage} from "./language-detect.js";

export const catalogNewsPath = "src/data/catalog-news.json";
export const catalogNewsTitleLimit = 160;
export const catalogNewsBodyLimit = 20000;

export const catalogNewsItemSchema = z.strictObject({
  id: z.string().regex(/^news-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/),
  slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(120),
  title: z.string().trim().min(1).max(catalogNewsTitleLimit),
  date: z.iso.date(),
  body: z.string().trim().min(1).max(catalogNewsBodyLimit),
  draft: z.literal(true).optional(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime().optional(),
});
export const catalogNewsSchema = z.array(catalogNewsItemSchema);

/** Problems of the news beyond their shape, in Ukrainian: repeated IDs or addresses, links the text may not use. */
export function catalogNewsIssues(news) {
  const issues = [];
  const seen = {id: new Set(), slug: new Set()};
  for (const item of news) {
    for (const key of ["id", "slug"]) {
      if (seen[key].has(item[key])) issues.push(`Новина «${item.title}»: повторюється ${key === "id" ? "ID" : "адреса"} ${item[key]}`);
      seen[key].add(item[key]);
    }
    for (const [, target] of item.body.matchAll(/\[[^\]\n]+\]\(([^)\s]+)\)/g)) {
      if (!isNewsLink(target)) issues.push(`Новина «${item.title}»: посилання ${target} — лише сторінки сайту (/games/…) або https`);
    }
  }
  return issues;
}

/** The address of a new item from its title, unique among the others: «tsikavi-fakty», «tsikavi-fakty-2». */
export function newsSlug(title, news, ownId = "") {
  const base = (slugify(title) || "novyna").slice(0, 100).replace(/-+$/, "");
  const taken = new Set(news.filter(item => item.id !== ownId).map(item => item.slug));
  let slug = base;
  for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`;
  return slug;
}

/** Whether the text reads as Russian: such texts are not published. */
export const isRussianText = text => detectLanguage(text) === "ru";
