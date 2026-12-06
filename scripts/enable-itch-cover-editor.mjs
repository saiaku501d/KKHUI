/** Optional one-time, conservative patch of the EXISTING editor, not a full replacement. */
import { readFile, writeFile, copyFile, rename, rm } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const run=promisify(execFile);
const root=fileURLToPath(new URL('../',import.meta.url));
const target=join(root,'scripts','game-editor.mjs');
const fail=msg=>{throw new Error(msg);};

function replaceOnce(source, from, to, label) {
  const first=source.indexOf(from);
  if (first<0 || source.indexOf(from,first+from.length)>=0) {
    fail(`Не вдалося точно знайти єдину ділянку «${label}». Редактор не змінено. Використай ручні інструкції.`);
  }
  return source.slice(0,first)+to+source.slice(first+from.length);
}

async function main() {
  const old=await readFile(target,'utf8');
  if (old.includes('import { validItchCoverUrl, itchLinks } from "./itch-cover-lib.mjs";')) {
    console.log('Редактор уже має підтримку itch.io. Повторна зміна не потрібна.');
    return;
  }
  let text=replaceOnce(old,
    'import { validSourceUrl } from "./steam-cover-lib.mjs";',
    'import { validSourceUrl } from "./steam-cover-lib.mjs";\nimport { validItchCoverUrl, itchLinks } from "./itch-cover-lib.mjs";',
    'імпорт Steam Cover');
  const oldEdit=`  if (cover !== null && !cover.startsWith("/covers/") && !validSourceUrl(cover, original.steam?.appId)) {
    throw problem("Обкладинка: дозволено /covers/ або URL Steam CDN для AppID цієї гри.");
  }`;
  const newEdit=`  if (cover !== null && !cover.startsWith("/covers/") &&
      !validSourceUrl(cover, original.steam?.appId) &&
      !(validItchCoverUrl(cover) && itchLinks({ links }).length > 0)) {
    throw problem("Обкладинка: допустимий /covers/, Steam CDN або itch.io CDN за наявності посилання itch.io у гри.");
  }`;
  text=replaceOnce(text,oldEdit,newEdit,'перевірка обкладинки при редагуванні');
  const oldCreate=`  const coverRaw = exactlyOne(form, "cover").trim();
  if (coverRaw && !coverRaw.startsWith("/covers/") && !validSourceUrl(coverRaw, steamId)) {
    throw problem("Обкладинка: дозволено /covers/ або URL Steam CDN для AppID цієї гри.");
  }

  const developerIds = readDeveloperIds(form, developers);
  // Повторна перевірка цілісності посилань виконується в validate-data.mjs.
  const links = readLinks(form, []);`;
  const newCreate=`  // Обробляємо посилання перед обкладинкою, щоб перевірити джерело itch.io.
  const links = readLinks(form, []);
  const coverRaw = exactlyOne(form, "cover").trim();
  if (coverRaw && !coverRaw.startsWith("/covers/") &&
      !validSourceUrl(coverRaw, steamId) &&
      !(validItchCoverUrl(coverRaw) && itchLinks({ links }).length > 0)) {
    throw problem("Обкладинка: допустимий /covers/, Steam CDN або itch.io CDN за наявності посилання itch.io у гри.");
  }

  const developerIds = readDeveloperIds(form, developers);
  // Повторна перевірка цілісності посилань виконується в validate-data.mjs.`;
  text=replaceOnce(text,oldCreate,newCreate,'перевірка обкладинки при створенні');
  text=text.replaceAll('Обкладинка (локальний шлях або URL Steam CDN)',
    'Обкладинка (локальний шлях або URL Steam / itch.io CDN)');
  if (!process.argv.includes('--write')) {
    console.log('DRY-RUN: виявлено всі 3 точні ділянки. Редактор не змінено. Для застосування додай --write.');
    return;
  }
  const nonce=randomBytes(5).toString('hex');
  const tmp=join(root,'scripts',`game-editor.${nonce}.mjs`);
  const backup=`${target}.before-itch-${nonce}.bak`;
  try {
    await writeFile(tmp,text,{encoding:'utf8',flag:'wx'});
    await run(process.execPath,['--check',tmp],{cwd:root,timeout:15000,windowsHide:true});
    if (await readFile(target,'utf8')!==old) fail('Редактор змінився під час підготовки. Запис скасовано.');
    await copyFile(target,backup);
    if (await readFile(target,'utf8')!==old) fail('Редактор змінився перед записом. Запис скасовано.');
    await rename(tmp,target);
    console.log('Підтримку itch.io URL додано в існуючий редактор. Резервна копія: '+backup);
  } finally { await rm(tmp,{force:true}); }
}
main().catch(err=>{console.error('ПОМИЛКА: '+err.message);process.exitCode=1;});
