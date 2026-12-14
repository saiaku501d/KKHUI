import test from 'node:test';
import assert from 'node:assert/strict';
import {countsRussianLocalization, getUkrainianLocalization, isReleaseAfterCutoff, scoreWarnings} from '../src/lib/warning-scores.ts';

const standards = [
  ['ru_localization','warning'], ['uk_localization','positive'],
  ['ru_region_available','warning'], ['ru_region_unavailable','positive'],
  ['curator_neutral','warning'], ['curator_negative','warning'],
].map(([id,assessment]) => ({id, assessment, points:1, label:id, description:id}));

const game = (id, developerIds = []) => ({
  id, slug:id, title:id, originalTitle:null, year:2024, releaseStatus:'released', developerIds,
});
const claim = (subjectId, reason, overrides = {}) => ({
  kind:'game', subjectId, reason, assessment:'warning', summary:'Твердження', description:'Деталі',
  sourceUrl:'https://example.org/source', observedOn:'2025-01-23', origin:'manual', status:'confirmed', ...overrides,
});
const milestone = date => ({releaseMilestone:{kind:'full_release',date}});
const steamUrl = 'https://store.steampowered.com/app/123/';
const steam = uk => ({appId:'123',sourceUrl:steamUrl,checkedAt:'2025-03-04T10:00:00Z',states:{ru:'listed',uk}});

test('точна та неповна дата виходу поблизу 24.02.2022', () => {
  for (const date of ['2021', '2022', '2022-02', '2022-02-24']) {
    assert.equal(isReleaseAfterCutoff({...game('a'),dates:milestone(date)}),false,date);
  }
  for (const date of ['2022-02-25', '2022-03', '2023']) {
    assert.equal(isReleaseAfterCutoff({...game('a'),dates:milestone(date)}),true,date);
  }
  assert.equal(isReleaseAfterCutoff(game('a')),true);
  assert.equal(isReleaseAfterCutoff({...game('a'),year:2022}),false);
  assert.equal(isReleaseAfterCutoff({...game('a'),releaseStatus:'early_access'}),false);
});

test('кожна підтверджена мова Steam дає свій бал у спільному балансі', () => {
  const catalogGame = {...game('a'),steam:{appId:123},localization:{uk:'available',ru:'available'}};
  const claims = [
    claim('a','other',{points:4}),
    claim('a','other',{assessment:'positive',points:2}),
    claim('a','curator_neutral',{origin:'automatic',status:'pending'}),
    claim('a','curator_negative',{origin:'automatic',status:'rejected'}),
  ];
  const run = snapshot => scoreWarnings([catalogGame],[],claims,standards,{a:snapshot}).byGame.get('a');
  const both = run(steam('listed'));
  assert.equal(both.positivePoints,3);
  assert.equal(both.negativePoints,5);
  assert.equal(both.balance,-2);
  // Positive points do not offset the level: five negative points are critical.
  assert.equal(both.severity,'critical');
  assert.equal(both.rows.find(row => row.reason === 'ru_localization')?.points,1);
  assert.equal(both.rows.find(row => row.reason === 'uk_localization')?.points,1);
  const russian = run(steam('not_listed'));
  assert.equal(russian.balance,-3);
  assert.equal(russian.rows.length,3);
  const wrongApp = run({...steam('listed'),sourceUrl:'https://store.steampowered.com/app/999/'});
  assert.equal(wrongApp.rows.length,2);
  const unverified = scoreWarnings([{...catalogGame,localization:{ru:'available'}}],[],[],standards).byGame.get('a');
  assert.equal(unverified.negativePoints,0);
  assert.equal(unverified.severity,null);

  const twoLanguages = scoreWarnings([catalogGame],[],[],standards,{a:steam('listed')}).byGame.get('a');
  assert.equal(twoLanguages.balance,0);
  assert.equal(twoLanguages.severity,'warning');
  const settings = standards.map(item => item.id === 'ru_localization' ? {...item,points:5} : item);
  const higherRussian = scoreWarnings([catalogGame],[],[],settings,{a:steam('listed')}).byGame.get('a');
  assert.equal(higherRussian.balance,-4);
});

test('Статус української враховує підтвердження з того самого розрахунку', () => {
  const catalogGame = {...game('a'),steam:{appId:123},localization:{uk:'not_collected'}};
  const run = (sample, claims = []) => scoreWarnings([catalogGame],[],claims,standards,sample).byGame.get('a');
  const pendingSteam = getUkrainianLocalization(catalogGame.localization.uk, run({a:steam('listed')}));
  assert.deepEqual(pendingSteam,{status:'not_collected',claim:undefined});
  const approvedGame = {...catalogGame,localization:{uk:'available'}};
  const fromSteam = scoreWarnings([approvedGame],[],[],standards,{a:steam('listed')}).byGame.get('a');
  assert.equal(getUkrainianLocalization('available',fromSteam).claim.points,1);
  const fromClaim = getUkrainianLocalization('unknown',run({},[claim('a','uk_localization',{assessment:'positive'})]));
  assert.equal(fromClaim.status,'available');
  assert.equal(fromClaim.claim.points,1);
  assert.deepEqual(getUkrainianLocalization('available',run({})),{status:'available',claim:undefined});
});

test('редакторські й автоматичні підтвердження мови дають один рядок і одне посилання на ту саму сторінку Steam', () => {
  const catalogGame = {...game('a'),steam:{appId:123},localization:{uk:'available',ru:'available'}};
  const titledSteamUrl = steamUrl+'Game_Name/';
  const entries = [
    claim('a','uk_localization',{assessment:'positive',summary:undefined,sourceUrl:titledSteamUrl}),
    claim('a','ru_localization',{summary:'Локалізація гри',sourceUrl:titledSteamUrl}),
    claim('a','uk_localization',{assessment:'positive',sourceUrl:'https://creator.itch.io/game'}),
  ];
  const rating = scoreWarnings([catalogGame],[],entries,standards,{a:steam('listed')}).byGame.get('a');
  assert.deepEqual(rating.rows.map(({reason,points})=>[reason,points]),[['uk_localization',1],['ru_localization',1]]);
  assert.equal(rating.balance,0);
  const [uk,ru] = rating.rows;
  assert.deepEqual(uk.sources.map(source=>source.url),[titledSteamUrl,'https://creator.itch.io/game']);
  assert.equal(ru.sources.length,1);
  assert.deepEqual(ru.sources[0].observations.map(({origin})=>origin),['manual','automatic']);
  assert.equal(ru.sources[0].observations[0].summary,'Локалізація гри');
  assert.equal(ru.sources[0].observations[1].summary,undefined);
});

test('Новіше свідчення для того самого AppID переважає старий список мов Steam', () => {
  const catalogGame = {...game('a'),steam:{appId:123},localization:{uk:'available'}};
  const observed = {
    gameId:'a',field:'localization.uk',observedValue:'not_listed',
    source:{provider:'steam',url:steamUrl,checkedAt:'2025-03-05T10:00:00Z'},
    decisionAt:'2025-03-06T10:00:00Z',appliedAt:'2025-03-06T11:00:00Z',
  };
  const run = (fact, ...evidence) =>
    scoreWarnings([catalogGame],[],[],standards,{a:fact},evidence).byGame.get('a').positivePoints;
  assert.equal(run(steam('listed'),observed),0);
  assert.equal(run(steam('listed'),{...observed,appliedAt:null}),1);
  assert.equal(run(steam('listed'),{...observed,source:{...observed.source,url:'https://store.steampowered.com/app/999/'}}),1);
  assert.equal(run({...steam('listed'),checkedAt:'2025-03-07T10:00:00Z'},observed),1);
  assert.equal(run(steam('not_listed'),{...observed,observedValue:'listed'}),1);
  const newerShortList = {...steam('not_listed'),checkedAt:'2025-03-07T10:00:00Z'};
  assert.equal(run(newerShortList,{...observed,observedValue:'listed'}),1);
  assert.equal(run({...newerShortList,languageSource:'storebrowse'},{...observed,observedValue:'listed'}),0);
  assert.equal(run(steam('listed'),observed,{
    ...observed,observedValue:'listed',source:{...observed.source,provider:'developer',url:'https://example.org/languages'},
  }),1);
});

test('підтвердження доступності вимагає збігу гри, майданчика, поля і поточного значення', () => {
  const link = {id:'steam',label:'Steam',roles:['distribution'],public:true};
  const catalogGame = {
    ...game('a'), links:[link],
    regionalAvailability:[{linkId:link.id,regions:{ru:{access:'available',purchase:'unavailable'}}}],
  };
  const evidence = {
    gameId:'a', field:'regionalAvailability.ru.access', observedValue:'available', linkId:link.id,
    source:{provider:'steam',url:steamUrl,checkedAt:'2025-03-04T10:00:00Z'}, decisionAt:'2025-03-04T11:00:00Z',
    appliedAt:null,
  };
  const run = (...entries) => scoreWarnings([catalogGame],[],[],standards,{},entries).byGame.get('a');
  assert.equal(run(evidence).negativePoints,1);
  const differentStatuses = run(evidence,{...evidence,field:'regionalAvailability.ru.purchase',observedValue:'unavailable'});
  assert.equal(differentStatuses.balance,0);
  assert.equal(differentStatuses.negativePoints,1);
  assert.equal(differentStatuses.positivePoints,1);
  assert.equal(differentStatuses.rows.length,2);
  const availableBoth = {...catalogGame,regionalAvailability:[{
    linkId:link.id,regions:{ru:{access:'available',purchase:'available'}},
  }]};
  const sameStatus = scoreWarnings([availableBoth],[],[],standards,{},[
    evidence,{...evidence,field:'regionalAvailability.ru.purchase'},
  ]).byGame.get('a');
  assert.equal(sameStatus.rows.length,1);
  assert.equal(sameStatus.negativePoints,1);
  assert.deepEqual(sameStatus.rows[0].sources[0].observations.map(item=>item.summary),['Доступ · Steam','Придбання · Steam']);
  assert.equal(run({...evidence,linkId:'itch'},{...evidence,decisionAt:null},{...evidence,gameId:'b'}).rows.length,0);
  assert.equal(run(evidence,{...evidence,observedValue:'unknown',source:{...evidence.source,checkedAt:'2025-03-05T10:00:00Z'}}).negativePoints,0);
});

test('один рядок стандарту об’єднує джерела та застосовує поточну оцінку', () => {
  const settings = standards.map(item => item.id === 'curator_neutral' ? {...item,points:2} : item);
  const entries = [
    claim('a','curator_neutral'),
    claim('a','curator_neutral'),
    claim('a','curator_neutral',{sourceUrl:'https://example.org/second'}),
    claim('a','curator_negative'),
    claim('a','other',{points:2}),
    claim('a','other',{points:3}),
  ];
  const rating = scoreWarnings([game('a')],[],entries,settings).byGame.get('a');
  assert.equal(rating.rows.length,4);
  const neutral = rating.rows.find(row=>row.reason === 'curator_neutral');
  assert.equal(neutral.points,2);
  assert.deepEqual(neutral.sources.map(source=>[source.url,source.observations.length]),[
    ['https://example.org/source',1],['https://example.org/second',1],
  ]);
  assert.equal(rating.negativePoints,8);
  assert.equal(rating.severity,'critical');
});

test('позитивні твердження мають базовий бал, задані бали та повтори враховуються коректно', () => {
  const entries = [
    claim('a','ru_region_unavailable'),
    claim('a','ru_region_unavailable',{sourceUrl:'https://example.org/other'}),
    claim('a','other',{assessment:'positive'}),
    claim('a','other',{assessment:'positive',points:2}),
    claim('a','other',{assessment:'positive',points:0}),
  ];
  const rating = scoreWarnings([game('a')],[],entries,standards).byGame.get('a');
  assert.equal(rating.positivePoints,4);
  assert.equal(rating.balance,4);
  assert.equal(rating.severity,null);
  assert.deepEqual(rating.rows.filter(row=>row.reason === 'other').map(row=>row.points),[2,1,0]);
});

const developer = id => ({id, name:id, slug:id});

test('твердження розробника переходять на всі його ігри, а застереження гри — до розробника', () => {
  const games = [game('first',['dev-a']), game('second',['dev-a','dev-b']), game('alone',['dev-b']), game('no-developer')];
  const claims = [
    claim('first','ru_localization'),
    claim('first','uk_localization',{assessment:'positive'}),
    claim('first','other',{summary:'Своє застереження',points:2}),
    claim('dev-a','curator_neutral',{kind:'developer'}),
    claim('dev-a','other',{kind:'developer',assessment:'positive',summary:'Позиція',points:1}),
    claim('dev-b','other',{kind:'developer',assessment:'critical',summary:'Ворожа позиція',points:5}),
  ];
  const {byGame,byDeveloper} = scoreWarnings(games,[developer('dev-a'),developer('dev-b')],claims,standards);

  const first = byGame.get('first');
  assert.deepEqual(first.rows.map(row=>row.reason).sort(),['other','ru_localization','uk_localization']);
  assert.deepEqual(first.related.map(item=>[item.kind,item.id,item.rows.length]),[['developer','dev-a',2]]);
  assert.equal(first.positivePoints,2);
  assert.equal(first.negativePoints,4);
  assert.equal(first.severity,'warning');

  // Statements of one game do not spread to the other games of the same developer, unless the standard says so.
  const second = byGame.get('second');
  assert.equal(second.rows.length,0);
  assert.deepEqual(second.related.map(item=>item.id),['dev-a','dev-b']);
  assert.equal(second.negativePoints,6);
  assert.equal(second.severity,'critical');
  assert.equal(byGame.get('alone').severity,'critical');
  assert.equal(byGame.get('no-developer').severity,null);

  const devA = byDeveloper.get('dev-a');
  assert.deepEqual(devA.related.map(item=>[item.kind,item.id]),[['game','first']]);
  assert.ok(devA.related[0].rows.every(row=>row.assessment !== 'positive'), 'позитивні твердження гри не переходять');
  assert.equal(devA.positivePoints,1);
  assert.equal(devA.negativePoints,4);
  assert.equal(byDeveloper.get('dev-b').related.length,0);
  assert.equal(byDeveloper.get('dev-b').severity,'critical');
});

test('застереження про роботу розробника переходить на інші його ігри: один крок, один раз', () => {
  const spreading = standards.map(item => item.id === 'ru_localization' ? {...item, spreadsToDeveloperGames:true} : item);
  const games = [game('source',['dev-a','dev-b']), game('sibling',['dev-a']), game('shared',['dev-a','dev-b']),
    game('own',['dev-a']), game('far',['dev-c'])];
  const claims = [
    claim('source','ru_localization'), claim('source','ru_region_available'),
    claim('own','ru_localization'),
    // Another developer's game: nothing links it to the others.
    claim('far','ru_localization'),
  ];
  const {byGame,byDeveloper} = scoreWarnings(games,[developer('dev-a'),developer('dev-b'),developer('dev-c')],claims,spreading);

  const sibling = byGame.get('sibling');
  assert.deepEqual(sibling.related.map(item=>[item.kind,item.id,item.via.map(dev=>dev.id)]),[['game','source',['dev-a']],['game','own',['dev-a']]]);
  // Only flagged standards spread: the region is a fact about one game.
  assert.ok(sibling.related.every(item=>item.rows.every(row=>row.reason === 'ru_localization')));
  assert.equal(sibling.negativePoints,1, 'та сама причина з кількох ігор рахується один раз');
  assert.equal(sibling.severity,'warning');

  // A game made by both developers is reached through each of them once.
  assert.deepEqual(byGame.get('shared').related.find(item=>item.id === 'source').via.map(dev=>dev.id),['dev-a','dev-b']);
  assert.equal(byGame.get('shared').related.filter(item=>item.id === 'source').length,1);

  // The game's own statement counts; the one from its siblings is a repeat.
  const own = byGame.get('own');
  assert.equal(own.negativePoints,1);
  assert.equal(own.rows[0].counted,true);
  assert.ok(own.related.every(item=>item.rows.every(row=>!row.counted)));

  // The source itself gets nothing back from its siblings' copy, and other developers stay apart.
  assert.ok(byGame.get('source').related.every(item=>item.id !== 'source'));
  assert.ok(byGame.get('far').related.every(item=>item.kind !== 'game'));
  assert.equal(byDeveloper.get('dev-c').negativePoints,1);
  assert.equal(byDeveloper.get('dev-a').negativePoints,2, 'розробник: локалізація й регіон, кожне по разу');
});

test('на інші ігри розробника може переходити лише застереження, не твердження про самого розробника', async () => {
  const {warningStandardSchema} = await import('../scripts/warning-claims-core.mjs');
  const base = {label:'x', description:'x', points:1, spreadsToDeveloperGames:true};
  assert.ok(warningStandardSchema.safeParse({...base, id:'ru_localization', assessment:'warning'}).success);
  assert.ok(warningStandardSchema.safeParse({...base, id:'custom', assessment:'critical', points:5}).success);
  assert.ok(!warningStandardSchema.safeParse({...base, id:'uk_localization', assessment:'positive'}).success);
  assert.ok(!warningStandardSchema.safeParse({...base, id:'custom', assessment:'neutral', points:0}).success);
  assert.ok(!warningStandardSchema.safeParse({...base, id:'pro_ukrainian_stance', assessment:'warning'}).success);
});

test('однакове стандартне твердження гри й розробника враховується один раз', () => {
  const claims = [
    claim('a','curator_neutral'),
    claim('dev','curator_neutral',{kind:'developer'}),
    claim('b','curator_neutral'),
  ];
  const {byGame,byDeveloper} = scoreWarnings([game('a',['dev']),game('b',['dev'])],[developer('dev')],claims,standards);
  const rating = byGame.get('a');
  assert.equal(rating.negativePoints,1);
  assert.equal(rating.rows[0].counted,true);
  assert.equal(rating.related[0].rows[0].counted,false);
  const dev = byDeveloper.get('dev');
  assert.equal(dev.negativePoints,1);
  assert.deepEqual(dev.related.map(item=>item.rows[0].counted),[false,false]);
});

test('твердження без доказів показується як застереження, але дає 0 балів', () => {
  const settings = standards.map(item => item.id === 'curator_negative' ? {...item,points:3} : item);
  const run = (...entries) => scoreWarnings([game('a',['dev'])],[developer('dev')],entries,settings).byGame.get('a');

  const suspected = run(claim('a','curator_negative',{unproven:true}));
  assert.equal(suspected.negativePoints,0);
  assert.equal(suspected.severity,'warning');
  assert.deepEqual(suspected.rows.map(({points,unproven})=>({points,unproven})),[{points:0,unproven:true}]);
  assert.equal(suspected.rows[0].sources[0].observations[0].unproven,true);

  const proven = run(claim('a','curator_negative',{unproven:true}),claim('a','curator_negative',{sourceUrl:'https://example.org/proof'}));
  assert.equal(proven.negativePoints,3);
  assert.equal(proven.rows[0].unproven,false);

  const custom = run(claim('a','other',{points:4,unproven:true}));
  assert.equal(custom.negativePoints,0);
  assert.equal(custom.rows[0].points,0);

  // A proven developer statement counts even when the game only has an unproven one.
  const fromDeveloper = run(claim('a','curator_negative',{unproven:true}),claim('dev','curator_negative',{kind:'developer'}));
  assert.equal(fromDeveloper.negativePoints,3);
  assert.equal(fromDeveloper.rows[0].counted,false);
  assert.equal(fromDeveloper.related[0].rows[0].counted,true);
});

test('твердження учасника враховуються в студії окремим блоком, без перенесення на інші сутності', () => {
  const developers = [developer('person'),developer('studio'),developer('other-studio')];
  const games = [game('studio-game',['studio'])];
  const claims = [
    claim('person','other',{kind:'developer',assessment:'positive',summary:'Служба в ЗСУ',points:2}),
    claim('person','curator_neutral',{kind:'developer'}),
    claim('studio','curator_neutral',{kind:'developer'}),
  ];
  const memberships = [{personId:'person',organizationId:'studio'},{personId:'person',organizationId:'studio'}];
  const {byGame,byDeveloper} = scoreWarnings(games,developers,claims,standards,{},[],memberships);
  const studio = byDeveloper.get('studio');
  assert.deepEqual(studio.related.map(item=>[item.kind,item.id]),[['member','person']]);
  assert.equal(studio.positivePoints,2);
  assert.equal(studio.negativePoints,1);
  assert.deepEqual(studio.related[0].rows.map(row=>[row.reason,row.counted]),[['other',true],['curator_neutral',false]]);
  assert.equal(byDeveloper.get('person').related.length,0);
  assert.equal(byDeveloper.get('other-studio').related.length,0);
  // Members' statements do not reach the studio's games: a game sees only the studio's own statements.
  assert.deepEqual(byGame.get('studio-game').related.map(item=>[item.id,item.rows.length]),[['studio',1]]);
});

test('відгук куратора: рекомендація й інформаційний відгук без балів, негативний — мінус бал', () => {
  const curatorStandards = [
    {id:'curator_positive',assessment:'positive',points:0,label:'Позитивна оцінка',description:'-'},
    {id:'curator_neutral',assessment:'neutral',points:0,label:'Нейтральна оцінка',description:'-'},
    {id:'curator_negative',assessment:'warning',points:1,label:'Негативна оцінка',description:'-'},
  ];
  const review = (appId, rating) => ({appId, rating, reviewedOn:'2026-11-21', text:'✅ Не продається на рф\n❇️ Українська локалізація',
    sourceUrl:`https://store.steampowered.com/app/${appId}/?curator_clanid=45100494`});
  const games = [
    {...game('good'),steam:{appId:1}}, {...game('info'),steam:{appId:2}},
    {...game('bad'),steam:{appId:'3'}}, {...game('moved'),steam:{appId:5}},
  ];
  const curator = {checkedAt:'2026-12-06T10:00:00Z', entries:{
    good:review('1','recommended'), info:review('2','informational'),
    bad:{...review('3','not_recommended'), reviewUrl:'https://t.me/bloodgamedev/180?single'},
    moved:review('4','not_recommended'),
  }};
  const {byGame} = scoreWarnings(games, [], [], curatorStandards, {}, [], [], curator);
  const good = byGame.get('good');
  assert.deepEqual([good.positivePoints, good.negativePoints, good.severity], [0, 0, null]);
  assert.deepEqual(good.rows.map(row => [row.reason, row.assessment, row.points]), [['curator_positive','positive',0]]);
  assert.equal(good.rows[0].sources[0].observations[0].description, '✅ Не продається на рф\n❇️ Українська локалізація');
  assert.equal(good.rows[0].sources[0].observations[0].origin, 'automatic');
  // A neutral statement is information only: no points and no «Застерігаємо» mark.
  const info = byGame.get('info');
  assert.deepEqual([info.rows[0].assessment, info.negativePoints, info.severity], ['neutral', 0, null]);
  const bad = byGame.get('bad');
  assert.deepEqual([bad.negativePoints, bad.balance, bad.severity], [1, -1, 'warning']);
  // The full review is visible without a Steam login, so it is the source when the curator links one.
  assert.equal(bad.rows[0].sources[0].url, 'https://t.me/bloodgamedev/180?single');
  assert.equal(good.rows[0].sources[0].url, 'https://store.steampowered.com/app/1/?curator_clanid=45100494');
  // A review of another Steam app (the game's AppID changed) is not about this game.
  assert.deepEqual(byGame.get('moved').rows, []);
});

test('російська локалізація рахується для гри, що вийшла після 24.02.2022 або ще не вийшла', () => {
  const unreleased = {...game('a'), year: null};
  for (const releaseStatus of ['announced', 'in_development', 'early_access'])
    assert.equal(countsRussianLocalization({...unreleased, releaseStatus}), true, releaseStatus);
  // Released before the cutoff, cancelled or unknown: the translation may be pre-war.
  assert.equal(countsRussianLocalization({...game('a'), dates: milestone('2021-05-01')}), false);
  for (const releaseStatus of ['cancelled', 'unknown', 'not_collected'])
    assert.equal(countsRussianLocalization({...unreleased, releaseStatus}), false, releaseStatus);
  assert.equal(countsRussianLocalization({...game('a'), dates: milestone('2023-01-10')}), true);

  const catalogGame = {...unreleased, releaseStatus: 'in_development', steam: {appId: 123}, localization: {ru: 'available'}};
  const rating = scoreWarnings([catalogGame], [], [], standards, {a: steam('not_listed')}).byGame.get('a');
  assert.deepEqual(rating.rows.map(row => row.reason), ['ru_localization']);
  assert.equal(rating.severity, 'warning');
});

test('КУЛІ — друге джерело автоматичного твердження про українську локалізацію', () => {
  const kuli = {checkedAt:'2026-12-14T10:00:00Z', entries:{a:{url:'https://kuli.com.ua/a',summary:'Офіційна · текст · переклад людьми'}}};
  const run = uk => scoreWarnings([{...game('a'),steam:{appId:123},localization:{uk}}],[],[],standards,{a:steam('listed')},[],[],{entries:{}},kuli).byGame.get('a');

  const row = run('available').rows.find(item => item.reason === 'uk_localization');
  assert.equal(row.points,1,'друге джерело не додає балів');
  assert.deepEqual(row.sources.map(source => source.url),[steamUrl,'https://kuli.com.ua/a']);
  assert.deepEqual(row.sources[1].observations,[{
    summary:undefined, description:'Офіційна · текст · переклад людьми. Джерело · КУЛІ.', observedOn:'2026-12-14', origin:'automatic',
  }]);

  // КУЛІ лише доповнює локалізацію, яку каталог уже має.
  assert.equal(run('not_collected').rows.some(item => item.reason === 'uk_localization'),false);
});
