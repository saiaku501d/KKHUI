import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validItchPageUrl, validItchCoverUrl, extractItchCover, itchLinks,
} from '../scripts/itch-cover-lib.mjs';

const page='https://sample-dev.itch.io/example-game';
const art='https://img.itch.zone/aW1nLzQ1NjcyLmpwZw==/630x500%23c/cover.jpg';

test('creator itch URLs only, not arbitrary or private destinations',()=>{
  assert.equal(validItchPageUrl(page),true);
  for (const x of ['http://sample-dev.itch.io/example-game',
    'https://sample-dev.itch.io.evil.test/game','https://itch.io/game',
    'https://127.0.0.1/game','https://sample-dev.itch.io/',
    'https://sample-dev.itch.io:444/game','https://sample-dev.itch.io/game?token=abc']) {
    assert.equal(validItchPageUrl(x),false,x);
  }
});

test('image URL confined to itch CDN',()=>{
  assert.equal(validItchCoverUrl(art),true);
  for (const url of ['https://evil.test/x.png','http://img.itch.zone/x.jpg',
    'https://img.itch.zone.evil.test/x.jpg','https://img.itch.zone/x.svg',
    'https://img.itch.zone/x.jpg?redirect=https://evil.test',
    'https://img.itch.zone:999/x.jpg']) assert.equal(validItchCoverUrl(url),false,url);
});

test('supports itch CDN revision params and encoded slash in opaque asset IDs', () => {
  const rev = 'https://img.itch.zone/aW1nLzQ1NjcyLmpwZw==/original/cover.png?t=1730000000';
  const encoded = 'https://img.itch.zone/aW1nLzQ1%2FNi9pbWc=/original/cover.webp';
  assert.equal(validItchCoverUrl(rev), true);
  assert.equal(validItchCoverUrl(encoded), true);
  assert.equal(validItchCoverUrl('https://img.itch.zone/a%2F..%2Fsecret/cover.jpg'), false);
  assert.equal(validItchCoverUrl('https://img.itch.zone/a/cover.jpg?url=https://example.org/x.jpg'), false);
});

test('parses meta with either order of attributes, prioritizes og:image and decodes &amp;',()=>{
  const html=`<html><head>
    <meta name="twitter:image" content="https://img.itch.zone/t/cover.png">
    <meta content="${art}" property="og:image">
    <meta property='og:site_name' content='itch.io'>
  </head></html>`;
  assert.deepEqual(extractItchCover(html,page),{sourceUrl:art,metadataKey:'og:image'});
  const escaped='<meta property="og:image" content="https://img.itch.zone/a/cover.jpg?ref=x&amp;y=z">';
  assert.equal(extractItchCover(escaped,page),null);
});

test('rejects general marketing images, handles no metadata',()=>{
  assert.equal(extractItchCover('<meta property="og:image" content="https://static.itch.io/logo.png">',page),null);
  assert.equal(extractItchCover('<html/>',page),null);
});

test('detects itch page links and ignores hidden or invalid URLs',()=>{
  assert.deepEqual(itchLinks({links:[
    {platform:'itch',public:true,url:page},
    {platform:'itch',public:true,url:page+'/'},
    {platform:'itch',public:false,url:'https://secret.itch.io/private'},
    {platform:'official',public:true,url:'https://example.test/'},
  ]}),[page]);
});
