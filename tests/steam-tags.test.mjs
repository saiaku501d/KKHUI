import test from 'node:test';
import assert from 'node:assert/strict';
import {extractSteamTagIds, extractStoreItem, escapeHtml, validAppId, createSteamTagsURL,readGameAppId,mergeSteamTagPreview} from '../scripts/steam-tags-core.mjs';

test('supports steam tagid with de-duplication', () => {
  assert.deepEqual(extractSteamTagIds({tags:[{tagid:22},{tagid:22},{tagid:35,name:'Visual Novel'},{tagid:-1},{name:'?' }]}),[
    {steamTagId:22,name:null},{steamTagId:35,name:'Visual Novel'}]);
});
test('handles missing and invalid tags safely',()=>{
  assert.deepEqual(extractSteamTagIds({tags:null}),[]);
  assert.deepEqual(extractSteamTagIds({tags:[]}),[]);
});
test('selects app by appid instead of first item',()=>{
  const item = extractStoreItem({response:{store_items:[{appid:2},{appid:3,tags:[]}]}},3);
  assert.equal(item.appid,3);
});
test('refuses unsafe numeric appids',()=>{
  assert.equal(validAppId('123'),true);
  assert.equal(validAppId(0),false);
  assert.equal(validAppId('abc'),false);
  assert.equal(readGameAppId({steam:{appId:null}}),null);
});
test('URL includes 20 tags and expected appid',()=>{
  const url = new URL(createSteamTagsURL(123));
  const q = JSON.parse(url.searchParams.get('input_json'));
  assert.equal(q.ids[0].appid,123);
  assert.equal(q.data_request.include_tag_count,20);
  assert.equal(q.context.language,'ukrainian');
});
test('escapes unsafe content in HTML reports',()=>{
  assert.equal(escapeHtml('<script>"'), '&lt;script&gt;&quot;');
});

import {buildApprovedTagCatalog} from '../scripts/steam-tag-approval-core.mjs';
test('publishes only explicitly mapped Steam tags',()=>{
  const preview={schemaVersion:1,rows:[{gameId:'g1',appId:123,status:'ready',tags:[{steamTagId:35},{steamTagId:999}]}]};
  const vocabulary={definitions:[{id:'visual-novel',label:'Візуальна новела',group:'format'}],assignments:[]};
  const mappings={mappings:[{steamTagId:35,tagId:'visual-novel',visible:true}]};
  const games=[{id:'g1',steam:{appId:123}}];
  const {next,added}=buildApprovedTagCatalog({preview,vocabulary,mappings,games});
  assert.equal(added,1);
  assert.deepEqual(next.assignments,[{gameId:'g1',tags:[{id:'visual-novel',sources:['steam']}]}]);
});
test('ignores old Steam results after an AppID changes',()=>{
  const {next} = buildApprovedTagCatalog({
    preview:{schemaVersion:1,rows:[{gameId:'g1',appId:123,status:'ready',tags:[{steamTagId:35}]}]},
    vocabulary:{definitions:[{id:'visual-novel'}],assignments:[{gameId:'g1',tags:[{id:'visual-novel',sources:['steam','manual']}]}]},
    mappings:{mappings:[{steamTagId:35,tagId:'visual-novel',visible:true}]},
    games:[{id:'g1',steam:{appId:999}}],
  });
  assert.deepEqual(next.assignments,[{gameId:'g1',tags:[{id:'visual-novel',sources:['manual']}]}]);
});

test('failed and partial imports preserve the last successful tags, while a successful empty response clears Steam tags',()=>{
  const games = [{id:'g1',steam:{appId:123}}, {id:'g2',steam:{appId:234}}];
  const previous = {schemaVersion:1,checkedAt:'before',rows:games.map(game=>({
    gameId:game.id,appId:game.steam.appId,status:'ready',tags:[{steamTagId:35}],
  }))};
  const mapping = {steamTagId:35,tagId:'visual-novel',visible:true};
  const vocabulary = {definitions:[{id:'visual-novel'}],assignments:[
    {gameId:'g1',tags:[{id:'visual-novel',sources:['steam','manual']}]},
  ]};
  const failed = mergeSteamTagPreview(previous,[{gameId:'g1',appId:123,status:'error',reason:'timeout',tags:[]}],games,'failed');
  assert.equal(failed.rows[0].lastAttemptStatus,'error');
  assert.equal(failed.rows[0].observedAt,'before');
  assert.equal(failed.rows[1].observedAt,'before');
  const build = (preview,rules=[mapping])=>buildApprovedTagCatalog({preview,vocabulary,mappings:{mappings:rules},games}).next.assignments;
  assert.deepEqual(build(failed),[
    {gameId:'g1',tags:[{id:'visual-novel',sources:['manual','steam']}]},
    {gameId:'g2',tags:[{id:'visual-novel',sources:['steam']}]},
  ]);
  const refreshed = mergeSteamTagPreview(failed,[{gameId:'g1',appId:123,status:'ready',tags:[]}],games,'refreshed');
  assert.equal(refreshed.rows[0].lastAttemptStatus,undefined);
  assert.deepEqual(build(refreshed),[
    {gameId:'g1',tags:[{id:'visual-novel',sources:['manual']}]},
    {gameId:'g2',tags:[{id:'visual-novel',sources:['steam']}]},
  ]);
  assert.deepEqual(build(failed,[]),[
    {gameId:'g1',tags:[{id:'visual-novel',sources:['manual']}]},
  ]);
});

test('ховає зіставлення без дозволу на показ, зберігаючи ручні теґи й видимі відповідники',()=>{
  const preview={schemaVersion:1,rows:[
    {gameId:'g1',appId:123,status:'ready',tags:[{steamTagId:35}]},
    {gameId:'g2',appId:234,status:'ready',tags:[{steamTagId:42}]},
    {gameId:'g3',appId:345,status:'ready',tags:[{steamTagId:35}]},
    {gameId:'g4',appId:456,status:'error',tags:[]},
  ]};
  const games=preview.rows.map(row=>({id:row.gameId,steam:{appId:row.appId}}));
  const vocabulary={definitions:[{id:'visual-novel'},{id:'hidden-tag'}],assignments:[
    {gameId:'g3',tags:[{id:'visual-novel',sources:['steam','manual']}]},
    {gameId:'g4',tags:[{id:'hidden-tag',sources:['steam']}]},
  ]};
  const mappings={mappings:[
    {steamTagId:35,tagId:'visual-novel'},
    {steamTagId:42,tagId:'visual-novel',visible:true},
    {steamTagId:57,tagId:'hidden-tag',visible:false},
  ]};
  const {next}=buildApprovedTagCatalog({preview,vocabulary,mappings,games});
  assert.deepEqual(next.assignments,[
    {gameId:'g2',tags:[{id:'visual-novel',sources:['steam']}]},
    {gameId:'g3',tags:[{id:'visual-novel',sources:['manual']}]},
  ]);
});
