import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ControlProblem, isData, repository, statusPaths } from '../scripts/control-git.mjs';
import { endCommand, npmCommand, openCommand } from '../scripts/control-system.mjs';
import { allTasks, missingKeys, sourceTasks, taskGroups } from '../scripts/control-tasks.mjs';
import { createControl, journal, presentKeys } from '../scripts/control.mjs';
import { stepsFor } from '../scripts/sync-auto-core.mjs';

const file = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
Object.assign(process.env, { GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com' });
const sh = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const put = async (dir, path, text) => { await mkdir(join(dir, path, '..'), { recursive: true }); await writeFile(join(dir, path), text); };

/** A repository on «GitHub» (a bare one), the person's clone on the branch «work», and another clone that pushes. */
async function repositories(t) {
  const dir = await mkdtemp(join(tmpdir(), 'kkhui-control-git-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const origin = join(dir, 'origin.git');
  sh(dir, 'init', '-q', '--bare', '-b', 'main', origin);
  const seed = join(dir, 'seed');
  sh(dir, 'clone', '-q', origin, seed);
  await put(seed, 'src/data/games.json', '[1]\n');
  await put(seed, 'scripts/tool.mjs', '// tool\n');
  await put(seed, 'package-lock.json', '{}\n');
  await put(seed, '.gitignore', 'data/local/\n');
  sh(seed, 'add', '-A'); sh(seed, 'commit', '-q', '-m', 'start'); sh(seed, 'push', '-q', 'origin', 'main');
  sh(seed, 'push', '-q', 'origin', 'main:work');
  const mine = join(dir, 'mine');
  sh(dir, 'clone', '-q', '-b', 'work', origin, mine);
  const other = join(dir, 'other');
  sh(dir, 'clone', '-q', origin, other);
  return { dir, origin, mine, other };
}

test('git «Керування»: шляхи статусу й що є даними', () => {
  assert.deepEqual(statusPaths(' M src/data/a.json\0R  new.txt\0old.txt\0?? data/x.json\0'), ['src/data/a.json', 'new.txt', 'data/x.json']);
  assert.deepEqual(['src/data/a.json', 'data/external/b.json', 'data', 'scripts/a.mjs', 'database.txt'].map(isData), [true, true, true, false, false]);
});

test('«Отримати оновлення» бере нове з гілки й з main, спершу закомітивши дані; «Надіслати» — лише дані й лише в гілку', async t => {
  const { mine, other, origin } = await repositories(t);
  // News: a commit on the branch and one on main (a merged pull request, the scheduled check of the sources).
  sh(other, 'switch', '-q', 'work');
  await put(other, 'src/data/developers.json', '[2]\n');
  sh(other, 'add', '-A'); sh(other, 'commit', '-q', '-m', 'Гілка: розробники'); sh(other, 'push', '-q', 'origin', 'work');
  sh(other, 'switch', '-q', 'main');
  await put(other, 'data/external/kuli.json', '{}\n');
  sh(other, 'add', '-A'); sh(other, 'commit', '-q', '-m', 'Перевірка джерел'); sh(other, 'push', '-q', 'origin', 'main');
  // The person's own work: data, and a script they changed (not committed by these buttons).
  await put(mine, 'src/data/games.json', '[1, 3]\n');
  await put(mine, 'scripts/tool.mjs', '// changed\n');
  await put(mine, 'data/local/control-history.json', '{}\n');
  let validated = 0;
  const said = [];
  const repo = repository(mine, { say: text => said.push(text), validate: async () => { validated += 1; } });
  await repo.fetchNews();
  const before = await repo.status();
  assert.deepEqual([before.branch, before.upstream, before.behind, before.behindMain, before.ahead], ['work', 'origin/work', 1, 1, 0]);
  assert.deepEqual([before.incoming, before.incomingMain], [['Гілка: розробники'], ['Перевірка джерел']]);
  assert.deepEqual([before.data, before.other], [['src/data/games.json'], ['scripts/tool.mjs']], 'data/local — у .gitignore');

  assert.deepEqual(await repo.take(), { merged: true, packages: false });
  assert.equal(validated, 1, 'дані перевірено перед комітом');
  assert.ok(sh(mine, 'log', '--format=%s', '--no-merges').split('\n').includes('Оновлення даних'));
  assert.equal(sh(mine, 'show', 'HEAD:src/data/games.json'), '[1, 3]');
  assert.ok(sh(mine, 'ls-files').includes('data/external/kuli.json'), 'нове з main');
  assert.ok(sh(mine, 'ls-files').includes('src/data/developers.json'), 'нове з гілки');
  assert.equal(sh(mine, 'status', '--porcelain'), 'M scripts/tool.mjs', 'зміни коду лишилися незакоміченими');

  const sent = await repo.send();
  assert.equal(sent.sent > 0, true);
  assert.equal(sh(mine, 'rev-parse', 'HEAD'), sh(origin, 'rev-parse', 'work'));
  assert.notEqual(sh(origin, 'rev-parse', 'main'), sh(origin, 'rev-parse', 'work'), 'main не змінено');
  assert.equal(sh(origin, 'log', '-n', '1', '--format=%s', 'main'), 'Перевірка джерел');
  assert.deepEqual(await repo.take(), { merged: false }, 'нового немає');
});

test('конфлікт скасовує злиття й лишає дані; на main дані не комітяться; невалідні дані — теж', async t => {
  const { mine, other } = await repositories(t);
  sh(other, 'switch', '-q', 'work');
  await put(other, 'src/data/games.json', '[1, 2]\n');
  sh(other, 'add', '-A'); sh(other, 'commit', '-q', '-m', 'Чужа правка'); sh(other, 'push', '-q', 'origin', 'work');
  await put(mine, 'src/data/games.json', '[1, 3]\n');
  const repo = repository(mine);
  await assert.rejects(repo.take(), error => error instanceof ControlProblem && /суперечать.*src\/data\/games\.json.*скасовано/s.test(error.message));
  assert.equal(sh(mine, 'show', 'HEAD:src/data/games.json'), '[1, 3]', 'ваші дані закомічено й збережено');
  assert.throws(() => sh(mine, 'rev-parse', '-q', '--verify', 'MERGE_HEAD'), 'злиття не лишилося напівзробленим');

  const { mine: second } = await repositories(t);
  sh(second, 'switch', '-q', 'main');
  await put(second, 'src/data/games.json', '[9]\n');
  await assert.rejects(repository(second).send(), /гілці main/);
  sh(second, 'switch', '-q', 'work');
  const refused = repository(second, { validate: async () => { throw new ControlProblem('Дані не пройшли перевірку.'); } });
  await assert.rejects(refused.send(), /не пройшли/);
  assert.equal(sh(second, 'log', '--format=%s', '-n', '1'), 'start', 'нічого не закомічено');
});

test('завдання: джерела — це кроки sync:local; ключі .env — лише назви; перевірки й зображення окремо', async t => {
  assert.deepEqual(sourceTasks.map(task => task.id), stepsFor('local').map(step => step.id));
  assert.deepEqual(taskGroups.map(group => group.id), ['sources', 'images', 'checks']);
  assert.ok(allTasks.every(task => task.minutes > 0 && task.name));
  const byId = Object.fromEntries(allTasks.map(task => [task.id, task]));
  assert.equal(byId.suggestions.needs.required, true);
  assert.equal(byId.curator.needs.required, undefined, 'без входу — частково');
  assert.deepEqual(missingKeys(byId.suggestions, new Set(['SUGGESTIONS_URL'])), ['SUGGESTIONS_TOKEN']);
  const dir = await mkdtemp(join(tmpdir(), 'kkhui-control-env-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await writeFile(join(dir, '.env'), 'SUGGESTIONS_URL=https://site.example\nSUGGESTIONS_TOKEN=\n# STEAM_LOGIN_SECURE=x\n');
  const present = await presentKeys(dir, { R2_BUCKET: 'images', EMPTY: '' });
  assert.deepEqual([...present].sort(), ['R2_BUCKET', 'SUGGESTIONS_URL']);
  // A few steps through the panel do not tell the site «the sources were checked»; all of them do.
  assert.match(file('scripts/sync-auto.mjs'), /if \(where === "local" && \(!only \|\| args\.includes\("--stamp"\)\)\)/);
  assert.match(file('scripts/control.mjs'), /\.\.\.\(all \? \[\] : \['--only', sources\.map\(task => task\.id\)\.join\(','\)\]\)/);
});

test('системне: завершення з дочірніми, відкриття сторінки, npm без оболонки; журнал — останні рядки', () => {
  assert.deepEqual(endCommand(42, 'win32'), ['taskkill', ['/pid', '42', '/T', '/F']]);
  assert.equal(endCommand(42, 'linux'), null);
  assert.deepEqual(openCommand('http://x', 'darwin'), ['open', ['http://x']]);
  assert.deepEqual(npmCommand(['ci'], { script: '/npm/bin/npm-cli.js' }), [process.execPath, ['/npm/bin/npm-cli.js', 'ci']]);
  assert.deepEqual(npmCommand(['test'], { script: '', platform: 'win32' }), ['cmd.exe', ['/d', '/s', '/c', 'npm test']]);
  const log = journal(2);
  log.add('a\r\nb\n\u001b[31mc\u001b[0m');
  assert.equal(log.text, 'b\nc');
});

/** A request with any Host and headers (fetch does not let one change Host). */
const raw = (port, { method = 'GET', path = '/state', headers = {}, body = '' } = {}) => new Promise((resolve, reject) => {
  const req = request({ host: '127.0.0.1', port, method, path, headers }, res => {
    let text = '';
    res.setEncoding('utf8').on('data', part => { text += part; }).on('end', () => resolve({ status: res.statusCode, text }));
  });
  req.on('error', reject);
  req.end(body);
});

test('сторінка «Керування»: лише своя адреса й токен; завдання по черзі, з часом, лімітом і скасуванням; ключі', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'kkhui-control-page-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const node = code => ['-e', code];
  const tasks = [
    { id: 'quick', name: 'Швидке', minutes: 1, kind: 'script', args: node('console.log("готово")') },
    { id: 'broken', name: 'Зламане', minutes: 1, kind: 'script', args: node('console.error("ой"); process.exit(3)') },
    { id: 'slow', name: 'Довге', minutes: 1, kind: 'script', args: node('setTimeout(() => {}, 60000)') },
    { id: 'late', name: 'Задовге', minutes: 0.002, kind: 'script', args: node('setTimeout(() => {}, 60000)') },
    { id: 'needy', name: 'З ключем', minutes: 1, kind: 'script', args: node(''), needs: { keys: ['KKHUI_TEST_MISSING_KEY'], required: true } },
  ];
  const control = createControl({ cwd: dir, services: [], tasks, validate: async () => {} });
  t.after(() => control.close());
  const origin = await control.listen(0);
  const port = Number(new URL(origin).port);
  const page = await (await fetch(`${origin}/`)).text();
  const token = /name="control-token" content="([0-9a-f]+)"/.exec(page)[1];
  assert.match(page, /<script type="application\/json" id="task-list">\[/);
  const act = (action, input = {}, headers = {}) => fetch(`${origin}/do/${action}`, { method: 'POST', headers: { 'x-control-token': token, ...headers }, body: JSON.stringify(input) });
  const settled = async () => { await control.job.done; return (await (await fetch(`${origin}/state`)).json()).job; };

  // Another name for the address, another site, no token: refused.
  assert.equal((await raw(port, { headers: { host: `evil.example:${port}` } })).status, 403);
  assert.equal((await raw(port, { method: 'POST', path: '/do/tasks', headers: { host: `127.0.0.1:${port}`, 'x-control-token': token, 'sec-fetch-site': 'cross-site' }, body: '{"ids":["quick"]}' })).status, 403);
  assert.equal((await act('tasks', { ids: ['quick'] }, { 'x-control-token': 'stale' })).status, 403);
  assert.equal((await act('format-disk')).status, 404);

  assert.equal((await act('tasks', { ids: ['quick', 'broken'] })).status, 202);
  assert.equal((await act('tasks', { ids: ['quick'] })).status, 409, 'одна дія за раз');
  const both = await settled();
  assert.equal(both.state, 'failed');
  assert.match(both.message, /Не вийшло: Зламане/);
  assert.match(both.log, /готово[\s\S]*ой/);
  const state = await (await fetch(`${origin}/state`)).json();
  assert.equal(state.tasks.quick.last.ok, true);
  assert.equal(state.tasks.broken.last.ok, false);
  const history = JSON.parse(await readFile(join(dir, 'data/local/control-history.json'), 'utf8'));
  assert.deepEqual(Object.keys(history.tasks).sort(), ['broken', 'quick']);
  assert.match(await readFile(join(dir, 'data/local/control-log.txt'), 'utf8'), /Оновлення: 2[\s\S]*ой/);

  await act('tasks', { ids: ['slow'] });
  await new Promise(resolve => setTimeout(resolve, 300));
  assert.equal((await act('cancel')).status, 202);
  const cancelled = await settled();
  assert.equal(cancelled.state, 'cancelled');
  assert.equal((await act('cancel')).status, 409, 'скасовувати нічого');

  await act('tasks', { ids: ['late'] });
  const late = await settled();
  assert.equal(late.state, 'failed');
  assert.match(late.log, /Перевищено час/);
  assert.equal((await (await fetch(`${origin}/state`)).json()).tasks.late.last.timedOut, true);

  const needy = await act('tasks', { ids: ['needy'] });
  assert.equal(needy.status, 409);
  assert.match((await needy.json()).error, /Бракує ключів у \.env: З ключем — KKHUI_TEST_MISSING_KEY/);
});

test('запуск: npm start і start.cmd; сайт слухає 127.0.0.1; data/local — поза git', () => {
  assert.equal(JSON.parse(file('package.json')).scripts.start, 'node scripts/start.mjs');
  const cmd = file('start.cmd');
  assert.match(cmd, /\r\ncall npm start\r\n/);
  assert.match(file('.gitattributes'), /^\*\.cmd text eol=crlf$/m);
  assert.match(file('.gitignore'), /^data\/local\/$/m);
  assert.match(file('scripts/control.mjs'), /args: \['node_modules\/astro\/bin\/astro\.mjs', 'dev', '--host', '127\.0\.0\.1', '--port', '4321', '--ignore-lock'\]/);
  assert.match(file('scripts/start.mjs'), /while \(result\.code === restartCode\)/);
});
