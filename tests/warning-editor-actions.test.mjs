import test from 'node:test';
import assert from 'node:assert/strict';
import {cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {scoreWarnings} from '../src/lib/warning-scores.ts';

async function editorFixture(t, games, {steam = {}, claims = []} = {}) {
  const root = await mkdtemp(join(tmpdir(), 'warning-editor-test-'));
  t.after(() => rm(root, {recursive:true, force:true}));
  const write = (file, data) => writeFile(join(root, 'src/data', file), JSON.stringify(data));
  const read = async file => JSON.parse(await readFile(join(root, 'src/data', file), 'utf8'));

  await Promise.all([
    mkdir(join(root,'src/data'), {recursive:true}),
    mkdir(join(root,'src/lib'), {recursive:true}),
    mkdir(join(root,'data/derived'), {recursive:true}),
    mkdir(join(root,'scripts')),
    symlink(fileURLToPath(new URL('../node_modules',import.meta.url)),join(root,'node_modules'),'junction'),
  ]);
  await Promise.all([
    write('developers.json',[{id:'dev-a',name:'Розробник',aliases:[{name:'Псевдонім'}]}]),
    write('games.json',games),
    write('warning-claims.json',claims),
    write('evidence.json',[]),
    writeFile(join(root,'data/derived/steam-facts.json'),JSON.stringify({entries:steam})),
    cp(new URL('../src/data/warning-standards.json',import.meta.url),join(root,'src/data/warning-standards.json')),
    ...['src/lib/warning-scores.ts','scripts/warning-claims-editor.mjs','scripts/warning-claims-core.mjs',
      'scripts/localization-review.mjs','scripts/itch-cover-lib.mjs'].map(file =>
      cp(new URL('../'+file,import.meta.url),join(root,file))),
  ]);
  const editor = await import(pathToFileURL(join(root,'scripts/warning-claims-editor.mjs')).href);
  return {...editor, read};
}

const url = path => new URL(path,'http://127.0.0.1:4311');
const form = fields => new URLSearchParams(fields);
const version = html => html.match(/name="version" value="([a-f0-9]{64})"/)?.[1];

test('створення твердження і стандарту не переписує відкритий запис', async t => {
  const {renderWarningClaims,saveWarningClaim,renderWarningStandards,saveWarningStandard,read} =
    await editorFixture(t,[{id:'game-a',title:'Гра'}]);
  const original = {action:'create',target:'developer:dev-a',claim:'',version:'',summary:'Перше',
    reason:'other',assessment:'positive',points:'',description:'Приклад',sourceUrl:'https://example.org/first',
    observedOn:'2026-11-25'};

  const first = url(await saveWarningClaim(form(original)));
  const firstId = first.searchParams.get('claim');
  const editPage = await renderWarningClaims(first,'token','');
  assert.match(editPage,/value="update"/);
  assert.match(editPage,/href="\/warning-claims\?target=developer%3Adev-a">\+ Нове твердження/);
  assert.match(editPage,/data-search="Псевдонім"/);
  const newPage = await renderWarningClaims(url('/warning-claims?target=developer%3Adev-a'),'token','');
  assert.match(newPage,/name="action" value="create"/);
  assert.match(newPage,/name="claim" value=""/);
  const localizationPage = await renderWarningClaims(url('/warning-claims?target=game%3Agame-a&reason=uk_localization'),'token','');
  assert.match(localizationPage,/name="action" value="create"/);
  assert.match(localizationPage,/value="uk_localization" selected/);

  await assert.rejects(saveWarningClaim(form({...original,claim:firstId,version:version(editPage)})), {status:409});
  await assert.rejects(saveWarningClaim(form({...original,action:'update'})), {status:409});
  await saveWarningClaim(form({...original,summary:'Друге',assessment:'warning'}));
  const claims = await read('warning-claims.json');
  assert.deepEqual(claims.map(claim => [claim.summary,claim.points]),[['Перше',1],['Друге',1]]);

  const standard = {action:'create',standard:'',version:'',label:'Позитивний стандарт',description:'Приклад',
    assessment:'positive',points:''};
  const saved = url(await saveWarningStandard(form(standard)));
  const id = saved.searchParams.get('standard');
  const settings = await renderWarningStandards(saved,'token','');
  await assert.rejects(saveWarningStandard(form({...standard,standard:id,version:version(settings)})),{status:409});
  await saveWarningStandard(form({...standard,label:'Ще один стандарт'}));
  const standards = await read('warning-standards.json');
  assert.deepEqual(standards.slice(-2).map(item => [item.label,item.points]),[['Позитивний стандарт',1],['Ще один стандарт',1]]);

  // «Стосується розробника»: an unticked box is simply not sent; a positive statement cannot spread.
  const spreading = {...standard,label:'Російський видавець',assessment:'warning',spreadsToDeveloperGames:'1'};
  const spreadId = url(await saveWarningStandard(form(spreading))).searchParams.get('standard');
  const spreadPage = await renderWarningStandards(url(`/warning-standards?standard=${spreadId}`),'token','');
  assert.match(spreadPage,/name="spreadsToDeveloperGames" value="1" checked/);
  assert.equal((await read('warning-standards.json')).find(item => item.id === spreadId).spreadsToDeveloperGames,true);
  await assert.rejects(saveWarningStandard(form({...spreading,label:'Позитивне',assessment:'positive'})),{status:422});
  assert.ok(!(await read('warning-standards.json')).find(item => item.id === id).spreadsToDeveloperGames);
});

test('пакетна перевірка мов зберігає лише вибрані записи й джерела', async t => {
  const steam = 'https://store.steampowered.com/app/123/';
  const itch = 'https://creator.itch.io/game';
  const otherItch = 'https://studio.itch.io/game';
  const game = (id, urls, uk = 'available') => ({
    id, title:id, developerIds:[], year:2024, releaseStatus:'released',
    localization:{uk,ru:'unavailable'}, links:urls.map(url => ({url,public:true,roles:['distribution']})),
  });
  const games = [game('two-stores',[steam,otherItch,itch]),game('no-store',[]),
    game('itch-only',['https://creator.itch.io/other']),game('unknown',[steam],'not_collected')];
  const {renderLocalizationReview,confirmLocalizations,read} = await editorFixture(t,games);
  const queueUrl = url('/localization-review');
  const html = await renderLocalizationReview(queueUrl,'token','');
  assert.match(html,/Ігор — 3 · Позначок — 3/);
  assert.match(html,/name="source:two-stores\/uk"/);
  assert.doesNotMatch(html,/value="no-store\/uk"/);
  assert.doesNotMatch(html,/>unknown</);
  const post = form({lang:'uk',version:version(html),observedOn:'2025-01-23','source:two-stores/uk':'https://other.example/game'});
  post.append('entry','itch-only/uk');
  post.append('entry','two-stores/uk');
  await assert.rejects(confirmLocalizations(post),{status:422});
  assert.deepEqual(await read('warning-claims.json'),[]);
  post.set('source:two-stores/uk',itch);
  assert.equal(await confirmLocalizations(post),'/localization-review?lang=uk&saved=2');
  const saved = await read('warning-claims.json');
  assert.deepEqual(saved.map(({subjectId,reason,status,sourceUrl,review}) => [subjectId,reason,status,sourceUrl,review.by]),[
    ['itch-only','uk_localization','confirmed','https://creator.itch.io/other','editor'],
    ['two-stores','uk_localization','confirmed',itch,'editor'],
  ]);
  assert.deepEqual(await read('games.json'),games);
  const remaining = await renderLocalizationReview(queueUrl,'token','');
  assert.match(remaining,/Ігор — 1 · Позначок — 1/);
  assert.match(remaining,/>no-store</);
  await assert.rejects(confirmLocalizations(post),{status:409});
});

test('російську мову можна підтвердити окремо від бала та вкладки української', async t => {
  const entry = (id,year) => ({
    id,title:id,developerIds:[],year,releaseStatus:'released',
    localization:{uk:'available',ru:'available'},
    links:[{url:`https://creator.itch.io/${id}`,public:true,roles:['distribution']}],
  });
  const games = [entry('earlier',2020),entry('later',2024)];
  const {renderLocalizationReview,confirmLocalizations,read} = await editorFixture(t,games);
  const uk = await renderLocalizationReview(url('/localization-review'),'token','');
  const ruUrl = url('/localization-review?lang=ru');
  const ru = await renderLocalizationReview(ruUrl,'token','');
  assert.match(uk,/value="earlier\/uk"/);
  assert.doesNotMatch(uk,/value="earlier\/ru"/);
  assert.match(ru,/value="earlier\/ru"/);
  assert.doesNotMatch(ru,/value="earlier\/uk"/);
  assert.match(ru,/Без бала/);
  assert.match(ru,/Враховується/);
  const post = form({lang:'ru',version:version(ru),observedOn:'2025-01-23',entry:'earlier/uk'});
  await assert.rejects(confirmLocalizations(post),{status:409});
  post.set('entry','earlier/ru');
  post.append('entry','later/ru');
  assert.equal(await confirmLocalizations(post),'/localization-review?lang=ru&saved=2');
  const claims = await read('warning-claims.json');
  assert.deepEqual(claims.map(claim => [claim.reason,claim.status]), [
    ['ru_localization','confirmed'],['ru_localization','confirmed'],
  ]);
  const {byGame} = scoreWarnings(games,[],claims,await read('warning-standards.json'));
  assert.equal(byGame.get('earlier').negativePoints,0);
  assert.equal(byGame.get('later').negativePoints,1);
  assert.match(await renderLocalizationReview(ruUrl,'token',''),/Ігор — 0 · Позначок — 0/);
  assert.match(await renderLocalizationReview(url('/localization-review'),'token',''),/Ігор — 2 · Позначок — 2/);
});

test('редактор зберігає і знімає позначку «без доказів»', async t => {
  const {renderWarningClaims,saveWarningClaim,read} = await editorFixture(t,[{id:'game-a',title:'Гра'}]);
  const fields = {action:'create',target:'game:game-a',claim:'',version:'',summary:'',reason:'curator_negative',
    assessment:'warning',points:'',description:'Підозра',sourceUrl:'https://example.org/hint',observedOn:'2026-11-25'};
  const saved = url(await saveWarningClaim(form({...fields,unproven:'1'})));
  assert.equal((await read('warning-claims.json'))[0].unproven,true);
  const page = await renderWarningClaims(saved,'token','');
  assert.match(page,/name="unproven" value="1" checked/);
  assert.match(page,/0 · без доказів/);

  const claim = saved.searchParams.get('claim');
  await saveWarningClaim(form({...fields,action:'update',claim,version:version(page)}));
  const [updated] = await read('warning-claims.json');
  assert.equal(updated.unproven,undefined);
  assert.equal(updated.status,'pending');
});

test('мови зі Steam не підтверджуються вручну, а суперечності зі Steam потрапляють у чергу', async t => {
  const steamUrl = 'https://store.steampowered.com/app/123/';
  const game = {id:'game-a',title:'Гра',developerIds:[],year:2024,releaseStatus:'released',steam:{appId:'123'},
    localization:{uk:'available',ru:'unavailable'},links:[{url:steamUrl,public:true,roles:['distribution']}]};
  const manual = {id:'86c9eca1-088f-4e89-9de2-1202a7ed6bed',kind:'game',subjectId:'game-a',reason:'uk_localization',
    assessment:'positive',description:'Мова є в налаштуваннях гри',sourceUrl:'https://creator.example/game',
    observedOn:'2026-11-20',origin:'manual',status:'confirmed',review:{by:'editor',at:'2026-11-20T10:00:00.000Z',note:''}};
  const notListed = {appId:'123',sourceUrl:steamUrl,checkedAt:'2026-11-25T07:00:00Z',languageSource:'storebrowse',
    states:{uk:'not_listed',ru:'not_listed'}};
  const {renderLocalizationReview,saveWarningClaim,renderWarningClaims,read} =
    await editorFixture(t,[game],{steam:{'game-a':notListed},claims:[manual]});

  const queue = await renderLocalizationReview(url('/localization-review'),'token','');
  assert.match(queue,/Суперечності зі Steam \(1\)/);
  assert.match(queue,/не зазначено/);
  assert.match(queue,new RegExp(`claim=${manual.id}`));

  const fields = {action:'create',target:'game:game-a',claim:'',version:'',summary:'',reason:'uk_localization',
    assessment:'positive',points:'',description:'Мова є',sourceUrl:steamUrl+'Game/',observedOn:'2026-11-26'};
  await assert.rejects(saveWarningClaim(form(fields)),{status:422,message:/синхронізація зі Steam/});
  assert.equal((await read('warning-claims.json')).length,1);

  // A repeated confirmation newer than the Steam check closes the conflict.
  const page = await renderWarningClaims(url(`/warning-claims?target=game%3Agame-a&claim=${manual.id}`),'token','');
  await saveWarningClaim(form({target:'game:game-a',claim:manual.id,version:version(page),note:'Перевірено в грі',action:'confirm'}));
  assert.doesNotMatch(await renderLocalizationReview(url('/localization-review'),'token',''),/Суперечності зі Steam/);
});
