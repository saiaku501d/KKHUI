# Project instructions

- Framework: Astro.
- Inspect the existing architecture before editing.
- Implement requested features end-to-end.
- Preserve existing working functionality.
- Reuse existing components and conventions.
- Avoid unnecessary dependencies and refactoring.
- Add tests for important new behavior.
- Run build and relevant checks after changes.
- Fix errors introduced by your changes.
- Never commit secrets or environment files.
- Work in feature branches, not directly in main.
- Do not merge or deploy to production without approval.
- Explain completed work in Ukrainian.
- Report any checks that could not be performed.
# Checks

- Tests: `npm test`. Data validation: `npm run validate:data`. Types: `npx astro check`.
- `npm run build` runs `validate:data` first and fails if the data is invalid.

# Search

- The catalogs' search (games, developers, export) looks through `src/lib/search-texts.ts`: a new field that people would search by goes there. Spelling and transliteration are in `src/lib/catalog-search.ts`, shared with KHUK (saiaku501d/khuk): keep it the same as there, so that a fix can be copied either way.

# Local panels

- The user runs the local panels on their own computer (see README, "Локальні панелі"). Do not start them on the user's behalf.
- When a change or a task concerns a panel, name the panel, the command that starts it and give a direct link to the relevant page, e.g. http://127.0.0.1:4311/game-editor.
- Ports: «Керування» `npm start` (or `start.cmd`) → http://127.0.0.1:4310/ — starts the site (4321) and the panel, runs the updates and git by buttons (`scripts/control.mjs`; it and what it imports read no catalog data, so it works when the data is broken); editorial queue `npm run admin:local` → http://127.0.0.1:4311/, Excel import review `node scripts/review-excel-import.mjs` → http://127.0.0.1:4312/, Steam tag dictionary `npm run admin:tags` → http://127.0.0.1:4313/.

# Texts on the site

- Address visitors with the polite plural «ви»: «Запропонуйте», «оберіть», «ви отримаєте», never «ти» forms («запропонуй», «отримаєш»). This covers pages, forms, hints, status and error messages (also the Worker's), the guide and other content pages.
- The catalog does not speak of itself as «ми»: no «ми», «наш», «додаємо», «зберігаємо», «дякуємо». Use an impersonal form or name the catalog in the third person, as if described from aside: «Каталог не додає…», «IP-адреса не зберігається», «Каталог дякує за пропозицію».
- The local panels (moderator's tools on 127.0.0.1) are not covered; news posts are the editor's own texts.

# Link policy

- Public links point only to the developer's own resources: stores, official site, Patreon and similar, social networks, the developer's own profile or posts on forums. Never add links to user-made threads with downloads, file hosts, leaks or cracks.
- Materials about a game or a developer by other people (reviews, videos, interviews, guides) are the one exception: they live in `src/data/game-materials.json`, are shown in their own block «Матеріали про гру» / «Матеріали про розробника» on the game or developer page, and are added in the local panel (`/materials-editor`). The developers' own materials may be there too, marked «Від розробника». Unofficial resources (a fan wiki, a fan community, a fan-art thread) are added the same way as the kind «Ресурс» and shown in the sidebar as «Неофіційні ресурси»; a forum thread (F95) only without downloads, and never the developers' own resources (those are the game's or the developer's links). Never file hosts, forum threads with downloads, torrents, cracks or leaks, Russian resources or Russian-language materials.
- Player ratings from F95zone (read by `npm run sync:ratings` or added by hand in the game editor) are shown without a link: no F95zone address is stored with a rating.
- The GitHub repository is public: everything committed is public, including links with `public: false`, and stays in git history. Do not commit links that must not be published.
- Rights-holder complaints are handled case by case. The «Правовласникам» page (`/rights-holders/`, linked in the footer) explains how to reach us and how requests are handled.

# Decisions and plans

- Read `docs/decisions.md` (accepted decisions and why) and `docs/roadmap.md` (plans and open questions) before changing behaviour.
- When a decision changes or a plan is done, update these files in the same change.
