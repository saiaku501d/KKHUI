import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchItchPage, fitDescription, ItchRateLimit, itchPageLinks, parseItchDescription, withItchDescription } from '../scripts/itch-descriptions-core.mjs';

// The part of an itch.io game page around the description (the page itself could not be fetched from the cloud).
const page = `<html><body><div class="header"><h1 class="game_title">Game</h1></div>
<div class="formatted_description user_formatted"><p>An adult visual novel about <strong>choices</strong>.</p>
<p>Features:</p><ul><li>Two routes</li><li>Many endings</li></ul><p><img src="https://img.itch.zone/x.png"></p></div>
<div class="more_information_toggle"><table><tr><td>Status</td><td>In development</td></tr></table></div></body></html>`;

test('опис зі сторінки itch.io: лише блок опису, абзаци й пункти', () => {
  assert.equal(parseItchDescription(page), 'An adult visual novel about choices.\n\nFeatures:\n\n• Two routes\n\n• Many endings');
  assert.equal(parseItchDescription('<div class="columns"><p>No description</p></div>'), '');
});

test('довгий опис обрізається на абзаці в межах ліміту', () => {
  const text = 'A'.repeat(50) + '\n\n' + 'B'.repeat(60);
  assert.equal(fitDescription(text, 80), 'A'.repeat(50) + '…');
  assert.equal(fitDescription('short', 80), 'short');
});

test('опис стає описом з джерела для посилання itch.io; незмінний текст не змінює дату', () => {
  const link = {id: 'l-itch', platform: 'itch', url: 'https://dev.itch.io/game'};
  const game = {id: 'g', links: [link, {id: 'p', platform: 'itch', url: 'https://dev.itch.io'}]};
  assert.deepEqual(itchPageLinks(game).map(item => item.id), ['l-itch']);
  const added = withItchDescription(game, link, 'An adult visual novel about choices.', '2026-12-07');
  assert.deepEqual(added.sourceDescriptions, [{linkId: 'l-itch', language: 'en', text: 'An adult visual novel about choices.', observedOn: '2026-12-07'}]);
  const again = withItchDescription(added, link, 'An adult visual novel about choices.', '2026-12-20');
  assert.equal(again.sourceDescriptions[0].observedOn, '2026-12-07');
  const changed = withItchDescription(added, link, 'Нова версія опису українською мовою.', '2026-12-20');
  assert.deepEqual([changed.sourceDescriptions.length, changed.sourceDescriptions[0].language, changed.sourceDescriptions[0].observedOn], [1, 'uk', '2026-12-20']);
});

test('відповідь 429 зупиняє синхронізацію', async () => {
  await assert.rejects(fetchItchPage('https://dev.itch.io/game', async () => new Response('', {status: 429})), ItchRateLimit);
  assert.equal(await fetchItchPage('https://dev.itch.io/game', async () => new Response(page, {status: 200})), page);
});
