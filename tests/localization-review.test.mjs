import test from 'node:test';
import assert from 'node:assert/strict';
import standards from '../src/data/warning-standards.json' with {type:'json'};
import {localizationConflicts, localizationReviewRows} from '../scripts/localization-review.mjs';

test('черга використовує оцінку сайту та прямі сторінки гри', () => {
  const game = (id, overrides = {}) => ({
    id,title:id,developerIds:[],year:2024,releaseStatus:'released',
    localization:{uk:'available',ru:'available'},steam:{appId:123}, ...overrides,
  });
  const link = (url, visible = true) => ({url,public:visible,roles:['distribution']});
  const steamUrl = 'https://store.steampowered.com/app/123/';
  const games = [
    game('already-scored'),
    game('earlier-automatic',{year:2020}),
    game('earlier-confirmed',{year:2020,localization:{ru:'available'}}),
    game('older',{year:2020}),
    game('review-pending',{links:[
      link(steamUrl+'Example/'),link(steamUrl), link('https://store.steampowered.com/app/999/'),
      link('https://trusted.itch.io/game'),link('https://trusted.itch.io/game/devlog/123/announcement'),
      link('https://trusted.itch.io/private',false),
    ]}),
  ];
  const snapshot = {appId:'123',sourceUrl:steamUrl,checkedAt:'2026-11-25T07:00:00Z',states:{uk:'listed',ru:'listed'}};
  const steam = {'already-scored':snapshot,'earlier-automatic':snapshot};
  const claims = [
    {id:'pending',kind:'game',subjectId:'review-pending',reason:'uk_localization',status:'pending'},
    {id:'confirmed',kind:'game',subjectId:'earlier-confirmed',reason:'ru_localization',status:'confirmed'},
  ];
  const rows = localizationReviewRows(games,claims,standards,steam,[]);
  assert.deepEqual(rows.map(row=>row.key),['older/ru','older/uk','review-pending/ru','review-pending/uk']);
  assert.equal(rows.find(row=>row.key==='older/ru').countsForScore,false);
  assert.equal(rows.find(row=>row.key==='review-pending/ru').countsForScore,true);
  assert.equal(rows.find(row=>row.key==='review-pending/uk').existing.id,'pending');
  // Steam pages are not offered as manual sources: Steam languages come from sync.
  assert.deepEqual(rows.find(row=>row.key==='review-pending/ru').sources.map(x=>x.url),['https://trusted.itch.io/game']);
  assert.equal(rows.find(row=>row.key==='review-pending/ru').hasSteam,true);
});

test('суперечністю є лише ручне твердження, яке спростовують новіші перевірені дані Steam', () => {
  const steamUrl = 'https://store.steampowered.com/app/123/';
  const game = id => ({id,title:id,steam:{appId:123},localization:{uk:'available',ru:'available'}});
  const claim = (subjectId, reason, at, overrides = {}) => ({id:`${subjectId}-${reason}`,kind:'game',subjectId,reason,
    origin:'manual',status:'confirmed',sourceUrl:'https://example.org',review:{by:'editor',at,note:''},...overrides});
  const snapshot = (states, languageSource = 'storebrowse') =>
    ({appId:'123',sourceUrl:steamUrl,checkedAt:'2026-11-25T07:00:00Z',languageSource,states});
  const games = ['contradicted','reconfirmed','partial-list','listed','rejected'].map(game);
  const steam = {
    contradicted:snapshot({uk:'not_listed',ru:'listed'}),
    reconfirmed:snapshot({uk:'not_listed'}),
    'partial-list':snapshot({uk:'not_listed'},'appdetails'),
    listed:snapshot({uk:'listed'}),
    rejected:snapshot({uk:'not_listed'}),
  };
  const claims = [
    claim('contradicted','uk_localization','2026-11-20T00:00:00Z'),
    claim('contradicted','ru_localization','2026-11-20T00:00:00Z'),
    claim('reconfirmed','uk_localization','2026-11-26T00:00:00Z'),
    claim('partial-list','uk_localization','2026-11-20T00:00:00Z'),
    claim('listed','uk_localization','2026-11-20T00:00:00Z'),
    claim('rejected','uk_localization','2026-11-20T00:00:00Z',{status:'rejected'}),
  ];
  const conflicts = localizationConflicts(games,claims,steam,[]);
  assert.deepEqual(conflicts.map(item=>[item.key,item.steam.state]),[['contradicted/uk','not_listed']]);
  const evidence = {gameId:'contradicted',field:'localization.uk',observedValue:'listed',
    source:{provider:'steam',url:steamUrl,checkedAt:'2026-11-26T00:00:00Z'},decisionAt:'2026-11-26T01:00:00Z',appliedAt:'2026-11-26T01:00:00Z'};
  assert.equal(localizationConflicts(games,claims,steam,[evidence]).length,0);
});
