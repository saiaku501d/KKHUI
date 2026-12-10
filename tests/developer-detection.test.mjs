import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {
  developerCandidates, developerNameKey, itchProfileOf, matchDeveloper, newDeveloperHref, parseItchAuthors,
} from "../scripts/developer-detection.mjs";
import {newDeveloperPrefill} from "../scripts/developer-editor.mjs";
import {renderGameEditor} from "../scripts/game-editor.mjs";

const game = {
  id: "game-1", steam: {appId: 123},
  links: [
    {id: "l-itch", platform: "itch", url: "https://moon-team.itch.io/the-game"},
    {id: "l-steam", platform: "steam", url: "https://store.steampowered.com/app/123/"},
  ],
};
const steamEntry = {appId: "123", data: {developers: ["Moon Team"], publishers: ["Moon Team", "Big Publisher"]}};

test("names are compared without case, spaces, punctuation and &", () => {
  assert.equal(developerNameKey("Moon  Team!"), developerNameKey("moon-team"));
  assert.equal(developerNameKey("Salt & Light"), developerNameKey("Salt and Light"));
  assert.notEqual(developerNameKey("Moon Team"), developerNameKey("Moon Teams"));
});

test("an itch.io page or profile names its account", () => {
  assert.equal(itchProfileOf("https://moon-team.itch.io/the-game"), "https://moon-team.itch.io");
  assert.equal(itchProfileOf("https://moon-team.itch.io/"), "https://moon-team.itch.io");
  assert.equal(itchProfileOf("https://itch.io/profile/moon"), null);
  assert.equal(itchProfileOf("https://example.com/"), null);
});

test("Steam developers, publishers and the itch.io account merge into one candidate per developer", () => {
  const candidates = developerCandidates(game, {steamEntry});
  assert.deepEqual(candidates.map(item => item.name), ["Moon Team", "Big Publisher"]);
  const moon = candidates[0];
  assert.equal(moon.profileUrl, "https://moon-team.itch.io");
  assert.deepEqual(moon.sources.map(source => source.role), ["developer", "publisher", "account"]);
  assert.equal(moon.nameKnown, true);
});

test("a Steam entry for another AppID is ignored; the itch.io address alone gives a guessed name", () => {
  const [only, ...rest] = developerCandidates(game, {steamEntry: {...steamEntry, appId: "999"}});
  assert.equal(rest.length, 0);
  assert.equal(only.name, "moon-team");
  assert.equal(only.nameKnown, false);
});

test("authors read from the itch.io page give the real name and other accounts", () => {
  const itchEntries = {"l-itch": {text: "…", authors: [
    {name: "Moon Studio", url: "https://moon-team.itch.io"},
    {name: "Artist", url: "https://artist.itch.io"},
  ]}};
  const candidates = developerCandidates(game, {itchEntries});
  assert.deepEqual(candidates.map(item => [item.name, item.nameKnown]), [["Moon Studio", true], ["Artist", true]]);
  assert.deepEqual(candidates[0].sources.map(source => source.role), ["author", "account"]);
});

test("a candidate matches a catalog developer by itch.io link, then by name or alias", () => {
  const developers = [
    {id: "a", name: "Somebody", links: [{url: "https://moon-team.itch.io/"}], aliases: []},
    {id: "b", name: "Big Publisher Ltd", links: [], aliases: [{name: "Big Publisher"}]},
    {id: "c", name: "moon team", links: [], aliases: []},
  ];
  const [moon, publisher] = developerCandidates(game, {steamEntry});
  assert.deepEqual(matchDeveloper(moon, developers), {developer: developers[0], by: "link"});
  assert.deepEqual(matchDeveloper({name: "Moon Team"}, developers), {developer: developers[2], by: "name"});
  assert.deepEqual(matchDeveloper(publisher, developers), {developer: developers[1], by: "alias"});
  assert.equal(matchDeveloper({name: "Nobody"}, developers), null);
});

test("the authors row of an itch.io page is read with profile links only", () => {
  const html = `<div class="game_info_panel_widget"><table><tbody>
    <tr><td>Status</td><td><a href="https://itch.io/games/released">Released</a></td></tr>
    <tr><td>Authors</td><td><a href="https://moon-team.itch.io">Moon  Team</a>, <a href="https://artist.itch.io/">Artist</a>,
      <a href="https://example.com/">Elsewhere</a></td></tr>
  </tbody></table></div>`;
  assert.deepEqual(parseItchAuthors(html), [
    {name: "Moon Team", url: "https://moon-team.itch.io"},
    {name: "Artist", url: "https://artist.itch.io"},
  ]);
  assert.deepEqual(parseItchAuthors("<p>No table</p>"), []);
});

test("creating a developer opens a form prefilled with the name, the itch.io page and the game", () => {
  const [moon] = developerCandidates(game, {steamEntry});
  const href = newDeveloperHref(moon, game.id);
  const prefill = newDeveloperPrefill(new URL(href, "http://127.0.0.1").searchParams);
  assert.equal(prefill.name, "Moon Team");
  assert.equal(prefill.game, "game-1");
  assert.equal(prefill.links.length, 1);
  assert.equal(prefill.links[0].url, "https://moon-team.itch.io/");
  assert.equal(prefill.links[0].platform, "itch");
  assert.match(prefill.links[0].id, /^link-[0-9a-f-]{36}$/);
});

test("the prefill drops what is not a plain page address or game id", () => {
  const prefill = newDeveloperPrefill(new URLSearchParams({name: " X ", link: "javascript:alert(1)", game: "../x"}));
  assert.deepEqual(prefill, {name: "X", links: [], game: ""});
});

test("the game editor lists the developers its itch.io pages name", async () => {
  const games = JSON.parse(await readFile(new URL("../src/data/games.json", import.meta.url), "utf8"));
  const withItch = games.find(entry => entry.links.some(link => itchProfileOf(link.url) && link.platform === "itch"));
  assert.ok(withItch, "у каталозі є гра зі сторінкою itch.io");
  const html = await renderGameEditor(withItch.id, "token");
  assert.match(html, /Розробники зі Steam \/ itch\.io/);
  assert.match(html, /data-link-developer=|Пов'язано:|\/developer-editor\/new\?/);
});
