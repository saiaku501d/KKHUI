// «Керування», http://127.0.0.1:4310 (npm start; on Windows a double click on start.cmd): runs the site (astro dev) and
// the editorial panel, takes updates from GitHub and starts everything anew, sends one's data, runs the updates of the
// sources and the checks by buttons — one at a time, with a time limit, a log and a button to cancel. Remembers when
// each ran (data/local/, not in git). It reads no data of the catalog, so it works when a merge has broken the data and
// the panel does not start; and only it can restart the panel. scripts/start.mjs keeps it running: after an update it
// starts anew with the new code (exit code 75).
// Only on this computer: it answers its own page alone (the address and Sec-Fetch-Site), and only the actions named here.
import { randomBytes } from 'node:crypto';
import { createWriteStream, existsSync } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { parseEnv, stripVTControlCharacters } from 'node:util';
import { ControlProblem, execute, repository } from './control-git.mjs';
import { endProgram, isBusy, npmCommand, openPage, startProgram } from './control-system.mjs';
import { allTasks, missingKeys, sourceTasks, taskGroups } from './control-tasks.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
export const restartCode = 75;
export const controlPort = 4310;
/** This computer's own record: when each task ran, the last run's output. Not in git (.gitignore). */
export const localDir = 'data/local';
const historyPath = `${localDir}/control-history.json`;
const syncResultPath = `${localDir}/control-sync.json`;
const logPath = `${localDir}/control-log.txt`;

/**
 * Programs that serve pages. `auto`: started with this page. Node runs them itself, without npm between, so that ending
 * the process ends the server. The site listens on 127.0.0.1, where this page looks for it.
 */
export const defaultServices = [
  { id: 'site', name: 'Сайт', port: 4321, auto: true, about: 'npm run dev: так, як його побачать читачі, з вашими незбереженими даними.',
    args: ['node_modules/astro/bin/astro.mjs', 'dev', '--host', '127.0.0.1', '--port', '4321', '--ignore-lock'],
    links: [['Головна', '/'], ['Ігри', '/games/'], ['Долучитися', '/edits/']] },
  { id: 'panel', name: 'Редакторська панель', port: 4311, auto: true, about: 'npm run admin:local: черга правок і редактори.',
    args: ['scripts/editor-panel.mjs'],
    links: [['Черга', '/'], ['Ігри', '/game-editor'], ['Розробники', '/developer-editor'], ['Твердження', '/warning-claims'], ['Матеріали', '/materials-editor']] },
  { id: 'tags', name: 'Словник теґів Steam', port: 4313, auto: false, about: 'npm run admin:tags: коли з’являються нові теґи Steam.',
    args: ['scripts/tag-dictionary-editor.mjs'], links: [] },
];

/** The last lines of a program's output: enough to see what went wrong. */
export function journal(limit) {
  let text = '';
  return {
    add: part => { text = (text + stripVTControlCharacters(String(part)).replace(/\r\n?/g, '\n')).split('\n').slice(-limit).join('\n'); },
    get text() { return text; },
  };
}

/** Keys of .env that have a value (their names only), and those of this process's environment. */
export async function presentKeys(cwd, env = process.env) {
  const own = await readFile(`${cwd}/.env`, 'utf8').then(text => parseEnv(text), () => ({}));
  return new Set(Object.entries({ ...env, ...own }).filter(([, value]) => String(value ?? '').trim()).map(([key]) => key));
}

async function writeJson(path, value) {
  await mkdir(path.slice(0, path.lastIndexOf('/')), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  await writeFile(tmp, `${JSON.stringify(value, null, 2)}\n`);
  await rename(tmp, path);
}

export function createControl({
  cwd = root, services = defaultServices, tasks = allTasks, notice = '', onRestart = () => {}, onStop = () => {}, validate,
  runner = (command, args) => startProgram(command, args, { cwd, env: { NODE_USE_ENV_PROXY: process.env.NODE_USE_ENV_PROXY ?? '1' } }),
} = {}) {
  const token = randomBytes(24).toString('hex');
  const run = randomBytes(6).toString('hex');
  const running = services.map(service => ({ ...service, state: 'stopped', note: '', child: null, log: journal(60) }));
  let job = notice ? { title: 'Готово', state: 'done', message: notice, log: journal(1), startedAt: Date.now(), endedAt: Date.now() } : null;
  let stopping = false;
  let git = null;
  let origin = '';
  let history = { tasks: {} };
  let keys = { at: 0, present: new Set() };

  const checkData = validate ?? (async () => {
    const { code, stdout, stderr } = await execute(process.execPath, ['scripts/validate-data.mjs'], { cwd });
    if (code) throw new ControlProblem(`Дані не пройшли перевірку, тож їх не закомічено.\n${(stderr || stdout).trim()}`);
  });
  const repo = repository(cwd, { say: text => job?.say?.(text), validate: checkData });
  const at = path => `${cwd}/${path}`;

  async function loadHistory() {
    history = await readFile(at(historyPath), 'utf8').then(JSON.parse, () => ({ tasks: {} }));
    history.tasks ??= {};
  }
  async function remember(id, result) {
    history.tasks[id] = { at: new Date().toISOString(), ...result };
    await writeJson(at(historyPath), history).catch(error => console.error(error.message));
  }

  // ---- The programs that serve pages.

  async function start(service) {
    if (service.child || stopping) return;
    if (await isBusy(service.port)) {
      // Started apart (npm run dev in another window): it can be opened, not restarted from here.
      Object.assign(service, { state: 'external', note: '' });
      return;
    }
    const child = runner(process.execPath, service.args);
    Object.assign(service, { child, state: 'starting', note: '', log: journal(60) });
    for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', service.log.add);
    child.once('error', error => service.log.add(error.message));
    child.once('close', code => {
      if (service.child !== child) return;
      Object.assign(service, { child: null, state: 'failed', note: `Зупинилося саме (код ${code ?? '—'}). Що сталося — у журналі нижче.` });
    });
    void (async () => {
      const until = Date.now() + 120_000;
      while (service.child === child && !(await isBusy(service.port))) {
        if (Date.now() > until) { service.note = `Довго не відповідає на порту ${service.port}.`; break; }
        await new Promise(resolve => setTimeout(resolve, 300));
      }
      if (service.child === child && service.state === 'starting' && !service.note) service.state = 'running';
    })();
  }

  async function stop(service) {
    const { child } = service;
    Object.assign(service, { child: null, state: 'stopped', note: '' });
    if (child) await endProgram(child);
  }
  const stopAll = () => Promise.all(running.map(stop));

  /** A program started apart may have ended: then it is ours to start. */
  async function recheck() {
    for (const service of running) {
      if (service.state === 'external' && !(await isBusy(service.port))) service.state = 'stopped';
    }
  }

  async function readGit({ news = false } = {}) {
    let problem = '';
    if (news) await repo.fetchNews().catch(error => { problem = error.message; });
    try {
      git = { ...await repo.status(), problem, at: Date.now() };
    } catch (error) {
      git = { problem: error.message, at: Date.now() };
    }
  }

  // ---- One action at a time: two at once could write the same files.

  /**
   * Starts an action and returns at once: the page follows its state. The work gets `say` (the log) and `program`,
   * which runs a program as part of the action, with a time limit, and ends it when the action is cancelled.
   */
  function begin(title, work, { cancellable = false } = {}) {
    if (job?.state === 'running') throw new ControlProblem('Ще виконується попередня дія.');
    const log = journal(400);
    const own = { title, state: 'running', message: '', log, step: null, startedAt: Date.now(), endedAt: null, cancellable, cancelled: false, child: null };
    let file = null;
    own.say = text => { log.add(text); file?.write(stripVTControlCharacters(String(text))); };
    own.program = (command, args, { minutes = 30, onLine } = {}) => new Promise(resolve => {
      if (own.cancelled) return resolve({ code: null, cancelled: true });
      const child = runner(command, args);
      own.child = child;
      let rest = '';
      const take = text => {
        own.say(text);
        if (!onLine) return;
        const lines = (rest + text).split(/\r?\n/);
        rest = lines.pop();
        for (const line of lines) onLine(line);
      };
      for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', take);
      let timedOut = false;
      const timer = setTimeout(() => { timedOut = true; own.say(`\nПеревищено час (${minutes} хв): зупиняю.\n`); void endProgram(child); }, minutes * 60_000);
      child.once('error', error => own.say(`${error.message}\n`));
      child.once('close', code => {
        clearTimeout(timer);
        if (own.child === child) own.child = null;
        resolve({ code, timedOut, cancelled: own.cancelled });
      });
    });
    job = own;
    own.done = (async () => {
      await mkdir(at(localDir), { recursive: true }).catch(() => {});
      file = createWriteStream(at(logPath));
      file.on('error', () => { file = null; });
      file?.write(`${title} · ${new Date().toISOString()}\n\n`);
      try {
        own.message = await work(own) ?? '';
        own.state = own.cancelled ? 'cancelled' : 'done';
      } catch (error) {
        own.message = error.message;
        own.state = own.cancelled ? 'cancelled' : 'failed';
        if (!(error instanceof ControlProblem)) console.error(error);
      }
      if (own.cancelled && !own.message) own.message = 'Скасовано. Те, що встигло записатися, лишилося.';
      own.endedAt = Date.now();
      own.step = null;
      await new Promise(resolve => (file ? file.end(resolve) : resolve()));
      await readGit();
    })();
    return own;
  }

  const install = async own => {
    own.say('Встановлюю пакети (npm ci)…\n');
    const [command, args] = npmCommand(['ci', '--no-fund', '--no-audit']);
    const { code } = await own.program(command, args, { minutes: 15 });
    if (code) throw new ControlProblem('Пакети не встановилися. Подробиці — у журналі; спробуйте ще раз або виконайте npm ci у терміналі.');
  };

  /** Everything anew with the new code, this page too. The packages change while nothing holds them. */
  async function renew(message, own, packages) {
    await stopAll();
    if (packages) {
      try {
        await install(own);
      } catch (error) {
        await Promise.all(running.filter(service => service.auto).map(start));
        throw error;
      }
    }
    stopping = true;
    onRestart(message);
    return message;
  }

  /** The chosen tasks, the sources first (together, through sync-auto), then the rest one after another. */
  async function runTasks(own, chosen) {
    const failed = [];
    const sources = chosen.filter(task => task.kind === 'source');
    const others = chosen.filter(task => task.kind !== 'source');
    const total = (sources.length ? sources.length : 0) + others.length;
    let index = 0;
    if (sources.length) {
      const all = sourceTasks.every(task => sources.includes(task));
      await rm(at(syncResultPath), { force: true });
      const args = ['scripts/sync-auto.mjs', '--local', '--json', syncResultPath, ...(all ? [] : ['--only', sources.map(task => task.id).join(',')])];
      const minutes = sources.reduce((sum, task) => sum + task.minutes, 0) + 5;
      const byLabel = new Map(sources.map(task => [task.name, task]));
      const { cancelled } = await own.program(process.execPath, args, {
        minutes,
        onLine: line => {
          const task = byLabel.get(line.replace(/^▶\s*/, '').trim());
          if (line.startsWith('▶') && task) own.step = { index: ++index, total, name: task.name };
        },
      });
      const result = await readFile(at(syncResultPath), 'utf8').then(JSON.parse, () => null);
      for (const step of result?.steps ?? []) {
        await remember(step.id, { ok: step.ok, ms: step.ms, ...(step.timedOut ? { timedOut: true } : {}) });
        if (!step.ok) failed.push(step.label);
      }
      if (!result && !cancelled) failed.push('Джерела');
      if (cancelled) return { failed, cancelled };
    }
    for (const task of others) {
      if (own.cancelled) break;
      own.step = { index: ++index, total, name: task.name };
      own.say(`\n▶ ${task.name}\n`);
      const started = Date.now();
      const [command, args] = task.kind === 'npm' ? npmCommand(task.args) : [process.execPath, task.args];
      const { code, timedOut, cancelled } = await own.program(command, args, { minutes: task.minutes });
      if (cancelled) break;
      await remember(task.id, { ok: code === 0, ms: Date.now() - started, ...(timedOut ? { timedOut: true } : {}) });
      if (code !== 0) failed.push(task.name);
    }
    return { failed, cancelled: own.cancelled };
  }

  const actions = {
    take: () => begin('Отримання оновлень', async own => {
      const { merged, packages } = await repo.take();
      return merged ? renew('Оновлення отримано, усе перезапущено.', own, packages) : 'Нового на GitHub немає.';
    }),
    send: () => begin('Надсилання даних', async own => {
      const { merged, packages, sent } = await repo.send();
      const message = sent ? 'Надіслано на GitHub.' : 'Надсилати нічого: усе вже на GitHub.';
      return merged ? renew(`${message} Заодно отримано оновлення, усе перезапущено.`, own, packages) : message;
    }),
    news: () => begin('Перевірка GitHub', async () => {
      await readGit({ news: true });
      if (git.problem) throw new ControlProblem(git.problem);
      return git.behind || git.behindMain ? 'На GitHub є нове: «Отримати оновлення».' : 'Нового на GitHub немає.';
    }),
    tasks: ({ ids }) => {
      const chosen = tasks.filter(task => Array.isArray(ids) && ids.includes(task.id));
      if (!chosen.length) throw new ControlProblem('Виберіть хоча б одне.');
      const blocked = chosen.filter(task => task.needs?.required && missingKeys(task, keys.present).length);
      if (blocked.length) throw new ControlProblem(`Бракує ключів у .env: ${blocked.map(task => `${task.name} — ${missingKeys(task, keys.present).join(', ')}`).join('; ')}.`);
      const title = chosen.length === 1 ? chosen[0].name : chosen.every(task => task.kind === 'source') && chosen.length === sourceTasks.length ? 'Усі джерела' : `Оновлення: ${chosen.length}`;
      begin(title, async own => {
        const { failed, cancelled } = await runTasks(own, chosen);
        if (cancelled) return `Скасовано. Те, що встигло записатися, лишилося${chosen.some(task => task.kind === 'source') ? '; джерела, яких не встигло оновити, мають свої попередні дані' : ''}.`;
        await readGit();
        const changed = git?.data?.length ? ` Змінено даних: ${git.data.length} файл(ів) — перегляньте правки в панелі й надішліть.` : '';
        if (failed.length) throw new ControlProblem(`Не вийшло: ${failed.join(', ')}. Решта — готово; подробиці в журналі.${changed}`);
        return `Готово.${changed}`;
      }, { cancellable: true });
    },
    cancel: async () => {
      if (job?.state !== 'running' || !job.cancellable) throw new ControlProblem('Скасовувати нічого.');
      job.cancelled = true;
      job.say('\nСкасовую…\n');
      if (job.child) await endProgram(job.child);
    },
    start: async ({ id }) => {
      const service = running.find(item => item.id === id);
      if (!service) throw new ControlProblem('Невідома програма.');
      await start(service);
    },
    stopService: async ({ id }) => {
      const service = running.find(item => item.id === id);
      if (!service) throw new ControlProblem('Невідома програма.');
      if (service.state === 'external') throw new ControlProblem('Цю програму запущено окремо: зупиніть її там, де запускали.');
      await stop(service);
    },
    restart: async ({ id }) => {
      if (!id) return begin('Перезапуск', own => renew('Усе перезапущено.', own, false));
      const service = running.find(item => item.id === id);
      if (!service) throw new ControlProblem('Невідома програма.');
      if (service.state === 'external') throw new ControlProblem('Цю програму запущено окремо: перезапустіть її там, де запускали.');
      await stop(service);
      await start(service);
    },
    stop: () => begin('Зупинка', async () => {
      stopping = true;
      await stopAll();
      onStop();
      return 'Усе зупинено, цю сторінку можна закрити.';
    }),
  };

  const state = () => ({
    app: 'kkhui-control', run,
    services: running.map(({ id, name, port, about, links, auto, state: now, note, log }) => ({
      id, name, url: `http://127.0.0.1:${port}`, port, about, links, auto, state: now, note, log: log.text,
    })),
    job: job && {
      title: job.title, state: job.state, message: job.message, log: job.log.text, step: job.step, cancellable: job.cancellable && !job.cancelled,
      startedAt: job.startedAt, endedAt: job.endedAt, logFile: logPath,
    },
    git,
    tasks: Object.fromEntries(tasks.map(task => [task.id, { last: history.tasks[task.id] ?? null, missing: missingKeys(task, keys.present) }])),
  });

  /** The page: the token and the list of tasks go into it; its script and styles are files of their own. */
  async function page() {
    const html = await readFile(new URL('./control.html', import.meta.url), 'utf8');
    const list = taskGroups.map(group => ({ ...group, tasks: group.tasks.filter(task => tasks.includes(task)) })).filter(group => group.tasks.length)
      .map(group => ({ id: group.id, title: group.title, about: group.about ?? '', tasks: group.tasks.map(({ id, name, about, minutes, needs }) => ({ id, name, about, minutes, needs })) }));
    return html.replace('{{token}}', token).replace('{{tasks}}', JSON.stringify(list).replaceAll('<', '\\u003c'));
  }

  const server = createServer(async (req, res) => {
    const send = (status, body, type = 'application/json') => {
      res.writeHead(status, {
        'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY',
        'content-security-policy': "default-src 'none'; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      });
      res.end(type === 'application/json' ? JSON.stringify(body) : body);
    };
    try {
      // Another name for this address (a site that points its own name here), or another site's page: refused.
      if (`http://${req.headers.host}` !== origin) return send(403, { error: 'Доступ заборонено.' });
      if (req.method !== 'GET' && !['same-origin', 'none', undefined].includes(req.headers['sec-fetch-site'])) return send(403, { error: 'Доступ заборонено.' });
      if (req.method === 'GET' && req.url === '/') return send(200, await page(), 'text/html');
      if (req.method === 'GET' && req.url === '/ui.js') return send(200, await readFile(new URL('./control-ui.js', import.meta.url), 'utf8'), 'text/javascript');
      if (req.method === 'GET' && req.url === '/state') {
        if (Date.now() - keys.at > 5000) keys = { at: Date.now(), present: await presentKeys(cwd) };
        await recheck();
        if (job?.state !== 'running' && Date.now() - (git?.at ?? 0) > 15_000) await readGit();
        return send(200, state());
      }
      const action = req.method === 'POST' && req.url.startsWith('/do/') ? req.url.slice(4) : '';
      if (!Object.hasOwn(actions, action)) return send(404, { error: 'Сторінки немає.' });
      if (req.headers['x-control-token'] !== token) return send(403, { error: 'Сторінка застаріла: оновіть її.' });
      let body = '';
      for await (const part of req) if ((body += part).length > 10_000) return send(413, { error: 'Запит завеликий.' });
      let input;
      try { input = JSON.parse(body || '{}'); } catch { return send(400, { error: 'Неправильний запит.' }); }
      await actions[action](input ?? {});
      return send(202, state());
    } catch (error) {
      if (!(error instanceof ControlProblem)) console.error(error);
      return send(error instanceof ControlProblem ? 409 : 500, { error: error.message });
    }
  });

  return {
    /** Opens the page first, then starts the rest: a failure is seen there. */
    async listen(port = controlPort) {
      await new Promise((resolve, reject) => { server.once('error', reject).listen(port, '127.0.0.1', resolve); });
      origin = `http://127.0.0.1:${server.address().port}`;
      await loadHistory();
      keys = { at: Date.now(), present: await presentKeys(cwd) };
      const autos = running.filter(service => service.auto);
      if (services === defaultServices && !existsSync(at('node_modules/astro'))) {
        begin('Перший запуск', async own => { await install(own); await Promise.all(autos.map(start)); return 'Пакети встановлено.'; });
      } else await Promise.all(autos.map(start));
      void readGit({ news: true });
      return origin;
    },
    async close() {
      stopping = true;
      if (job?.child) await endProgram(job.child);
      await stopAll();
      server.closeAllConnections();
      await new Promise(resolve => { server.close(resolve); });
    },
    get job() { return job; },
    get origin() { return origin; },
    state,
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const open = !process.argv.includes('--no-open') && !process.env.KKHUI_RESTARTED;
  const address = `http://127.0.0.1:${controlPort}`;
  let ending = false;
  const end = async (code, notice) => {
    if (ending) return;
    ending = true;
    // The page gets the answer to its last question first.
    await new Promise(resolve => setTimeout(resolve, 300));
    if (notice) await new Promise(resolve => { process.send ? process.send({ notice }, resolve) : resolve(); });
    await control.close();
    process.exit(code);
  };
  const control = createControl({ notice: process.env.KKHUI_NOTICE, onRestart: message => void end(restartCode, message), onStop: () => void end(0) });
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) process.on(signal, () => void end(0));
  try {
    await control.listen();
    console.log(`\nКерування: ${address}\nСайт — http://127.0.0.1:4321, панель — http://127.0.0.1:4311.\nЗупинити все: закрийте це вікно або Ctrl+C.\n`);
    if (open) openPage(address);
  } catch (error) {
    if (error.code !== 'EADDRINUSE') throw error;
    const other = await fetch(`${address}/state`).then(response => response.json()).catch(() => null);
    if (other?.app === 'kkhui-control') {
      console.log(`Уже запущено: ${address}`);
      if (open) openPage(address);
      process.exit(0);
    }
    console.error(`Порт ${controlPort} зайнято іншою програмою.`);
    process.exit(1);
  }
}

