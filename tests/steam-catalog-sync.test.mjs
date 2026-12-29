import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

test('Steam catalog sync keeps useful snapshots through incomplete and blocked runs', async t => {
  const fixture = await mkdtemp(join(tmpdir(),'steam-catalog-sync-'));
  t.after(() => rm(fixture,{recursive:true,force:true}));
  const files = [
    'scripts/sync-steam-catalog.mjs','scripts/check-steam.mjs','scripts/archive-steam.mjs',
    'scripts/check-steam-localizations.mjs','scripts/steam-localizations-core.mjs',
    'scripts/normalize-steam.mjs','scripts/reconcile-steam.mjs','scripts/diff-steam-history.mjs',
    'scripts/review-queue.mjs','scripts/steam-cover-pipeline.mjs','scripts/steam-cover-lib.mjs',
    'scripts/catalog-edits.mjs','scripts/edit-fields.mjs','scripts/pending-edits.mjs','scripts/edit-history.mjs','scripts/catalog-import-edits.mjs','scripts/game-dates.mjs','scripts/itch-cover-lib.mjs','scripts/covers-core.mjs',
    'scripts/warning-claims-core.mjs','src/lib/warning-scores.ts','src/lib/labels.ts','src/lib/platforms.ts',
    'scripts/check-steam-regions.mjs','scripts/steam-regions-core.mjs','scripts/steam-curator-core.mjs','scripts/engines.mjs','scripts/decision-explanation.mjs','scripts/rejected-edits.mjs','scripts/link-policy.mjs',
  ];
  for (const dir of ['scripts','src/lib','src/data','data/external','data/derived']) {
    await mkdir(join(fixture,dir),{recursive:true});
  }
  await Promise.all(files.map(file=>cp(new URL('../'+file,import.meta.url),join(fixture,file))));
  await symlink(fileURLToPath(new URL('../node_modules',import.meta.url)),join(fixture,'node_modules'),'junction');

  const read = file=>readFile(join(fixture,file),'utf8');
  const write = (file,value)=>writeFile(join(fixture,file),JSON.stringify(value,null,2)+'\n');
  const coverUrl = 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1602920/old.jpg';
  const games = [
    {id:'test-a',title:'The Last Barbarian Rebirth',covers:{steam:coverUrl},steam:{appId:1602920},releaseStatus:'released',year:null,localization:{uk:'not_collected',ru:'not_collected'},
      links:[{id:'steam-a',platform:'steam',label:'Steam',url:'https://store.steampowered.com/app/1602920/',roles:['distribution'],public:true}],
      regionalAvailability:[]},
    {id:'test-b',title:'Тест B',steam:{appId:731},localization:{uk:'not_collected',ru:'unknown'}},
  ];
  const paths = {
    games:'src/data/games.json', raw:'data/external/steam.json', facts:'data/derived/steam-facts.json',
    coverage:'data/reports/steam-sync.html', covers:'data/review/steam-cover-candidates.json',
    tables:'data/external/steam-localizations.json',
  };
  await write(paths.games,games);
  const oldFact = {
    appId:'731', checkedAt:'2025-02-01T12:00:00.000Z',sourceUrl:'https://store.steampowered.com/app/731/',
    listedLanguages:['english','russian'],states:{uk:'not_listed',ru:'listed'},
  };
  await write(paths.facts,{provider:'steam',entries:{'test-b':oldFact}});
  const mockPath = join(fixture,'mock.mjs');
  await writeFile(mockPath,`
globalThis.fetch = async address => {
  if (process.env.STEAM_TEST_BLOCKED === '1') return new Response('',{status:403});
  const url = new URL(address);
  if (url.hostname === 'store.steampowered.com') {
    const id = url.searchParams.get('appids');
    return Response.json({[id]:{success:true,data:{name:'Test',supported_languages:id==='1602920'?'English':null,
      release_date:{coming_soon:false,date:'Feb 25, 2022'},genres:[{id:'23'}],
    }}});
  }
  if (url.hostname === 'api.steampowered.com') {
    const {data_request,context}=JSON.parse(url.searchParams.get('input_json'));
    if (data_request.include_all_purchase_options) {
      // Lock the first game in Russia; the second one gets no answer and keeps its old facts.
      return Response.json({response:{store_items:context.country_code === 'RU'
        ? [{appid:1602920,success:15,visible:false,unvailable_for_country_restriction:true}]
        : [{appid:1602920,success:1,visible:true,best_purchase_option:{formatted_final_price:'$9.99'}}]}});
    }
    if (data_request.include_supported_languages) {
      return Response.json({response:{store_items:[{
        appid:1602920,success:1,supported_languages:[
          {elanguage:0,supported:true,subtitles:true},{elanguage:8,subtitles:true},{elanguage:7,subtitles:true},
        ],
      },{
        appid:731,success:1,supported_languages:[],
      }]}});
    }
    const item = id => ({appid:id,success:1,assets:{
      asset_url_format:'steam/apps/'+id+'/\${FILENAME}', library_capsule:'next.jpg',
    }});
    return Response.json({response:{store_items:[item(1602920),item(731)]}});
  }
  throw new Error('Unexpected test request');
};
`);
  const sync = blocked => spawnSync(process.execPath,[join(fixture,'scripts/sync-steam-catalog.mjs')],{
    cwd:fixture,encoding:'utf8',timeout:25000,
    env:{...process.env,NODE_OPTIONS:'--import='+pathToFileURL(mockPath).href, STEAM_TEST_BLOCKED:blocked?'1':'0'},
  });

  const run = sync(false);
  assert.equal(run.status,1,run.stderr);
  assert.match(run.stdout,/Повні таблиці мов Steam · отримано 1 із 2/);
  assert.match(run.stdout,/Регіональна доступність Steam · отримано 1 із 2/);
  const facts = JSON.parse(await read(paths.facts));
  assert.equal(facts.entries['test-a'].languageSource,'storebrowse');
  assert.equal(facts.entries['test-a'].states.uk,'not_listed');
  assert.equal(facts.entries['test-a'].states.ru,'listed');
  assert.deepEqual(facts.entries['test-a'].regions.ru,{access:'unavailable',purchase:'unavailable'});
  assert.deepEqual(facts.entries['test-b'],{
    ...oldFact,languageSource:'appdetails',states:{uk:'unknown',ru:'listed'},
  });
  const coverage = await read(paths.coverage);
  assert.match(coverage,/У Steam не зазначена/);
  assert.match(coverage,/Не підтверджено Steam/);
  assert.match(coverage,/Оновлено за таблицею мов/);
  assert.match(coverage,/сторінка: ні, продаж: ні/);
  assert.match(coverage,/Доступність у російському регіоні отримано для 1 із 2/);
  const covers = await read(paths.covers);
  assert.deepEqual(JSON.parse(covers).entries.map(row=>[row.status,row.currentCover]),[
    ['ready',coverUrl],['ready',null],
  ]);
  assert.deepEqual(JSON.parse(await read(paths.games)),games);
  const queue = JSON.parse(await read('data/review/unified-queue.json')).items;
  const release = queue.find(row=>row.id === 'steam-release:test-a');
  assert.equal(release.status,'needs_review');
  assert.deepEqual(release.edit.changes.map(({field,after})=>[field,after]),[
    ['year',2022],['dates.releaseMilestone',{kind:'full_release',date:'2022-02-25',sourceUrl:'https://store.steampowered.com/app/1602920/'}],
  ]);
  assert.equal(queue.find(row=>row.id === 'steam-localization:test-a:ru').edit.changes[0].after,'available');
  assert.ok(queue.some(row=>row.id === 'steam-cover:test-a' && row.edit));
  const region = queue.find(row=>row.id === 'steam-region:test-a');
  assert.deepEqual(region.edit.changes.map(({field,after})=>[field,after]),[['regionalAvailability',[
    {linkId:'steam-a',accessModel:'unknown',regions:{ru:{access:'unavailable',purchase:'unavailable'}}},
  ]]]);

  const previousRaw = await read(paths.raw);
  const previousTables = await read(paths.tables);
  const blocked = sync(true);
  assert.equal(blocked.status,1,blocked.stderr);
  assert.match(blocked.stderr,/403/);
  assert.equal(await read(paths.raw),previousRaw);
  assert.equal(await read(paths.tables),previousTables);
  assert.equal(await read(paths.covers),covers);
  assert.deepEqual(JSON.parse(await read(paths.facts)),facts);
  assert.match(await read(paths.coverage),/Відповіді Steam отримано для 0 із 2/);
});
