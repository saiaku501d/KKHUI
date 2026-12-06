import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { readFile } from 'node:fs/promises';
import {
  makeSteamRequestUrl, resolveSteamImage, validSourceUrl, explainMissingSteamImage,
  imageInfo, checkCapsule, limitedImageFetch,
} from '../scripts/steam-cover-lib.mjs';

function crc32(bytes) {
  let c=0xffffffff;
  for (const b of bytes) {c ^= b; for(let k=0;k<8;k++) c = (c & 1) ? (c>>>1)^0xedb88320 : c>>>1;}
  return (c^0xffffffff)>>>0;
}
function chunk(name,data){
  const len=Buffer.alloc(4);len.writeUInt32BE(data.length);
  const type=Buffer.from(name);
  const crc=Buffer.alloc(4);crc.writeUInt32BE(crc32(Buffer.concat([type,data])));
  return Buffer.concat([len,type,data,crc]);
}
function png(width,height) {
  const head=Buffer.alloc(13);
  head.writeUInt32BE(width,0);head.writeUInt32BE(height,4);head[8]=8;head[9]=2;
  // Один червоний RGB рядок на кожну лінію, PNG raw scanline + compressed IDAT.
  const scanline=Buffer.alloc(1+width*3);scanline[0]=0;
  const raw=Buffer.concat(Array.from({length:height},()=>scanline));
  return Buffer.concat([
    Buffer.from([137,80,78,71,13,10,26,10]), chunk('IHDR',head),
    chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0)),
  ]);
}

test('API query includes assets and exact IDs',()=>{
  const u=new URL(makeSteamRequestUrl([1091500, 730,1091500]));
  assert.equal(u.hostname,'api.steampowered.com');
  const input=JSON.parse(u.searchParams.get('input_json'));
  assert.deepEqual(input.ids,[{appid:1091500},{appid:730}]);
  assert.equal(input.data_request.include_assets,true);
  assert.equal(input.context.country_code,'US');
  assert.throws(()=>makeSteamRequestUrl([0]));
});
test('resolves hashed Steam image path',()=>{
  const cover=resolveSteamImage({appid:1091500,success:1,assets:{
    asset_url_format:'steam/apps/1091500/${FILENAME}',
    library_capsule_2x:'abcde/library_600x900.jpg',
    library_capsule:'library_300x450.jpg',
  }},1091500);
  assert.equal(cover.assetKey,'library_capsule_2x');
  assert.equal(cover.sourceUrl,'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1091500/abcde/library_600x900.jpg');
  assert.equal(validSourceUrl(cover.sourceUrl,1091500),true);
  assert.equal(validSourceUrl(cover.sourceUrl,730),false);
  assert.equal(validSourceUrl('https://evil.example/store_item_assets/steam/apps/1091500/image.jpg',1091500),false);
});
test('accepts versioned Steam asset_url_format but rejects unsafe queries',()=>{
  const item = {appid:123456,success:1,assets:{
    asset_url_format:'steam/apps/123456/${FILENAME}?t=1760000000',
    library_capsule_2x:'abcdef012345/library_600x900_2x.jpg',
  }};
  const cover = resolveSteamImage(item,123456);
  assert.ok(cover);
  assert.equal(cover.sourceUrl,'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/123456/abcdef012345/library_600x900_2x.jpg?t=1760000000');
  assert.equal(validSourceUrl(cover.sourceUrl,123456),true);
  assert.equal(validSourceUrl(cover.sourceUrl + '&redirect=https://evil.example',123456),false);
  assert.equal(validSourceUrl(cover.sourceUrl.replace('?t=1760000000','?t=abc'),123456),false);
  assert.equal(validSourceUrl(cover.sourceUrl.replace('?t=1760000000','?t=123&t=456'),123456),false);
  assert.equal(validSourceUrl(cover.sourceUrl.replace('shared.akamai.steamstatic.com','evil.example'),123456),false);
  assert.equal(resolveSteamImage({...item,assets:{...item.assets,asset_url_format:'steam/apps/123456/${FILENAME}?other=1'}},123456),null);
});
test('reports API item or asset lookup causes',()=>{
  assert.match(explainMissingSteamImage(undefined,123),/не повернув AppID/);
  assert.match(explainMissingSteamImage({appid:123,success:15},123),/success=15/);
  assert.match(explainMissingSteamImage({appid:123,success:1},123),/assets/);
  assert.match(explainMissingSteamImage({appid:123,success:1,assets:{asset_url_format:'steam/apps/123/${FILENAME}'}},123),/немає library_capsule/);
});
test('rejects unsafe asset paths',()=>{
  const item={appid:730,assets:{asset_url_format:'steam/apps/730/${FILENAME}',library_capsule_2x:'../secret.jpg'}};
  assert.equal(resolveSteamImage(item,730),null);
});
test('validates portrait PNG dimensions',()=>{
  const good=png(300,450);
  assert.deepEqual(imageInfo(good),{ext:'png',mime:'image/png',width:300,height:450});
  assert.equal(checkCapsule(good).height,450);
  assert.throws(()=>checkCapsule(png(300,300)),/Неочікувані/);
  assert.throws(()=>checkCapsule(Buffer.from('<html>bad</html>')),/Неповне|не є/);
});
test('validates a real 300×450 JPEG fixture',async()=>{
  const buffer=await readFile(new URL('./fixtures/portrait-test.jpg', import.meta.url));
  assert.deepEqual(checkCapsule(buffer),{ext:'jpg',mime:'image/jpeg',width:300,height:450});
});
test('fetch size limit and MIME consistency',async()=>{
  const good=png(300,450);
  const fetchGood=async()=>new Response(good,{headers:{'content-type':'image/png'}});
  assert.equal((await limitedImageFetch('https://example.com',fetchGood)).width,300);
  const fetchBad=async()=>new Response(good,{headers:{'content-type':'text/html'}});
  await assert.rejects(()=>limitedImageFetch('https://example.com',fetchBad),/Content-Type/);
});

test('нова позначка «?t=» на тому самому файлі Steam не є новою обкладинкою', async () => {
  const {sameSteamImage} = await import('../scripts/steam-cover-lib.mjs');
  const {coverEdits} = await import('../scripts/catalog-import-edits.mjs');
  const base = 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2812800/library_600x900_2x.jpg';
  assert.equal(sameSteamImage(`${base}?t=1709055485`, `${base}?t=1796427265`), true);
  assert.equal(sameSteamImage(`${base}?t=1`, base.replace('library_600x900_2x', 'library_capsule_2x')), false);
  assert.equal(sameSteamImage(`${base}?t=1`, 'https://example.org/store_item_assets/steam/apps/2812800/library_600x900_2x.jpg'), false);
  assert.equal(sameSteamImage(null, `${base}?t=1`), false);
  const game = {id: 'g', title: 'Гра', steam: {appId: 2812800}, cover: `${base}?t=1709055485`, links: []};
  const candidate = {gameId: 'g', status: 'ready', appId: '2812800', sourceUrl: `${base}?t=1796427265`};
  assert.deepEqual(coverEdits([game], {entries: [candidate]}, {entries: []}), []);
});
