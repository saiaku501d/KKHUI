// Compatibility entry point for the former approval command.
import {readFile} from 'node:fs/promises';
import {buildApprovedTagCatalog} from './steam-tag-approval-core.mjs';

const readJson = async path => JSON.parse(await readFile(new URL('../'+path,import.meta.url),'utf8'));
const [preview,vocabulary,mappings,games] = await Promise.all([
  readJson('data/review/steam-tag-preview.json'),
  readJson('src/data/catalog-tags.json'),
  readJson('config/steam-tag-map.json'),
  readJson('src/data/games.json'),
]);
const {next} = buildApprovedTagCatalog({preview,vocabulary,mappings,games});
console.log(`Ігор із теґами у каталозі: ${next.assignments.length}`);
console.log('Каталог застосовує правила Steam під час читання знімка. Окремий запис призначень більше не потрібен.');
