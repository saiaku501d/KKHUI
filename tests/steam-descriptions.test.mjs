import test from 'node:test';
import assert from 'node:assert/strict';
import {fetchSteamDescription, steamDescriptionText} from '../scripts/steam-descriptions-core.mjs';

test('перетворює HTML Steam на текст із абзацами, без скриптів і вбудованих елементів', () => {
  const value = steamDescriptionText('<h2>Гра &amp; сюжет</h2><p>Абзац<br>Рядок.</p><ul><li>Перше</li><li>Друге</li></ul><script>ignored</script><img src="example">');
  assert.match(value, /^Гра & сюжет\n\nАбзац\nРядок\./);
  assert.match(value, /• Перше\n+• Друге/);
  assert.doesNotMatch(value, /ignored|<img/);
});

function mockSteam({ukrainian, english}) {
  const called = [];
  const fetcher = async url => {
    assert.equal(url.hostname, 'store.steampowered.com');
    assert.equal(url.searchParams.get('appids'), '123');
    const locale = url.searchParams.get('l');
    called.push(locale);
    const data = {ukrainian, english}[locale];
    return data instanceof Response ? data : Response.json({123:{success:true,data}});
  };
  return {fetcher,called};
}

test('повертає короткий український опис, навіть якщо доступний розширений', async () => {
  const {fetcher,called} = mockSteam({
    ukrainian:{about_the_game:'<p>Український опис</p>',short_description:'Короткий текст'},
    english:{about_the_game:'<p>English description</p>',short_description:'Short English'},
  });
  assert.deepEqual(await fetchSteamDescription(123,fetcher),{language:'uk',text:'Короткий текст'});
  assert.deepEqual(called,['ukrainian','english']);
});

test('англійська підстановка в українській відповіді не видається за переклад', async () => {
  const {fetcher} = mockSteam({
    ukrainian:{short_description:'Short English'},
    english:{about_the_game:'Full English',short_description:'Short English'},
  });
  assert.deepEqual(await fetchSteamDescription(123,fetcher),{language:'en',text:'Short English'});
});

test('повний український опис не підміняє відсутній короткий', async () => {
  const {fetcher} = mockSteam({
    ukrainian:{about_the_game:'Повний український опис'},
    english:{about_the_game:'Full English',short_description:'Short English'},
  });
  assert.deepEqual(await fetchSteamDescription(123,fetcher),{language:'en',text:'Short English'});
});

test('відсутній опис повертається як null, а збій відрізняється від відсутності', async () => {
  assert.equal(await fetchSteamDescription(123,mockSteam({
    ukrainian:{about_the_game:'Повний опис'},english:{about_the_game:'Full description'},
  }).fetcher),null);
  const {fetcher,called} = mockSteam({ukrainian:new Response(null,{status:429})});
  await assert.rejects(fetchSteamDescription(123,fetcher),{status:429});
  assert.deepEqual(called,['ukrainian']);
});
