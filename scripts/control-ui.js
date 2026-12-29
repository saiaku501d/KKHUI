// The page of «Керування» (scripts/control.mjs) in the browser: asks for the state again and again, shows it, sends the
// actions. The list of tasks comes with the page; what changes (when each ran, missing keys) comes with the state.
const token = document.querySelector('meta[name=control-token]').content;
const groups = JSON.parse(document.getElementById('task-list').textContent);
const one = (selector, within = document) => within.querySelector(selector);
const serviceWords = { running: 'працює', starting: 'запускається…', stopped: 'зупинено', failed: 'не працює', external: 'запущено окремо' };
const jobWords = { running: 'виконується…', done: 'готово', failed: 'не вийшло', cancelled: 'скасовано' };
const chosenKey = 'kkhui-control-tasks';
const baseTitle = document.title;
let run = null;
let shown = '';
let busy = false;
/** Logs of the programs the person opened: they stay open as the cards are drawn anew. */
const openLogs = new Set();

/** «1 коміт», «3 коміти», «5 комітів». */
const count = (number, one, few, many) => `${number} ${{ one, few }[new Intl.PluralRules('uk').select(number)] ?? many}`;
const element = (tag, props = {}, ...children) => {
  const result = Object.assign(document.createElement(tag), props);
  result.append(...children.filter(child => child !== null && child !== undefined && child !== false));
  return result;
};
const button = (label, action, input, props = {}) => element('button', { type: 'button', textContent: label, onclick: () => act(action, input), ...props });

/** «щойно», «12 хв тому», «3 год тому», «2 дні тому». */
function ago(iso) {
  const minutes = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (minutes < 1) return 'щойно';
  if (minutes < 60) return `${minutes} хв тому`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} год тому`;
  return `${count(Math.round(hours / 24), 'день', 'дні', 'днів')} тому`;
}
const duration = ms => (ms < 60000 ? `${Math.max(1, Math.round(ms / 1000))} с` : `${Math.round(ms / 60000)} хв`);

function serviceCard(service) {
  const { id, name, url, port, about, links, state, note, log } = service;
  const badge = element('span', { className: 'state', textContent: serviceWords[state] ?? state });
  badge.dataset.state = state;
  const live = state === 'running' || state === 'external';
  const actions = [
    live && element('a', { className: 'button main', href: url, target: `kkhui-${id}`, textContent: 'Відкрити' }),
    state === 'running' && button('Перезапустити', 'restart', { id }),
    state === 'running' && button('Зупинити', 'stopService', { id }),
    ['stopped', 'failed'].includes(state) && button(state === 'failed' ? 'Запустити знову' : 'Запустити', 'start', { id }),
  ];
  return element('section', {},
    element('div', { className: 'head' }, element('h2', { textContent: name }), badge),
    element('p', { className: 'muted', textContent: `${about} · порт ${port}` }),
    state === 'external' ? element('p', { className: 'muted', textContent: 'Запущено не звідси (інше вікно чи npm run …): відкрити можна, перезапустити — там, де запускали.' }) : null,
    note ? element('p', { className: 'bad', textContent: note }) : null,
    live && links?.length ? element('div', { className: 'links' }, ...links.map(([label, path]) => element('a', { href: url + path, target: `kkhui-${id}`, textContent: label }))) : null,
    element('div', { className: 'row' }, ...actions),
    log?.trim() ? element('details', { open: state === 'failed' || openLogs.has(id), ontoggle: event => { if (event.target.open) openLogs.add(id); else openLogs.delete(id); } },
      element('summary', { textContent: 'Журнал' }), element('pre', { textContent: log.trim() })) : null);
}

function showGit(git) {
  const box = one('#git');
  const set = (name, text) => { one(`[data-${name}]`, box).textContent = text; };
  const known = Boolean(git?.data);
  set('branch', git?.branch ? `гілка ${git.branch}` : '');
  set('problem', git?.problem ?? '');
  const news = known ? [
    !git.upstream ? 'Цієї гілки ще немає на GitHub.' : git.behind ? `У гілці на GitHub: ${count(git.behind, 'новий коміт', 'нові коміти', 'нових комітів')}.` : '',
    git.behindMain ? `У main: ${count(git.behindMain, 'новий коміт', 'нові коміти', 'нових комітів')}.` : '',
  ].filter(Boolean) : [];
  set('news', !known ? (git ? '' : 'Перевіряю…') : news.length ? news.join(' ') : 'Нового на GitHub немає.');
  one('[data-incoming]', box).replaceChildren(...[...(git?.incoming ?? []), ...(git?.incomingMain ?? [])].slice(0, 12).map(text => element('li', { textContent: text })));
  const own = known ? [git.data.length && `змінено даних: ${count(git.data.length, 'файл', 'файли', 'файлів')}`, git.ahead && `не надіслано ${count(git.ahead, 'коміт', 'коміти', 'комітів')}`].filter(Boolean) : [];
  set('own', !known ? '' : git.merging ? 'Злиття не завершено: є конфлікти.' : own.length ? `У вас: ${own.join('; ')}.` : 'Ваші дані надіслано.');
  set('other', git?.other?.length ? `Інші змінені файли — їх ці кнопки не комітять: ${git.other.slice(0, 5).join(', ')}${git.other.length > 5 ? '…' : ''}` : '');
  one('[data-do=take]', box).classList.toggle('main', Boolean(git?.behind || git?.behindMain));
  one('[data-do=send]', box).classList.toggle('main', own.length > 0);
}

// ---- The tasks: built once from the page's list, updated from the state.

const saved = new Set((localStorage.getItem(chosenKey) ?? 'suggestions,queue').split(',').filter(Boolean));
const boxes = new Map();
function buildTasks() {
  one('#groups').replaceChildren(...groups.map(group => {
    const all = button('усі', null, null, { className: 'linkish', onclick: () => { for (const task of group.tasks) setChosen(task.id, true); } });
    const none = button('жодного', null, null, { className: 'linkish', onclick: () => { for (const task of group.tasks) setChosen(task.id, false); } });
    const list = element('div', { className: 'tasks' }, ...group.tasks.map(task => {
      const input = element('input', { type: 'checkbox', value: task.id, checked: saved.has(task.id), onchange: remember });
      boxes.set(task.id, input);
      const label = element('label', { className: 'task' }, input, element('span', {},
        element('strong', { textContent: task.name }),
        task.about ? element('small', { textContent: task.about }) : null,
        element('small', { className: 'needs' }), element('small', { className: 'last' })));
      label.dataset.task = task.id;
      return label;
    }));
    return element('div', { className: 'group' },
      element('div', { className: 'head' }, element('h3', { textContent: group.title }), all, none,
        group.id === 'sources' ? runAll(group) : null,
        group.about ? element('p', { className: 'muted', textContent: group.about }) : null),
      list);
  }));
  remember();
}
function runAll(group) {
  const all = button('Запустити всі джерела', 'tasks', null, { className: 'main', onclick: () => act('tasks', { ids: group.tasks.map(task => task.id).filter(id => !boxes.get(id)?.disabled) }) });
  all.dataset.all = '';
  return all;
}
function setChosen(id, value) {
  const input = boxes.get(id);
  if (input && !input.disabled) input.checked = value;
  remember();
}
const chosen = () => [...boxes.values()].filter(input => input.checked && !input.disabled).map(input => input.value);
function remember() {
  localStorage.setItem(chosenKey, [...boxes.values()].filter(input => input.checked).map(input => input.value).join(','));
  const ids = chosen();
  one('[data-chosen]').textContent = ids.length ? `вибрано: ${ids.length}` : 'нічого не вибрано';
  one('[data-run]').disabled = busy || !ids.length;
}

function showTasks(tasks) {
  for (const group of groups) for (const task of group.tasks) {
    const label = one(`[data-task="${task.id}"]`);
    const { last, missing } = tasks[task.id] ?? {};
    const needs = one('.needs', label);
    needs.textContent = missing?.length ? `Немає в .env: ${missing.join(', ')}${task.needs?.about ? ` (${task.needs.about})` : ''}${task.needs?.required ? ' — без них не запуститься.' : '.'}` : '';
    needs.className = `needs ${missing?.length ? 'warn' : ''}`;
    const blocked = Boolean(task.needs?.required && missing?.length);
    boxes.get(task.id).disabled = blocked;
    label.toggleAttribute('data-blocked', blocked);
    const lastLine = one('.last', label);
    lastLine.textContent = last ? `Востаннє: ${ago(last.at)} · ${last.ok ? 'готово' : last.timedOut ? 'перевищено час' : 'не вийшло'} · ${duration(last.ms ?? 0)}` : 'Ще не запускалося звідси.';
    lastLine.dataset.ok = last ? String(Boolean(last.ok)) : '';
    lastLine.title = last ? new Date(last.at).toLocaleString('uk-UA') : '';
  }
}

function showJob(job) {
  const box = one('#job');
  box.hidden = !job;
  if (!job) return;
  box.dataset.state = job.state;
  one('h2', box).textContent = job.title;
  Object.assign(one('.state', box), { textContent: jobWords[job.state] ?? job.state }).dataset.state = job.state;
  const time = job.state === 'running' ? `іде ${duration(Date.now() - job.startedAt)}` : job.endedAt ? `${new Date(job.endedAt).toLocaleTimeString('uk-UA')} · ${duration(job.endedAt - job.startedAt)}` : '';
  one('[data-time]', box).textContent = time;
  one('[data-do=cancel]', box).hidden = !(job.state === 'running' && job.cancellable);
  const progress = one('.progress', box);
  progress.hidden = !(job.state === 'running' && job.step);
  if (job.step) one('span', progress).style.width = `${Math.round(((job.step.index - 1) / job.step.total) * 100)}%`;
  one('[data-step]', box).textContent = job.state === 'running' && job.step ? `Крок ${job.step.index} з ${job.step.total}: ${job.step.name}` : '';
  one('[data-message]', box).textContent = job.message;
  one('[data-message]', box).className = job.state === 'failed' ? 'bad' : '';
  one('[data-log-file]', box).textContent = job.logFile ? `· повністю — у ${job.logFile}` : '';
  const log = one('pre', box);
  const atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 30;
  log.textContent = job.log.trim();
  if (atEnd) log.scrollTop = log.scrollHeight;
  one('[data-log]', box).hidden = !job.log.trim();
}

function show(state) {
  one('#lost').hidden = true;
  // Started anew: the page's own code and token are new too.
  if (run && run !== state.run) return location.reload();
  run = state.run;
  const text = JSON.stringify(state);
  // The running time moves on its own; the rest only when the state changes.
  if (text !== shown) {
    shown = text;
    one('#services').replaceChildren(...state.services.map(serviceCard));
    showGit(state.git);
    showTasks(state.tasks);
  }
  showJob(state.job);
  busy = state.job?.state === 'running';
  for (const item of document.querySelectorAll('#git button, header button, [data-all]')) item.disabled = busy;
  remember();
  // The tab tells how the last action went while the page is out of sight.
  const mark = { running: '⏳ ', failed: '✕ ', done: '✓ ' }[state.job?.state] ?? '';
  document.title = mark + baseTitle;
}

async function act(action, input = {}) {
  if (!action) return;
  if (action === 'stop' && !confirm('Зупинити сайт, панель і цю сторінку?')) return;
  if (action === 'cancel' && !confirm('Скасувати? Те, що вже записалося, лишиться.')) return;
  try {
    const response = await fetch(`/do/${action}`, { method: 'POST', headers: { 'x-control-token': token }, body: JSON.stringify(input) });
    const answer = await response.json();
    if (!response.ok) return alert(answer.error);
    show(answer);
    if (answer.job?.state === 'running') one('#job').scrollIntoView({ block: 'nearest' });
  } catch {
    one('#lost').hidden = false;
  }
}

buildTasks();
for (const item of document.querySelectorAll('[data-do]')) item.addEventListener('click', () => act(item.dataset.do));
one('[data-run]').addEventListener('click', () => act('tasks', { ids: chosen() }));

async function follow() {
  try {
    show(await (await fetch('/state')).json());
  } catch {
    one('#lost').hidden = false;
  }
  // A hidden page asks seldom.
  setTimeout(follow, document.hidden ? 10_000 : 1000);
}
follow();
