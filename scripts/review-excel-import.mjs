#!/usr/bin/env node
// Локальна форма редакторського підтвердження, без запису до каталогу.
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import {
  readJson, PATHS, loadPreview, loadDecisions, saveDecisions,
  escapeHtml as h, validateDecision
} from './excel-approval-core.mjs';

const HOST = '127.0.0.1', PORT = 4312, BASE = `http://${HOST}:${PORT}`;
const token = randomBytes(32).toString('hex');
const statusText = { matched: 'Знайдено', new: 'Новий кандидат', review: 'Потрібна перевірка', missing: 'Немає даних' };
const style = `:root{color-scheme:dark;font-family:system-ui,sans-serif;background:#11141c;color:#ecf0f8}
*{box-sizing:border-box}body{margin:0}header{background:#1a2030;padding:20px max(18px,calc((100vw - 1100px)/2));border-bottom:1px solid #414756}header h1{margin:0;font-size:1.4rem}main{max-width:1100px;margin:22px auto;padding:0 18px}a{color:#b5c6ff}p{line-height:1.5}section,.box{background:#1c2331;border:1px solid #3a4557;border-radius:9px;padding:18px;margin:14px 0}table{border-collapse:collapse;width:100%}th,td{padding:10px;border-bottom:1px solid #374153;text-align:left;vertical-align:top}tr:hover{background:#242d3a}th{color:#b7c3d7;font-size:.8rem}.muted,small{color:#b0bbcb;font-size:.85rem}.tag{border:1px solid #60728d;border-radius:5px;padding:2px 7px;font-size:.78rem}.good{color:#b1e4c9}.warn{color:#ffe3ab}.bad{color:#fdb4b4}label{display:block;margin:10px 0 5px;font-weight:600}input,select{padding:9px 10px;background:#121823;color:#eff3fa;border:1px solid #546176;border-radius:6px;width:100%;font:inherit}button,.button{border:0;background:#5574c1;color:white;padding:10px 16px;border-radius:6px;cursor:pointer;font:inherit;display:inline-block;text-decoration:none}button:hover{filter:brightness(1.15)}.subtle{background:#3b4c62}nav{display:flex;gap:14px;flex-wrap:wrap;margin:10px 0}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(185px,1fr));gap:10px}.dev{background:#161e2a;border:1px solid #39465a;padding:13px;border-radius:7px;margin:10px 0}.notice{border-left:3px solid #7291d9;padding:10px 14px;background:#25324a}.actions{display:flex;gap:10px;align-items:center;flex-wrap:wrap}.scroll{overflow:auto}.mono{font-family:ui-monospace,monospace;overflow-wrap:anywhere}@media(max-width:650px){td,th{padding:6px;font-size:.83rem}}`;

function send(res, code, body, type = 'text/html; charset=utf-8') {
  res.writeHead(code, {
    'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'none';style-src 'unsafe-inline';form-action 'self';base-uri 'none';frame-ancestors 'none'",
  });
  res.end(body);
}
const frame = (title, body) => `<!doctype html><html lang="uk"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${h(title)} · Імпорт Excel</title><style>${style}</style></head><body><header><h1>Excel — редакторське підтвердження</h1><nav><a href="/">Усі рядки</a><a href="http://127.0.0.1:4311/">Основна адмінпанель</a></nav><small>Дані з Excel не записуються в каталог на цій сторінці</small></header><main>${body}</main></body></html>`;
const option = (value, label, selected) => `<option value="${h(value)}" ${value === selected ? 'selected' : ''}>${h(label)}</option>`;
function listPage(report, decisions) {
  const rows = report.rows;
  const reviewed = rows.filter(r => decisions.rows[String(r.rowNumber)]).length;
  const tr = rows.map(r => {
    const d = decisions.rows[String(r.rowNumber)];
    const status = d?.action === 'skip' ? 'Пропущено' : d?.action === 'create' ? 'Створити гру' : d?.action === 'attach' ? 'Прив’язати розробників' : 'Не переглянуто';
    return `<tr><td>${r.rowNumber}</td><td><a href="/row?n=${r.rowNumber}">${h(r.title || r.originalTitle || '(без назви)')}</a><div class="muted">${h(r.originalTitle || '')}</div></td><td>${h(statusText[r.gameMatch.status] || r.gameMatch.status)}</td><td>${r.developerMatches.map(x => h(x.name)).join('<br>') || '—'}</td><td>${h(status)}</td></tr>`;
  }).join('');
  return frame('Список', `<h2>Переглянуто ${reviewed} із ${rows.length}</h2><p class="notice">Кожен рядок потрібно явно підтвердити або пропустити. Для наявної гри можна лише додати підтверджених розробників — назва, SteamID та інші поля не змінюються.</p><div class="actions"><a class="button" href="/row?n=${rows.find(r => !decisions.rows[String(r.rowNumber)])?.rowNumber ?? rows[0]?.rowNumber ?? ''}">Наступний непереглянутий рядок</a><form method="post" action="/bulk-skip-matched"><input type="hidden" name="token" value="${token}"><button class="subtle" type="submit">Пропустити очевидні наявні записи</button></form></div><p class="muted">Масовий пропуск стосується лише однозначних збігів ігор, де всі розробники також однозначно знайдені, без приміток чи попереджень. Рішення збережені раніше не змінюються.</p><div class="scroll"><table><thead><tr><th>Excel №</th><th>Гра</th><th>Зіставлення</th><th>Розробники</th><th>Рішення</th></tr></thead><tbody>${tr}</tbody></table></div><p class="muted">Рішення: <code>data/review/excel-decisions.json</code>. Після опрацювання запускай перевірку окремою командою з інструкції.</p>`);
}
function rowPage(report, decisions, developers, number) {
  const row = report.rows.find(x => x.rowNumber === number);
  if (!row) return frame('Не знайдено', '<p>Рядок не знайдено. <a href="/">Повернутися до списку</a>.</p>');
  const d = decisions.rows[String(number)] ?? {};
  const choices = Array.isArray(d.developers) ? d.developers : [];
  const canCreate = row.gameMatch.status === 'new' && Boolean(row.title || row.originalTitle);
  const canAttach = row.gameMatch.status === 'matched' && row.gameMatch.candidates.length === 1;
  const actions = [option('', '— Обери дію —', d.action), option('skip', 'Пропустити (нічого не записувати)', d.action), ...(canCreate ? [option('create', 'Створити нову гру', d.action)] : []), ...(canAttach ? [option('attach', 'Додати підтверджених розробників до наявної гри', d.action)] : [])].join('');
  const devForms = row.developerMatches.map((m, i) => {
    const v = choices[i] ?? {};
    const existing = m.status === 'matched' && m.candidates.length === 1;
    const isNew = m.status === 'new';
    const modes = [option('', '— Рішення щодо розробника —', v.mode), option('ignore', 'Не прив’язувати / пропустити', v.mode), ...(existing ? [option('existing', 'Використати існуючого розробника', v.mode)] : []), ...(isNew ? [option('new', 'Створити нового розробника', v.mode)] : [])].join('');
    const candidates = m.candidates.map(c => `<li>${h(c.name)} · <code>${h(c.id)}</code> (${h(c.type)})</li>`).join('');
    return `<div class="dev"><strong>${h(m.name)}</strong> <span class="tag">${h(statusText[m.status] || m.status)}</span><p class="muted">${h(m.reason)}</p>${candidates ? `<ul>${candidates}</ul>` : ''}<label for="mode-${i}">Дія</label><select name="dev.${i}.mode" id="mode-${i}">${modes}</select>${existing ? `<input type="hidden" name="dev.${i}.id" value="${h(m.candidates[0].id)}">` : ''}${isNew ? `<div class="grid"><div><label>Тип нового розробника</label><select name="dev.${i}.type">${['unknown', 'person', 'studio', 'team'].map(t => option(t, { unknown: 'Не встановлено', person: 'Людина', studio: 'Студія', team: 'Команда' }[t], v.type || 'unknown')).join('')}</select></div><div><label>Країна (якщо не з’ясовано — «Не встановлено»)</label><input name="dev.${i}.country" maxlength="150" value="${h(v.country ?? 'Не встановлено')}"></div></div>` : ''}</div>`;
  }).join('');
  const warnings = [...(row.warnings ?? []), ...(row.gameMatch.notes ?? [])];
  return frame(`Excel №${number}`, `<p><a href="/">← Усі рядки</a></p><section><h2>Рядок Excel №${number}: ${h(row.title || row.originalTitle || '(без назви)')}</h2><p>Українська назва: <strong>${h(row.title || '—')}</strong><br>Оригінальна назва: <strong>${h(row.originalTitle || '—')}</strong><br>Steam AppID: <code>${h(row.steamAppId || '—')}</code> · Рік: ${h(row.year || '—')}</p><p><span class="tag">${h(statusText[row.gameMatch.status] || row.gameMatch.status)}</span> ${h(row.gameMatch.reason)}</p>${row.gameMatch.candidates.length ? `<p>Кандидати: ${row.gameMatch.candidates.map(c => `${h(c.title)} (${h(c.id)})`).join(' · ')}</p>` : ''}${warnings.map(w => `<p class="warn">${h(w)}</p>`).join('')}${row.gameMatch.status === 'review' ? '<p class="notice">Неоднозначність треба зняти у вихідних даних або каталозі та повторити перегляд. Створення/прив’язка тут заблоковані.</p>' : ''}</section><form method="post" action="/row/save"><input type="hidden" name="token" value="${token}"><input type="hidden" name="rowNumber" value="${number}">${canAttach ? `<input type="hidden" name="gameId" value="${h(row.gameMatch.candidates[0].id)}">` : ''}<section><h2>Рішення щодо гри</h2><label for="action">Дія</label><select id="action" name="action" required>${actions}</select><p class="muted">Прив'язка додає лише <code>developerIds</code>, не переписує назву чи інші характеристики гри. Пропуск ігнорує усі рішення щодо розробників цього рядка.</p></section><section><h2>Розробники з цього рядка</h2>${devForms || '<p class="muted">У Excel розробників не зазначено.</p>'}</section><button type="submit">Зберегти рішення</button></form>`);
}
async function body(req, max = 65536) {
  let bytes = 0; const parts = [];
  for await (const chunk of req) { bytes += chunk.length; if (bytes > max) throw Error('Занадто великий запит.'); parts.push(chunk); }
  return new URLSearchParams(Buffer.concat(parts).toString('utf8'));
}

function allowedRequest(req) {
  const contentType = String(
    req.headers["content-type"] ?? ""
  )
    .split(";")[0]
    .trim()
    .toLowerCase();

  const origin = req.headers.origin;
  const fetchSite = req.headers["sec-fetch-site"];

  const validContentType =
    contentType === "application/x-www-form-urlencoded";

  const validFetchSite =
    !fetchSite || fetchSite === "same-origin";

  const validOrigin =
    !origin ||
    origin === BASE ||
    (origin === "null" && fetchSite === "same-origin");

  const allowed =
    validContentType &&
    validFetchSite &&
    validOrigin;

  if (!allowed) {
    console.warn("Відхилено запит:", {
      origin: origin ?? "(відсутній)",
      fetchSite: fetchSite ?? "(відсутній)",
      contentType
    });
  }

  return allowed;
}

async function handle(req, res) {
  if (req.headers.host !== `${HOST}:${PORT}`) { send(res, 403, 'Доступ заборонено', 'text/plain; charset=utf-8'); return; }
  const url = new URL(req.url ?? '/', BASE);
  const { report, fingerprint } = await loadPreview();
  const decisions = await loadDecisions(fingerprint);
  if (req.method === 'GET' && url.pathname === '/') { send(res, 200, listPage(report, decisions)); return; }
  if (req.method === 'GET' && url.pathname === '/row') {
    const developers = await readJson(PATHS.developers);
    const n = Number(url.searchParams.get('n'));
    send(res, 200, rowPage(report, decisions, developers, n)); return;
  }
  if (req.method === 'POST' && (url.pathname === '/row/save' || url.pathname === '/bulk-skip-matched')) {
    if (!allowedRequest(req)) { send(res, 403, 'Неприпустимий запит', 'text/plain; charset=utf-8'); return; }
    const form = await body(req);
    if (form.getAll('token').length !== 1 || form.get('token') !== token) { send(res, 403, 'Некоректний захисний токен', 'text/plain; charset=utf-8'); return; }
    if (url.pathname === '/bulk-skip-matched') {
      for (const r of report.rows) {
        if (decisions.rows[String(r.rowNumber)]) continue;
        if (r.gameMatch.status === 'matched' && r.gameMatch.candidates.length === 1 &&
          !r.warnings?.length && !r.gameMatch.notes?.length &&
          r.developerMatches.every(m => m.status === 'matched' && m.candidates.length === 1)) {
          decisions.rows[String(r.rowNumber)] = { action: 'skip', developers: [] };
        }
      }
      await saveDecisions(decisions);
      res.writeHead(303, { Location: '/', 'Cache-Control': 'no-store' }); res.end(); return;
    }
    const n = Number(form.get('rowNumber'));
    const row = report.rows.find(x => x.rowNumber === n);
    if (!row) throw Error('Рядок не знайдено.');
    const action = form.get('action');
    const decision = { action, ...(action === 'attach' ? { gameId: form.get('gameId') } : {}), developers: [] };
    if (action !== 'skip') {
      row.developerMatches.forEach((m, i) => {
        const mode = form.get(`dev.${i}.mode`);
        decision.developers.push(mode === 'existing' ? { mode, id: form.get(`dev.${i}.id`) } : mode === 'new' ? {
          mode, type: form.get(`dev.${i}.type`), country: form.get(`dev.${i}.country`)
        } : { mode });
      });
    }
    validateDecision(row, decision);
    decisions.rows[String(n)] = decision;
    await saveDecisions(decisions);
    const next = report.rows.find(r => !decisions.rows[String(r.rowNumber)]);
    res.writeHead(303, { Location: next ? `/row?n=${next.rowNumber}` : '/', 'Cache-Control': 'no-store' }); res.end(); return;
  }
  send(res, 404, 'Сторінку не знайдено', 'text/plain; charset=utf-8');
}
const server = createServer((req, res) => {
  // В межах однієї панелі послідовно зберігаємо рішення, без гонок файлових записів.
  queue = queue.then(() => handle(req, res)).catch(e => {
    console.error(e);
    if (!res.headersSent) send(res, 400, frame('Помилка', `<section><h2>Помилка</h2><p class="bad">${h(e.message)}</p><p><a href="/">Повернутися до списку</a></p></section>`));
    else res.end();
  });
});
let queue = Promise.resolve();
server.listen(PORT, HOST, () => console.log(`Підтвердження Excel: ${BASE} (тільки локально). Зупинка: Ctrl+C`));
