/** Pure catalog/Steam tag dictionary operations. No I/O or network access. */
import { randomUUID } from 'node:crypto';

export const GROUPS = Object.freeze({
  format: 'Формат',
  mechanics: 'Механіка',
  visual: 'Візуальний стиль',
  theme: 'Тематика',
  other: 'Інше',
});

// Optional glossary additions: definitions only, no automatic assignment to games.
export const SUGGESTED_TAGS = Object.freeze([
  {id: 'multiple-endings', label: 'Кілька кінцівок', group: 'mechanics'},
  {id: 'nonlinear-story', label: 'Нелінійний сюжет', group: 'mechanics'},
  {id: 'character-customization', label: 'Налаштування персонажа', group: 'mechanics'},
  {id: 'point-and-click', label: 'Point-and-click', group: 'mechanics'},
  {id: 'exploration', label: 'Дослідження', group: 'mechanics'},
  {id: 'hand-drawn', label: 'Мальована графіка', group: 'visual'},
  {id: '2d', label: '2D', group: 'visual'},
  {id: '3d', label: '3D', group: 'visual'},
  {id: 'multiple-protagonists', label: 'Кілька протагоністів', group: 'theme'},
  {id: 'mystery', label: 'Таємниця', group: 'theme'},
  {id: 'episodic', label: 'Епізодична гра', group: 'format'},
  {id: 'short-game', label: 'Коротка гра', group: 'format'},
]);

export const isValidTagId = (id) => typeof id === 'string'
  && id.length <= 48 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id);
export const isValidTagLabel = (label) => typeof label === 'string'
  && label.trim().length >= 2 && label.trim().length <= 80;
const normalized = (value) => String(value).trim().toLocaleLowerCase('uk-UA');
const fail = (message) => { throw new Error(message); };
export const clone = (value) => structuredClone(value);

export function validateVocabulary(data) {
  if (!data || !Array.isArray(data.definitions) || !Array.isArray(data.assignments)) {
    fail('catalog-tags.json має містити масиви definitions і assignments');
  }
  const ids = new Set(), labels = new Set();
  for (const tag of data.definitions) {
    if (!isValidTagId(tag?.id)) fail(`Недопустимий ID тегу: ${String(tag?.id)}`);
    if (!isValidTagLabel(tag?.label)) fail(`Недопустима назва тегу: ${tag.id}`);
    if (!Object.hasOwn(GROUPS, tag?.group)) fail(`Невідома група тегу ${tag.id}: ${tag.group}`);
    if (ids.has(tag.id)) fail(`Повтор ID тегу: ${tag.id}`);
    ids.add(tag.id);
    if (labels.has(normalized(tag.label))) fail(`Повтор назви тегу: ${tag.label}`);
    labels.add(normalized(tag.label));
  }
  // Do not rewrite existing assignments; only confirm the structural contract.
  for (const a of data.assignments) {
    if (typeof a?.gameId !== 'string' || !Array.isArray(a?.tags)) fail('Некоректний запис assignments');
  }
  return data;
}

export function validateMappings(data, vocabulary) {
  if (!data || !Array.isArray(data.mappings)) fail('steam-tag-map.json має містити масив mappings');
  const known = new Set(vocabulary.definitions.map(x => x.id));
  const used = new Set();
  for (const mapping of data.mappings) {
    if (!Number.isSafeInteger(mapping?.steamTagId) || mapping.steamTagId < 1)
      fail(`Некоректний Steam Tag ID: ${mapping?.steamTagId}`);
    if (!known.has(mapping.tagId)) fail(`Невідомий тег каталогу для Steam #${mapping.steamTagId}: ${mapping.tagId}`);
    if (Object.hasOwn(mapping,'visible') && typeof mapping.visible !== 'boolean')
      fail(`Некоректна видимість Steam #${mapping.steamTagId}`);
    if (used.has(mapping.steamTagId)) fail(`Повтор Steam Tag ID #${mapping.steamTagId}`);
    used.add(mapping.steamTagId);
  }
  return data;
}

export function addDefinition(data, {id, label, group}) {
  validateVocabulary(data);
  id = String(id ?? '').trim();
  label = String(label ?? '').trim();
  group = String(group ?? '').trim();
  if (!isValidTagId(id)) fail('ID тегу: лише латиниця, цифри й дефіси, максимум 48 символів');
  if (!isValidTagLabel(label)) fail('Назва тегу: від 2 до 80 символів');
  if (!Object.hasOwn(GROUPS, group)) fail('Потрібно вибрати одну з доступних груп');
  if (data.definitions.some(t => t.id === id)) fail(`Тег ${id} уже існує`);
  if (data.definitions.some(t => normalized(t.label) === normalized(label))) fail(`Назва «${label}» уже існує`);
  const next = clone(data);
  next.definitions.push({id,label,group});
  next.definitions.sort((a,b) => a.label.localeCompare(b.label,'uk'));
  validateVocabulary(next);
  return next;
}

export function updateDefinition(data, {id, label, group, previous}) {
  validateVocabulary(data);
  const existing = data.definitions.find(t => t.id === id);
  if (!existing) fail(`Тег не знайдено: ${id}`);
  if (JSON.stringify(existing) !== previous) fail('Цей тег змінився після відкриття форми. Онови сторінку.');
  label = String(label ?? '').trim();
  group = String(group ?? '').trim();
  if (!isValidTagLabel(label)) fail('Назва тегу: від 2 до 80 символів');
  if (!Object.hasOwn(GROUPS,group)) fail('Невідома група');
  if (data.definitions.some(t => t.id !== id && normalized(t.label) === normalized(label))) fail(`Назва «${label}» уже існує`);
  const next = clone(data);
  const item = next.definitions.find(x => x.id === id);
  item.label = label;
  item.group = group;
  next.definitions.sort((a,b) => a.label.localeCompare(b.label,'uk'));
  validateVocabulary(next);
  return next;
}

export function seedDefinitions(data) {
  let next = clone(data);
  let added = 0;
  for (const suggestion of SUGGESTED_TAGS) {
    if (next.definitions.some(t => t.id === suggestion.id || normalized(t.label) === normalized(suggestion.label))) continue;
    next = addDefinition(next,suggestion);
    added++;
  }
  return {next,added};
}

export function setMapping(mappingData, vocabulary, {steamTagId, tagId, previous}) {
  validateVocabulary(vocabulary);
  validateMappings(mappingData,vocabulary);
  const n = Number(steamTagId);
  if (!Number.isSafeInteger(n) || n < 1) fail('Steam Tag ID має бути додатним цілим числом');
  if (!vocabulary.definitions.some(t => t.id === tagId)) fail('Обери наявний тег каталогу');
  const original = mappingData.mappings.find(x => x.steamTagId === n);
  const currentTag = original?.tagId ?? '';
  // Prevent silently changing an existing mapping opened before someone else edited it.
  if (currentTag !== previous) fail(`Steam #${n} змінився після відкриття форми. Онови сторінку.`);
  const next = clone(mappingData);
  const existing = next.mappings.find(x => x.steamTagId === n);
  if (existing) existing.tagId = tagId;
  else next.mappings.push({steamTagId:n,tagId,visible:false});
  next.mappings.sort((a,b)=>a.steamTagId-b.steamTagId);
  validateMappings(next,vocabulary);
  return next;
}

export function removeMapping(mappingData,vocabulary,{steamTagId,previous}) {
  validateMappings(mappingData,vocabulary);
  const n = Number(steamTagId);
  const item = mappingData.mappings.find(x => x.steamTagId === n);
  if (!item || item.tagId !== previous) fail('Відповідність змінилася або вже видалена. Онови сторінку.');
  const next = clone(mappingData);
  next.mappings = next.mappings.filter(x => x.steamTagId !== n);
  return next;
}

export function summarize(preview,vocabulary,mappingData) {
  const assigned = new Map(vocabulary.definitions.map(t => [t.id,new Set()]));
  for (const a of vocabulary.assignments) {
    for (const t of a.tags ?? []) assigned.get(t.id)?.add(a.gameId);
  }
  const mapped = new Map(mappingData.mappings.map(x=>[x.steamTagId,x.tagId]));
  const candidates = new Map();
  const rows = Array.isArray(preview?.rows) ? preview.rows : [];
  for (const row of rows) {
    if (row.status !== 'ready' || !Array.isArray(row.tags)) continue;
    for (const tag of row.tags) {
      const id = Number(tag.steamTagId);
      if (!Number.isSafeInteger(id) || id < 1) continue;
      let entry = candidates.get(id);
      if (!entry) {
        entry = {steamTagId:id, name:'', games:new Map()};
        candidates.set(id,entry);
      }
      if (tag.name && !entry.name) entry.name = String(tag.name).slice(0,120);
      entry.games.set(row.gameId, {gameId:row.gameId,title:String(row.title??row.gameId),appId:row.appId});
    }
  }
  const items = [...candidates.values()].map(c=>({
    steamTagId:c.steamTagId, name:c.name || `#${c.steamTagId}`,
    usage:c.games.size, games:[...c.games.values()],
    mappedId:mapped.get(c.steamTagId) ?? '',
  })).sort((a,b)=>b.usage-a.usage || a.steamTagId-b.steamTagId);
  return {
    candidates:items,
    assignedCounts:new Map([...assigned].map(([id,set])=>[id,set.size])),
    observedRows:rows.length,
    mappedCount:mappingData.mappings.length,
    unassignedCount:items.filter(x=>!x.mappedId).length,
  };
}

export function reviewSteamCandidate({preview,vocabulary,mappings}, form, at) {
  const {status, tagId, previous, previousReview} = form;
  const steamTagId = Number(form.steamTagId);
  const history = mappings.reviewHistory ?? [];
  const latest = history.findLast(item => item.steamTagId === steamTagId);
  const candidate = summarize(preview,vocabulary,mappings).candidates.find(item => item.steamTagId === steamTagId);
  const current = mappings.mappings.find(item => item.steamTagId === steamTagId)?.tagId ?? '';
  if ((!candidate && !latest && !current) || !Number.isSafeInteger(steamTagId) || steamTagId < 1)
    fail('Кандидата Steam не знайдено');
  if (current !== previous || (latest?.at ?? '') !== previousReview)
    fail('Рішення змінилося після відкриття форми. Онови сторінку.');
  const note = String(form.note ?? '').trim();
  if (note.length > 500) fail('Примітка має містити не більше 500 символів');
  let next;
  if (status === 'mapped') next = setMapping(mappings,vocabulary,{steamTagId,tagId,previous});
  else if (current && ['shown','hidden'].includes(status)) {
    next = clone(mappings);
    next.mappings.find(item=>item.steamTagId === steamTagId).visible = status === 'shown';
  } else if (['deferred','rejected','pending','unmapped'].includes(status)) {
    if (current && status !== 'unmapped') fail('Видимість зіставленого теґу змінюється окремо.');
    next = current ? removeMapping(mappings,vocabulary,{steamTagId,previous}) : clone(mappings);
  }
  else fail('Ця дія недоступна для поточного стану кандидата');
  next.reviewHistory = [...history, {
    steamTagId, name:candidate?.name ?? latest?.name ?? `#${steamTagId}`, status,
    tagId:status === 'mapped' ? tagId : current || undefined, note, at,
  }];
  return next;
}

export function createSteamDisplayRule(state, form, at) {
  const label = String(form.label ?? '').trim();
  const group = String(form.group ?? '').trim();
  const existing = state.vocabulary.definitions.find(tag => normalized(tag.label) === normalized(label));
  if (existing && existing.group !== group)
    fail(`Теґ «${existing.label}» уже є в іншій категорії. Обери його зі словника.`);
  const id = existing?.id ?? `tag-${randomUUID()}`;
  const vocabulary = existing ? state.vocabulary : addDefinition(state.vocabulary,{id,label,group});
  const mappings = reviewSteamCandidate({...state,vocabulary},{...form,status:'mapped',tagId:id},at);
  return {vocabulary,mappings,id};
}
