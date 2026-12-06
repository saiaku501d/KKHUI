import { readFile, writeFile, copyFile, access, mkdir } from "node:fs/promises";
import { resolve, join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";

const root = fileURLToPath(new URL("../", import.meta.url));
const editorPath = join(root, "scripts", "developer-editor.mjs");
const validatorPath = join(root, "scripts", "validate-data.mjs");
const pagePath = join(root, "src", "pages", "developers", "[slug].astro");
const isWrite = process.argv.includes("--write");
const marker = "DEVELOPER_AVATAR_INTEGRATION_V1";

function exactly(source, target, replacement, expected = 1) {
  const count = source.split(target).length - 1;
  if (count !== expected) throw new Error(`Очікував ${expected} збіг(ів), знайдено ${count}: ${target.slice(0, 95)}`);
  return source.replaceAll(target, replacement);
}

function patchEditor(source) {
  if (source.includes(marker)) return { source, changed: false };
  source = exactly(source,
    'import { generateIdentifiers } from "./id-utils.mjs";',
    'import { generateIdentifiers } from "./id-utils.mjs";\nimport { isAllowedDeveloperAvatar } from "./avatar-url.mjs";');
  source = exactly(source, 'function typeField(', `// ${marker}
function avatarField(value = null) {
  const safe = value && isAllowedDeveloperAvatar(value) ? value : "";
  return \`<div class="field"><label for="dev-avatar">Аватар розробника (необов'язково)</label>
    <input id="dev-avatar" name="avatar" type="url" maxlength="1800" value="\${esc(value ?? "")}" placeholder="https://i.postimg.cc/xxxx/avatar.png">
    <small class="hint">Використовуй прямий URL зображення i.postimg.cc (не сторінку postimg.cc) або /avatars/. Формат JPG, PNG, WebP чи GIF. Квадрат не обов'язковий: зображення обрізається до квадрата.</small>
    \${safe ? \`<img class="dev-avatar-preview" src="\${esc(safe)}" alt="Поточний аватар" width="104" height="104" loading="lazy">\` : ""}
  </div>\`;
}

function readAvatar(form) {
  const raw = exactlyOne(form, "avatar").trim();
  if (!raw) return null;
  if (!isAllowedDeveloperAvatar(raw)) {
    throw problem("Некоректний URL аватара. Дозволено прямі HTTPS-зображення i.postimg.cc або /avatars/.");
  }
  return raw;
}

function typeField(`);
  source = exactly(source,
    '</div>${typeField(dev.type ?? "unknown")}',
    '</div>${avatarField(dev.avatar ?? null)}${typeField(dev.type ?? "unknown")}');
  source = exactly(source,
    '</div>${typeField()}',
    '</div>${avatarField()}${typeField()}');
  source = exactly(source,
    '  const aliases = readAliases(form);',
    '  const aliases = readAliases(form);\n  const avatar = readAvatar(form);', 2);
  source = exactly(source,
    'const next = { ...original, name, country, type, aliases, links };',
    'const next = { ...original, name, country, type, aliases, links, avatar };');
  source = exactly(source,
    'const changedFields = ["name", "country", "type", "aliases", "links"].filter(key =>',
    'const changedFields = ["name", "country", "type", "aliases", "links", "avatar"].filter(key =>');
  source = exactly(source,
    'const next = [...current.developers, { id, slug, name, country, type, aliases, links }];',
    'const next = [...current.developers, { id, slug, name, country, type, aliases, links, avatar }];');
  source = exactly(source,
    'changedFields: ["id", "slug", "name", "country", "type", "aliases", "links"]',
    'changedFields: ["id", "slug", "name", "country", "type", "aliases", "links", "avatar"]');
  source = exactly(source, '@media(max-width:700px)',
    '.dev-avatar-preview{width:104px;height:104px;object-fit:cover;display:block;border-radius:12px;border:1px solid #49546b;background:#263344;margin:8px 0}\n@media(max-width:700px)');
  return { source, changed: true };
}

function patchValidator(source) {
  if (source.includes(marker)) return { source, changed: false };
  const start = source.search(/const\s+developerSchema\s*=\s*z\.strictObject\(\{/);
  if (start === -1) throw new Error('Не знайдено const developerSchema = z.strictObject({...}).');
  const end = source.indexOf('});', start);
  if (end === -1) throw new Error('Не знайдено кінець developerSchema.');
  const schema = source.slice(start, end + 3);
  const nameMatches = [...schema.matchAll(/\bname\s*:\s*text\s*,/g)];
  if (nameMatches.length !== 1) throw new Error('Не знайдено однозначне поле name: text всередині developerSchema.');
  const revised = schema.replace(/\bname\s*:\s*text\s*,/, match => `${match}\n    // ${marker}\n    avatar: z.string().trim().refine(isAllowedDeveloperAvatar, { message: "Некоректний URL аватара розробника" }).nullable().optional(),`);
  source = source.slice(0, start) + revised + source.slice(end + 3);
  source = 'import { isAllowedDeveloperAvatar } from "./avatar-url.mjs";\n' + source;
  return { source, changed: true };
}


function patchDeveloperPage(source) {
  if (source.includes('from "../../components/DeveloperAvatar.astro"') || source.includes("from '../../components/DeveloperAvatar.astro'")) {
    return { source, changed: false };
  }
  const headerOpen = '<header class="developer-header">';
  if (!source.includes(headerOpen) || !source.includes('</header>')) {
    return { source, changed: false, warning: 'Не знайдено стандартний developer-header. Додай компонент вручну за README.' };
  }
  const headerIndex = source.indexOf(headerOpen);
  const headerClose = source.indexOf('</header>', headerIndex);
  if (headerClose < 0 || headerClose - headerIndex > 8000) {
    return { source, changed: false, warning: 'Нестандартний блок заголовка. Додай компонент вручну.' };
  }
  if (!source.startsWith('---')) {
    return { source, changed: false, warning: 'Нестандартний Astro frontmatter. Додай компонент вручну.' };
  }
  source = source.replace('---', '---\nimport DeveloperAvatar from "../../components/DeveloperAvatar.astro";');
  source = exactly(source, headerOpen, `${headerOpen}\n            <DeveloperAvatar developer={developer} size={112} />\n            <div class="developer-heading-content">`);
  const insertionIndex = source.indexOf('</header>', source.indexOf(headerOpen));
  source = source.slice(0, insertionIndex) + '            </div>\n        ' + source.slice(insertionIndex);
  const headingCss = /\.developer-header\s*\{/;
  if (headingCss.test(source)) {
    source = source.replace(headingCss, '.developer-header {\n        display: flex;\n        align-items: center;\n        gap: 20px;');
  } else {
    source += `\n<style>\n.developer-header { display:flex;align-items:center;gap:20px; }\n</style>\n`;
  }
  return { source, changed: true };
}

async function main() {
  const editorOld = await readFile(editorPath, 'utf8');
  const validatorOld = await readFile(validatorPath, 'utf8');
  const editor = patchEditor(editorOld);
  const validator = patchValidator(validatorOld);
  let pageOld = null;
  try { pageOld = await readFile(pagePath, 'utf8'); } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const page = pageOld === null ? { changed: false, warning: 'Сторінку розробника не знайдено.' } : patchDeveloperPage(pageOld);
  console.log(`Редактор: ${editor.changed ? 'готовий до оновлення' : 'уже оновлений'}`);
  console.log(`Валідатор: ${validator.changed ? 'готовий до оновлення' : 'уже оновлений'}`);
  console.log(`Сторінка розробника: ${page.changed ? 'готова до оновлення' : 'без змін'}`);
  if (page.warning) console.warn(`Увага: ${page.warning}`);
  if (!isWrite) {
    console.log('DRY-RUN: файли не змінено. Для запису додай --write.');
    return;
  }
  if (!editor.changed && !validator.changed && !page.changed) {
    console.log('Уже встановлено.');
    return;
  }
  // Both patch operations must succeed BEFORE any writes.
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const nonce = randomBytes(4).toString('hex');
  const edits = [[editorPath, editorOld, editor], [validatorPath, validatorOld, validator]]
    .concat(page.changed ? [[pagePath, pageOld, page]] : [])
    .filter(([, , patch]) => patch.changed);
  const backups = [];
  try {
    for (const [path] of edits) {
      const backup = `${path}.before-avatar-${stamp}-${nonce}.bak`;
      await copyFile(path, backup);
      backups.push([path, backup]);
      console.log(`Резервна копія: ${backup}`);
    }
    for (const [path, , patch] of edits) {
      await writeFile(path, patch.source, 'utf8');
      console.log(`Оновлено: ${path}`);
    }
  } catch (error) {
    for (const [path, backup] of backups) {
      await copyFile(backup, path);
    }
    throw error;
  }
}

main().catch(error => { console.error(`ПОМИЛКА: ${error.message}`); process.exitCode = 1; });
