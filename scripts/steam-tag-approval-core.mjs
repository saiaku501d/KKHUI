import {readGameAppId} from './steam-tags-core.mjs';

export function buildApprovedTagCatalog({preview,vocabulary,mappings,games}) {
  if (preview?.schemaVersion !== 1 || !Array.isArray(preview.rows)) throw Error('Невідома схема Steam-звіту');
  const knownTags = new Set(vocabulary.definitions.map(tag => tag.id));
  const rules = new Map();
  for (const {steamTagId,tagId,visible} of mappings.mappings) {
    if (!Number.isSafeInteger(steamTagId) || steamTagId < 1 || !knownTags.has(tagId)
      || rules.has(steamTagId) || (visible !== undefined && typeof visible !== 'boolean'))
      throw Error(`Некоректне правило Steam #${steamTagId} → ${tagId}`);
    rules.set(steamTagId,{tagId,visible});
  }
  const observed = new Map(preview.rows.map(row => [row.gameId,row]));
  const stored = new Map(vocabulary.assignments.map(assignment => [assignment.gameId,assignment.tags]));
  const allowed = new Set([...rules.values()].filter(rule=>rule.visible === true).map(rule=>rule.tagId));
  const assignments = [];
  let added = 0;
  for (const game of games) {
    const appId = readGameAppId(game);
    const row = observed.get(game.id);
    const matches = appId !== null && Number(row?.appId) === appId;
    const fresh = matches && row.status === 'ready' && Array.isArray(row.tags);
    const tags = new Map();
    const original = stored.get(game.id) ?? [];
    for (const {id,sources} of original) {
      const keepSteam = appId !== null && !fresh && (!row || matches) && allowed.has(id);
      const retained = sources.filter(source => source !== 'steam' || keepSteam);
      if (retained.length && knownTags.has(id)) tags.set(id,new Set(retained));
    }
    if (fresh) {
      for (const {steamTagId} of row.tags) {
        const rule = rules.get(Number(steamTagId));
        if (rule?.visible !== true) continue;
        const id = rule.tagId;
        const sources = tags.get(id) ?? new Set();
        if (!tags.has(id) && !original.some(tag => tag.id === id)) added++;
        sources.add('steam');
        tags.set(id,sources);
      }
    }
    if (tags.size) assignments.push({gameId:game.id,tags:[...tags].map(([id,sources]) => ({id,sources:[...sources]}))});
  }
  return {next:{...vocabulary,assignments},added};
}
