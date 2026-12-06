import {randomUUID} from 'node:crypto';
import {copyFile, mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile} from 'node:fs/promises';
import {basename, resolve} from 'node:path';
import {addDefinition, validateMappings, validateVocabulary} from './tag-dictionary-core.mjs';

const vocabularyPath = 'src/data/catalog-tags.json';
const mappingPath = 'config/steam-tag-map.json';
const normalizeLabel = label => label.normalize('NFC').trim().toLocaleLowerCase('uk-UA');

async function load(directory) {
  const read = async path => JSON.parse(await readFile(resolve(directory,path),'utf8'));
  const vocabulary = validateVocabulary(await read(vocabularyPath));
  const mappings = validateMappings(await read(mappingPath),vocabulary);
  return {vocabulary,mappings};
}

async function replace(file, data) {
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary,JSON.stringify(data,null,2)+'\n','utf8');
    await rename(temporary,file);
  } finally {
    await rm(temporary,{force:true});
  }
}

async function main() {
  const [sourceArg, flag, ...extra] = process.argv.slice(2);
  if (!sourceArg || sourceArg.startsWith('--') || extra.length || (flag && flag !== '--write'))
    throw Error('Команда: npm run migrate:steam-tags -- "шлях-до-старої-копії" [--write]');
  const [sourcePath,targetPath] = await Promise.all([realpath(sourceArg),realpath('.')]);
  if (sourcePath === targetPath) throw Error('Запусти перенесення в новій копії й передай шлях до старої.');
  const [source,target] = await Promise.all([load(sourcePath),load(targetPath)]);
  const sourceLabels = new Map(source.vocabulary.definitions.map(tag=>[tag.id,tag]));
  const targetRules = new Map(target.mappings.mappings.map(rule=>[rule.steamTagId,rule]));
  const imported = [];
  let conflicts = 0;
  let vocabulary = target.vocabulary;

  for (const rule of source.mappings.mappings) {
    const incoming = sourceLabels.get(rule.tagId);
    const currentRule = targetRules.get(rule.steamTagId);
    if (currentRule) {
      const current = vocabulary.definitions.find(tag=>tag.id === currentRule.tagId);
      if (normalizeLabel(current.label) !== normalizeLabel(incoming.label)) {
        console.log(`Залишено чинне #${rule.steamTagId}: «${current.label}». У старій копії: «${incoming.label}».`);
        conflicts++;
      }
      continue;
    }
    const equivalent = vocabulary.definitions.find(tag=>normalizeLabel(tag.label) === normalizeLabel(incoming.label));
    let tagId = equivalent?.id;
    if (!tagId) {
      tagId = vocabulary.definitions.some(tag=>tag.id === incoming.id) ? `tag-${randomUUID()}` : incoming.id;
      vocabulary = addDefinition(vocabulary,{id:tagId,label:incoming.label,group:incoming.group});
    }
    imported.push({steamTagId:rule.steamTagId,tagId,visible:false});
    console.log(`Приховане зіставлення #${rule.steamTagId}: «${incoming.label}».`);
  }

  const mappings = {
    ...target.mappings,
    mappings:[...target.mappings.mappings,...imported].sort((a,b)=>a.steamTagId-b.steamTagId),
  };
  validateMappings(mappings,vocabulary);
  console.log(`Нових зіставлень: ${imported.length}. Розбіжностей у назвах: ${conflicts}.`);
  if (flag !== '--write') {
    console.log('Попередній перегляд. Для запису повтори команду з --write.');
    return;
  }
  if (!imported.length) return;

  const backupRoot = resolve(targetPath,'data/backups/manual');
  await mkdir(backupRoot,{recursive:true});
  const backup = await mkdtemp(resolve(backupRoot,'steam-tag-migration-'));
  for (const path of [vocabularyPath,mappingPath])
    await copyFile(resolve(targetPath,path),resolve(backup,basename(path)));
  // Save definitions first. If the second write fails, a retry reuses those definitions.
  if (vocabulary !== target.vocabulary) await replace(resolve(targetPath,vocabularyPath),vocabulary);
  await replace(resolve(targetPath,mappingPath),mappings);
  console.log(`Збережено в новій копії. Резервні копії: ${backup}`);
}

main().catch(error=>{
  console.error(error.message);
  process.exitCode = 1;
});
