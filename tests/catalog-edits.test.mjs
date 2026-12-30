import assert from 'node:assert/strict';
import {execFile, spawn} from 'node:child_process';
import {once} from 'node:events';
import {cp, mkdtemp, readFile, rm, symlink, writeFile} from 'node:fs/promises';
import {createServer} from 'node:net';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {promisify} from 'node:util';
import {parse} from 'parse5';
import {parseSteamReleaseDate, steamReleaseEdit} from '../scripts/catalog-import-edits.mjs';

const run = promisify(execFile);

test('правка дати Steam зберігає точність і враховує тип релізу та джерело', () => {
  assert.equal(parseSteamReleaseDate('Feb 29, 2024'),'2024-02-29');
  assert.equal(parseSteamReleaseDate('24 February, 2022'),'2022-02-24');
  assert.equal(parseSteamReleaseDate('December 2024'),'2024-12');
  for (const date of ['Feb 29, 2025','Feb 30, 2024','Marzipan 2024','Coming soon','Q3 2024']) {
    assert.equal(parseSteamReleaseDate(date),undefined,date);
  }
  const game = {id:'example',steam:{appId:23},releaseStatus:'released',year:null};
  const snapshot = {appId:'23',checkedAt:'2026-11-27T09:00:00Z',
    data:{comingSoon:false,isEarlyAccess:false,releaseDate:'Feb 25, 2022'}};
  const edit = (fields,gameFields = {}) => steamReleaseEdit({...game,...gameFields},{...snapshot,data:{...snapshot.data,...fields}});
  assert.ok(edit({}));
  assert.ok(edit({},{year:2023}));
  assert.ok(edit({},{releaseStatus:'early_access'}).changes.some(change=>change.field === 'releaseStatus'));
  assert.equal(edit({comingSoon:true}),undefined);
  assert.equal(edit({isEarlyAccess:true}),undefined);
  assert.equal(edit({releaseDate:'Feb 25, 2027'}),undefined);
  assert.equal(edit({isEarlyAccess:null},{releaseStatus:'early_access'}),undefined);
  assert.equal(edit({},{dates:{releaseMilestone:{
    kind:'full_release',date:'2021-10-28',sourceUrl:'https://example.org/first-launch',
  }}}),undefined);
  assert.equal(steamReleaseEdit(game,{...snapshot,appId:'42'}),undefined);
});

const attr = (node,name) => node.attrs?.find(item=>item.name === name)?.value;
function* nodes(node) {
  yield node;
  for (const child of node.childNodes ?? []) yield* nodes(child);
}
function formData(html,action) {
  const form = [...nodes(parse(html))].find(node=>node.nodeName === 'form' && attr(node,'action') === action);
  assert.ok(form,`Не знайдено форму ${action}`);
  const data = new URLSearchParams();
  for (const control of nodes(form)) {
    const name = attr(control,'name');
    if (!name || attr(control,'disabled') !== undefined) continue;
    if (control.nodeName === 'input') {
      if (['checkbox','radio'].includes(attr(control,'type')) && attr(control,'checked') === undefined) continue;
      data.append(name,attr(control,'value') ?? '');
    }
    if (control.nodeName === 'textarea') data.append(name,control.childNodes.map(node=>node.value).join(''));
    if (control.nodeName === 'select') {
      const options = [...nodes(control)].filter(node=>node.nodeName === 'option');
      const selected = options.filter(node=>attr(node,'selected') !== undefined);
      for (const option of selected.length ? selected : options.slice(0,1)) data.append(name,attr(option,'value') ?? '');
    }
  }
  return data;
}

test('локальна панель застосовує редаговану правку, а не тільки фіксує рішення', async t => {
  const root = await mkdtemp(join(tmpdir(),'kkhui-catalog-edits-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const original = relative => new URL('../'+relative,import.meta.url);
  await Promise.all(['scripts','worker','src/data','src/lib','data/external','data/derived'].map(relative =>
    cp(original(relative),join(root,relative),{recursive:true})));
  await symlink(fileURLToPath(original('node_modules')),join(root,'node_modules'),'junction');
  const read = async path => JSON.parse(await readFile(join(root,path),'utf8'));
  const write = (path,value) => writeFile(join(root,path),JSON.stringify(value,null,2)+'\n');
  const gameFile = 'src/data/games.json';
  const developerFile = 'src/data/developers.json';
  const games = await read(gameFile);
  const game = games.find(entry=>entry.releaseStatus === 'released' && entry.steam?.appId && entry.developerIds.length);
  assert.ok(game);
  const gameIndex = games.indexOf(game);
  delete game.dates;
  game.year = null;
  game.localization.ru = 'not_collected';
  const appId = Number(game.steam.appId);
  const sourceUrl = `https://store.steampowered.com/app/${appId}/`;
  const checkedAt = '2026-11-27T09:00:00Z';
  await write(gameFile,games);
  // The copied history holds real edits; the test reads only the ones it applies.
  await write('src/data/edit-history.json',[]);
  // Milestones name edits of the real history: none here.
  await write('src/data/edit-milestones.json',[]);
  // The copied records of rejected suggestions are real ones too: the test reads only its own.
  await write('src/data/rejected-edits.json',[]);
  const releaseData = {comingSoon:false,releaseDate:'Feb 25, 2022'};
  const snapshot = (time,earlyAccess,added,missing,name) => ({
    provider:'steam',query:{cc:'us',l:'english'},entries:{
      [game.id]:{appId,checkedAt:time,data:{...releaseData,isEarlyAccess:earlyAccess}},
      'new-field':{appId:101,checkedAt:time,data:added},
      'missing-value':{appId:102,checkedAt:time,data:{isEarlyAccess:missing}},
      'other-change':{appId:103,checkedAt:time,data:{name,...added}},
    },
  });
  await write('data/external/steam.json',snapshot('2026-11-26T09:00:00Z',true,{},true,'Old title'));
  await run(process.execPath,['scripts/archive-steam.mjs'],{cwd:root});
  await write('data/external/steam.json',snapshot(checkedAt,false,{isEarlyAccess:false},null,'New title'));
  await run(process.execPath,['scripts/archive-steam.mjs'],{cwd:root});
  await run(process.execPath,['scripts/diff-steam-history.mjs'],{cwd:root});
  const {candidates} = await read('data/review/steam-history-changes.json');
  assert.deepEqual(candidates.map(item=>item.gameId).sort(),[game.id,'other-change'].sort());
  const history = candidates.find(item=>item.gameId === game.id);
  const historyId = 'history:'+history.id;
  assert.deepEqual(history.fields,[{
    field:'isEarlyAccess',label:'Ранній доступ у Steam',category:'release_metadata',before:true,after:false,
  }]);
  const simultaneous = candidates.find(item=>item.gameId === 'other-change');
  assert.deepEqual(simultaneous.fields.map(field=>field.field),['name']);
  assert.deepEqual(simultaneous.otherChangedFields,[]);
  const decisionsFile = 'data/review/queue-decisions.json';
  const oldDecision = {version:1,decisions:{[historyId]:{fingerprint:'old',verdict:'accepted'}}};
  await write(decisionsFile,oldDecision);
  await write('data/derived/steam-facts.json',{entries:{[game.id]:{
    appId:String(appId),sourceUrl,checkedAt,states:{uk:'unknown',ru:'listed'},
  }}});
  await run(process.execPath,['scripts/reconcile-steam.mjs'],{cwd:root});
  const listener = createServer().listen(0,'127.0.0.1');
  await once(listener,'listening');
  const {port} = listener.address();
  await new Promise(resolve=>listener.close(resolve));
  const editor = 'scripts/editor-panel.mjs';
  const script = await readFile(original(editor),'utf8');
  await writeFile(join(root,editor),script.replace('const PORT = 4311;',`const PORT = ${port};`));
  const server = spawn(process.execPath,[editor],{cwd:root,stdio:['ignore','pipe','ignore']});
  t.after(async () => { if (server.exitCode === null && server.signalCode === null) { server.kill(); await once(server,'exit'); } });
  await Promise.race([
    once(server.stdout,'data',{signal:AbortSignal.timeout(4000)}),
    once(server,'exit').then(([code])=>assert.fail(`Редактор завершився: ${code}`)),
  ]);
  const base = `http://127.0.0.1:${port}`;
  const get = async path => {
    const response = await fetch(base+path);
    const html = await response.text();
    assert.equal(response.status,200,html);
    return html;
  };
  const post = async (path,body,status=303) => {
    const response = await fetch(base+path,{method:'POST',body,redirect:'manual'});
    assert.equal(response.status,status,await response.text());
    return response.headers.get('location');
  };
  const review = async (location,action,changes={},status=303) => {
    const form = formData(await get(location),'/decision');
    form.set('action',action);
    for (const [field,value] of Object.entries(changes)) form.set(field,value);
    return post('/decision',form,status);
  };

  assert.doesNotMatch(await get('/'),/Ранній доступ у Steam/);
  const historyPage = await get(`/?source=steam_history&id=${encodeURIComponent(historyId)}`);
  assert.match(historyPage,/>Спостереження</);
  assert.match(historyPage,/Є позначка раннього доступу/);
  assert.match(historyPage,/Позначки раннього доступу немає/);
  assert.doesNotMatch(historyPage,/action="\/decision"/);
  const historyItem = (await read('data/review/unified-queue.json')).items.find(item=>item.id === historyId);
  const historyForm = formData(await get('/?id='+encodeURIComponent('steam-release:'+game.id)),'/decision');
  historyForm.set('id',historyId);
  historyForm.set('fingerprint',historyItem.fingerprint);
  historyForm.set('action','accept');
  await post('/decision',historyForm,409);
  assert.deepEqual(await read(decisionsFile),oldDecision);

  const form = formData(await get(`/game-editor?id=${game.id}`),'/game-editor/save');
  form.set('title','Назва в пропозиції');
  const manual = await post('/game-editor/save',form);
  assert.deepEqual(await read(gameFile),games);
  assert.match(await get(manual),/Правку подано на перевірку/);
  assert.match(await get(await review(manual,'accept',{'change.0':'Назва від редактора'})),/Правку застосовано/);
  assert.equal((await read(gameFile))[gameIndex].title,'Назва від редактора');

  // The engine and its version: the editor splits «Unreal Engine 4.27»; the queue splits a version typed into the
  // engine; the public explanation of the decision goes to the history, the note for the moderator does not.
  const engineForm = formData(await get(`/game-editor?id=${game.id}`),'/game-editor/save');
  engineForm.set('engine','Unreal Engine 4.27');
  const engineProposal = await post('/game-editor/save',engineForm);
  const engineEdit = Object.values((await read('data/review/catalog-edits.json')).entries).map(entry=>entry.edit)
    .find(edit=>edit.recordId === game.id && edit.changes.some(change=>change.field === 'engineVersion'));
  assert.deepEqual(engineEdit.changes.map(change=>[change.field,change.after]),[['engine','Unreal Engine'],['engineVersion','4.27']]);
  const enginePage = await get(engineProposal);
  assert.match(enginePage,/Пояснення для сайту \(публічне, необов'язково\)/);
  // The record's own pages beside the edit, to check it against them.
  assert.match(enginePage,/<details class="resources" open><summary>Ресурси гри/);
  assert.match(enginePage,/Примітка для себе \(не публікується\)/);
  assert.match(await get(await review(engineProposal,'accept',{'change.0':'Unreal Engine 5.3','change.1':'',
    note:'Звірено з титрами',explanation:'Версію уточнено  за титрами гри.'})),/Правку застосовано/);
  const engineGame = (await read(gameFile))[gameIndex];
  assert.deepEqual([engineGame.engine,engineGame.engineVersion],['Unreal Engine','5.3']);
  const engineHistory = (await read('src/data/edit-history.json')).at(-1);
  assert.equal(engineHistory.explanation,'Версію уточнено за титрами гри.');
  // When it was made (saved in the editor) and when applied, both in the history.
  assert.ok(engineHistory.submittedAt && engineHistory.submittedAt < engineHistory.appliedAt);
  assert.deepEqual(engineHistory.changes.map(change=>change.field),game.engine === 'Unreal Engine' ? ['engineVersion'] : ['engine','engineVersion']);
  assert.doesNotMatch(JSON.stringify(engineHistory),/Звірено з титрами/);
  assert.match(await get(engineProposal),/Пояснення для сайту:<\/strong> Версію уточнено за титрами гри\./);

  // Опис каталогу редагується в основній формі гри, а в чергу йде окремою правкою.
  const editorPage = await get(`/game-editor?id=${game.id}`);
  assert.doesNotMatch(editorPage,/action="\/game-editor\/description"/);
  assert.match(editorPage,/data-developer-picker/);
  assert.deepEqual([...editorPage.match(/<select id="uk" name="uk">([\s\S]*?)<\/select>/)[1].matchAll(/value="([^"]+)"/g)].map(m=>m[1]),
    ['available','unavailable','not_collected']);
  const descriptionForm = formData(editorPage,'/game-editor/save');
  descriptionForm.set('description','Опис із основної форми');
  const descriptionProposal = await post('/game-editor/save',descriptionForm);
  assert.match(await get(await review(descriptionProposal,'accept')),/Правку застосовано/);
  assert.equal((await read('src/data/game-descriptions.json'))[game.id],'Опис із основної форми');
  assert.equal((await read(gameFile))[gameIndex].title,'Назва від редактора');

  const release = `/?id=${encodeURIComponent('steam-release:'+game.id)}`;
  const language = `/?id=${encodeURIComponent('steam-localization:'+game.id+':ru')}`;
  assert.match(await get(release),/value="2022-02-25"/);
  await review(release,'accept',{'change.1.date':'2022-02-31'},422);
  assert.equal((await read(gameFile))[gameIndex].year,null);
  await review(release,'accept',{'change.1.date':'2022-02-26'});
  await review(language,'accept');
  const applied = (await read(gameFile))[gameIndex];
  assert.equal(applied.title,'Назва від редактора');
  assert.equal(applied.year,2022);
  assert.equal(applied.localization.ru,'available');
  assert.deepEqual(applied.dates.releaseMilestone,{date:'2022-02-26',kind:'full_release',sourceUrl});
  assert.match(await get(release),/>Застосовано</);

  // Кожна застосована правка потрапляє в публічну історію: що було, що стало й звідки правка.
  const appliedHistory = (await read('src/data/edit-history.json')).filter(entry=>entry.subject.id === game.id);
  const changeOf = field => appliedHistory.flatMap(entry=>entry.changes.map(change=>({...change,origin:entry.origin}))).find(change=>change.field === field);
  assert.deepEqual(changeOf('title'),{field:'title',before:game.title,after:'Назва від редактора',origin:'editor'});
  assert.equal(changeOf('catalogDescription').after,'Опис із основної форми');
  assert.equal(changeOf('dates.releaseMilestone').origin,'steam');
  assert.equal(changeOf('localization.ru').after,'available');
  assert.ok(appliedHistory.every(entry=>entry.subject.kind === 'game' && !('note' in entry)));

  // A description from itch.io: the queue shows it as plain fields, the editor fixes the text, the fix is applied.
  const itchLink = {id:'link-itch-test',platform:'itch',label:'itch.io',url:'https://dev.itch.io/game',roles:['distribution'],public:true};
  const withLink = (await read(gameFile)).map(item => item.id === game.id ? {...item,links:[...item.links,itchLink]} : item);
  await write(gameFile,withLink);
  await writeFile(join(root,'queue-itch.mjs'),`
    import {readFile} from "node:fs/promises";
    import {makeCatalogEdit, queueImportedEdits} from "./scripts/catalog-edits.mjs";
    import {withItchDescription} from "./scripts/itch-descriptions-core.mjs";
    const game = JSON.parse(await readFile("src/data/games.json","utf8")).find(item => item.id === ${JSON.stringify(game.id)});
    const link = game.links.find(item => item.id === "link-itch-test");
    const after = withItchDescription(game, link, "Raw text from itch.io\\nwith a [broken] line.", "2026-12-07");
    const edit = makeCatalogEdit({id:"itch-description:" + game.id, origin:"itch",
      kind:"game", recordId:game.id, before:game, after, title:"Гра", sourceUrl:link.url, observedAt:"2026-12-07T10:00:00Z"});
    edit.sourceChanges = [{linkId:link.id, url:link.url, before:"Raw text from itch.io.", after:"Raw text from itch.io\\nwith a [broken] line."}];
    await queueImportedEdits(new Map([["itch-description:" + game.id, edit]]));
  `);
  await run(process.execPath,['queue-itch.mjs'],{cwd:root});
  const itchItem = `/?id=${encodeURIComponent('itch-description:'+game.id)}`;
  const itchPage = await get(itchItem);
  assert.match(itchPage,/name="change\.0\.desc\.0\.text"/);
  assert.match(itchPage,/Що змінилося на dev\.itch\.io з минулого разу/);
  // The list and an edit are separate pages; the edit leads back to the list.
  const listPage = await get('/');
  assert.match(listPage,/class="list"/);
  assert.doesNotMatch(listPage,/Перегляд і рішення/);
  assert.match(itchPage,/← До списку/);
  assert.doesNotMatch(itchPage,/class="list"/);
  assert.doesNotMatch(itchPage,/&quot;linkId&quot;/);
  assert.match(itchPage,/<details class="json">|name="change\.0\.desc\.0\.language"/);
  await review(itchItem,'accept',{'change.0.desc.0.text':'Виправлений текст опису з itch.io.','change.0.desc.0.language':'uk'});
  assert.deepEqual((await read(gameFile))[gameIndex].sourceDescriptions.find(entry => entry.linkId === 'link-itch-test'),
    {linkId:'link-itch-test',language:'uk',text:'Виправлений текст опису з itch.io.',observedOn:'2026-12-07'});

  const developerId = game.developerIds[0];
  const developers = await read(developerFile);
  const developerForm = formData(await get(`/developer-editor?id=${developerId}`),'/developer-editor/save');
  developerForm.set('name','Ім’я в пропозиції');
  const developer = await post('/developer-editor/save',developerForm);
  assert.deepEqual(await read(developerFile),developers);
  const afterConcurrent = structuredClone(developers);
  afterConcurrent.find(item=>item.id === developerId).name = 'Новіше ім’я';
  await write(developerFile,afterConcurrent);
  await review(developer,'accept',{},409);
  assert.deepEqual(await read(developerFile),afterConcurrent);
  await review(developer,'reject');
  assert.match(await get(developer),/>Відхилено</);

  const descriptionsPath = 'data/external/steam-descriptions.json';
  const descriptions = await read(descriptionsPath);
  const {makeCatalogEdit,queueSteamDescriptions} = await import(pathToFileURL(join(root,'scripts/catalog-edits.mjs')).href);
  const id = 'steam-description:'+game.id;
  const newDescription = makeCatalogEdit({id,kind:'steamDescription',origin:'steam',recordId:game.id,appId,sourceUrl,
    before:{entry:descriptions.entries[game.id]},after:{entry:{appId,language:'uk',shortDescription:'Текст зі Steam'}}});
  assert.equal(await queueSteamDescriptions(new Map([[id,newDescription]])),1);
  assert.deepEqual(await read(descriptionsPath),descriptions);
  await review('/?id='+encodeURIComponent(id),'accept',{'change.0.text':'Перевірений український текст'});
  assert.deepEqual((await read(descriptionsPath)).entries[game.id],{appId,language:'uk',shortDescription:'Перевірений український текст'});

  // Правки, подані до перенесення застережень у твердження, ще можуть лежати в черзі.
  const editsFile = 'data/review/catalog-edits.json';
  const legacyGame = {...structuredClone(applied),id:'game-legacy-queue',slug:'legacy-queue',title:'Стара правка',
    cover:null,steam:{appId:null,listingStatus:'not_collected'},regionalAvailability:[],
    links:[
      {id:'link-patreon',platform:'patreon',roles:['support'],label:'Patreon',url:'https://www.patreon.com/example',public:true},
      {id:'link-site',platform:'website',roles:['official'],label:'Офіційний сайт',url:'https://example.org/',public:true},
    ],
    sourceDescriptions:[{linkId:'link-site',language:'en',text:'About the studio',observedOn:'2026-12-06'}],
    warnings:{reviewStatus:'not_collected',manualOverride:null,manualReason:null,findings:[]}};
  delete legacyGame.updatedAt;
  // Before covers had three sources a game had a single «cover»; an old queued game still carries it.
  delete legacyGame.covers;
  const currentDeveloper = (await read(developerFile)).find(item=>item.id === developerId);
  const legacyEdits = [
    makeCatalogEdit({id:'catalog:legacy-game',kind:'game',recordId:legacyGame.id,after:legacyGame,create:true}),
    makeCatalogEdit({id:'catalog:legacy-profile',kind:'developer',recordId:developerId,before:currentDeveloper,
      after:{...currentDeveloper,profile:{about:'',history:'',warnings:[
        {level:'warning',summary:'Старе',description:'Опис',sourceUrl:'https://example.org/old'},
      ]}}}),
    makeCatalogEdit({id:'catalog:legacy-history',kind:'developer',recordId:developerId,before:currentDeveloper,
      after:{...currentDeveloper,profile:{about:'',history:'Текст, який треба перенести'}}}),
    makeCatalogEdit({id:'catalog:legacy-about',kind:'developer',recordId:developerId,before:currentDeveloper,
      after:{...currentDeveloper,profile:{about:'Опис студії',history:''}}}),
  ];
  const store = await read(editsFile);
  for (const edit of legacyEdits) store.entries[edit.id] = {edit};
  await write(editsFile,store);
  await review('/?id='+encodeURIComponent('catalog:legacy-game'),'accept');
  const created = (await read(gameFile)).find(item=>item.id === legacyGame.id);
  assert.ok(created);
  assert.equal(Object.hasOwn(created,'warnings'),false);
  assert.equal(Object.hasOwn(created,'cover'),false);
  assert.equal(Object.hasOwn(created,'covers'),false);
  // Посилання зберігаються в сталому порядку незалежно від порядку внесення.
  assert.deepEqual(created.links.map(link=>link.id),['link-site','link-patreon']);
  // Опис із джерела проходить чергу й перевірку даних разом із посиланням, до якого прив'язаний.
  assert.deepEqual(created.sourceDescriptions,[{linkId:'link-site',language:'en',text:'About the studio',observedOn:'2026-12-06'}]);
  await review('/?id='+encodeURIComponent('catalog:legacy-profile'),'accept',{},422);
  assert.equal(Object.hasOwn((await read(developerFile)).find(item=>item.id === developerId),'profile'),
    Object.hasOwn(currentDeveloper,'profile'));
  await review('/?id='+encodeURIComponent('catalog:legacy-history'),'accept',{},422);
  await review('/?id='+encodeURIComponent('catalog:legacy-about'),'accept');
  assert.deepEqual((await read(developerFile)).find(item=>item.id === developerId).profile,{about:'Опис студії'});

  // One form, two edits (the game's fields and its description): one group, kept in the history of both.
  const pairForm = formData(await get(`/game-editor?id=${game.id}`),'/game-editor/save');
  pairForm.set('titleTranslation','Переклад з парою');
  // Synonyms: one a line, each once (case aside).
  pairForm.set('synonyms','Перша назва\nперша назва\n\nДруга назва');
  pairForm.set('description','Опис з парою');
  await post('/game-editor/save',pairForm);
  const pair = Object.values((await read('data/review/catalog-edits.json')).entries)
    .filter(entry=>!entry.decision && entry.edit.recordId === game.id).map(entry=>entry.edit);
  assert.deepEqual(pair.map(edit=>edit.kind).sort(),['description','game']);
  assert.match(pair[0].group,/^form-[0-9a-f-]{36}$/);
  assert.equal(pair[0].group,pair[1].group);
  for (const edit of pair) assert.match(await get(await review(`/?id=${encodeURIComponent(edit.id)}`,'accept')),/Правку застосовано/);
  const grouped = (await read('src/data/edit-history.json')).filter(entry=>entry.group === pair[0].group);
  assert.equal(grouped.length,2);
  assert.deepEqual((await read(gameFile)).find(entry=>entry.id === game.id).synonyms,['Перша назва','Друга назва']);
  assert.ok(grouped.some(entry=>entry.changes.some(change=>change.field === 'synonyms')),'синоніми — в історії правок');

  // A visitor's suggestion whose value the moderator changed: «accepted with changes»; the editor's own one sent
  // through the public form (the box «Це моя правка»): the editor's, never «changed».
  const proposeVisitorEdit = async (id,ref,titleTranslation) => {
    const current = (await read(gameFile)).find(entry=>entry.id === game.id);
    const store = await read(editsFile);
    store.entries[id] = {edit:{...makeCatalogEdit({id,origin:'community',kind:'game',recordId:game.id,before:current,after:{...current,titleTranslation}}),ref}};
    await write(editsFile,store);
    return '/?id='+encodeURIComponent(id);
  };
  const visitorPage = await proposeVisitorEdit('community:7K2MXQ4P','7K2MXQ4P','Від відвідувача');
  assert.match(await get(visitorPage),/name="mine" value="1"> Це моя правка/);
  assert.match(await get(await review(visitorPage,'accept',{'change.0':JSON.stringify('Виправлено редактором')})),/Правку застосовано/);
  const minePage = await proposeVisitorEdit('community:8M3NYR5Q','8M3NYR5Q','Від редактора через форму');
  assert.match(await get(await review(minePage,'accept',{'change.0':JSON.stringify('Теж змінено'),mine:'1'})),/Правку застосовано/);
  const finalHistory = await read('src/data/edit-history.json');
  const byRef = ref => finalHistory.find(entry=>entry.ref === ref);
  assert.deepEqual([byRef('7K2MXQ4P').origin,byRef('7K2MXQ4P').adjusted],['community',true]);
  assert.deepEqual([byRef('8M3NYR5Q').origin,byRef('8M3NYR5Q').adjusted],['editor',undefined]);
  assert.doesNotMatch(await get('/?id='+encodeURIComponent('catalog:legacy-about')),/Це моя правка/,'лише для пропозицій відвідувачів');

  // A rejected visitor's suggestion leaves a public record: free text only when its box is ticked, as the moderator
  // left it (an address — its site only, a forbidden one not at all); reset takes the record back.
  const rejectedFile = 'src/data/rejected-edits.json';
  const spamPage = await proposeVisitorEdit('community:9P4QZS6R','9P4QZS6R','Купуй тут https://mega.nz/file/abc');
  const spamHtml = await get(spamPage);
  assert.match(spamHtml,/name="publishChoice" value="1"/);
  assert.match(spamHtml,/<input type="checkbox" name="publish\.0" value="1"> Публікувати це значення, якщо відхилю/,'вільний текст — без позначки');
  const blockedForm = formData(spamHtml,'/decision');
  blockedForm.set('action','reject');
  blockedForm.set('publish.0','1');
  await post('/decision',blockedForm,422);
  assert.deepEqual(await read(rejectedFile),[],'заборонена адреса не публікується');
  assert.match(await get(await review(spamPage,'reject',{'publish.0':'1','change.0':JSON.stringify('Переклад (див. https://example.com/x).'),explanation:'Рекламний текст.'})),/Відхилено/);
  let [record] = await read(rejectedFile);
  assert.equal(record.ref,'9P4QZS6R');
  assert.equal(record.explanation,'Рекламний текст.');
  assert.deepEqual(record.changes,[{field:'titleTranslation',before:(await read(gameFile)).find(entry=>entry.id === game.id).titleTranslation,
    proposed:'Переклад (див. example.com).',edited:true}]);
  await review(spamPage,'reset');
  assert.deepEqual(await read(rejectedFile),[],'скинуте рішення забирає запис');
  await review(spamPage,'reject');
  [record] = await read(rejectedFile);
  assert.deepEqual(record.changes.map(change=>[change.field,change.hidden,change.proposed]),[['titleTranslation',true,undefined]],'без позначки — без значення');
  // Rejected again from the panel (filter «Відхилено»), with a value chosen: the same record, now with it.
  assert.match(await get(spamPage),/<input type="checkbox" name="publish\.0" value="1"> Публікувати/,'відхилену можна відхилити ще раз');
  await review(spamPage,'reject',{'publish.0':'1','change.0':JSON.stringify('Почищено')});
  const [again] = await read(rejectedFile);
  assert.equal(again.id,record.id,'сторінка лишається та сама');
  assert.deepEqual(again.changes[0].proposed,'Почищено');
  // The editor's own one through the form: no record.
  await review(spamPage,'reset');
  await review(spamPage,'reject',{mine:'1'});
  assert.deepEqual(await read(rejectedFile),[]);
});
