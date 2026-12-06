import test from 'node:test';
import assert from 'node:assert/strict';
import {steamCatalogLanguages, supportedLanguageIds} from '../scripts/steam-localizations-core.mjs';
import {makeSteamRequestUrl} from '../scripts/steam-cover-lib.mjs';

test('Steam confirms a language from text, audio, or subtitles and counts each language once', () => {
  const appId = 1602920;
  const item = supported_languages => ({appid:appId,success:1,supported_languages});
  const {ru,uk} = steamCatalogLanguages;
  const rows = [
    {elanguage:0,supported:true},
    {elanguage:7,subtitles:true},
    {elanguage:ru.id,supported:false,full_audio:false,subtitles:true},
    {elanguage:ru.id,subtitles:true},
    {elanguage:uk.id,full_audio:true},
    {elanguage:12,supported:false,subtitles:false,full_audio:false},
  ];
  assert.deepEqual(supportedLanguageIds(item(rows),appId),[0,7,8,26]);
  assert.equal(supportedLanguageIds(item(rows),appId+1),null);
  assert.equal(supportedLanguageIds({...item(rows),success:2},appId),null);
  assert.equal(supportedLanguageIds(item([]),appId),null);
  assert.equal(supportedLanguageIds(item([{elanguage:0}]),appId),null);
  assert.equal(supportedLanguageIds(item([...rows,{elanguage:26,subtitles:'true'}]),appId),null);

  const url = new URL(makeSteamRequestUrl([appId],{include_supported_languages:true}));
  const request = JSON.parse(url.searchParams.get('input_json'));
  assert.deepEqual(request.data_request,{include_supported_languages:true});
});
