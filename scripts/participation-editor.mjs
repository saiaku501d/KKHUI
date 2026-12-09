import { readFile, writeFile, mkdir, copyFile, rename, rm, appendFile } from "node:fs/promises";
import { createHash, randomUUID, randomBytes } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { validateParticipation } from "./participation-validation.mjs";
import { parseCustomRoles, roleGroups, rolesText, typicalRoles } from "./participation-roles.mjs";

const run = promisify(execFile);
const root = fileURLToPath(new URL("../", import.meta.url));
const at = (p) => join(root, p);
const dataPath = at("src/data/participation.json");
const gamesPath = at("src/data/games.json");
const developersPath = at("src/data/developers.json");
const validatorPath = at("scripts/validate-data.mjs");
const backupDir = at("data/backups/manual");
const auditPath = at("data/review/participation-edits.jsonl");

const hash = (value) => createHash("sha256").update(value).digest("hex");
const esc = (value) => String(value ?? "").replace(/[&<>"']/g, char => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[char]);
function problem(message, status = 422) {
  const error = new Error(message);
  error.status = status;
  return error;
}

async function loadState() {
  const [raw, gamesRaw, developersRaw] = await Promise.all([
    readFile(dataPath, "utf8"), readFile(gamesPath, "utf8"), readFile(developersPath, "utf8"),
  ]);
  const data = JSON.parse(raw);
  const games = JSON.parse(gamesRaw);
  const developers = JSON.parse(developersRaw);
  if (!Array.isArray(games) || !Array.isArray(developers)) {
    throw problem("Некоректний games.json або developers.json", 500);
  }
  return {
    data, games, developers,
    version: hash(JSON.stringify([raw, gamesRaw, developersRaw])),
    dataHash: hash(raw),
  };
}

function selectOptions(items, idKey = "id", labelKey = "name") {
  return items.map(item => `<option value="${esc(item[idKey])}">${esc(item[labelKey])} (${esc(item[idKey])})</option>`).join("");
}
const styles = `
:root{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;color-scheme:dark;background:#0e1119;color:#eff2f8}
*{box-sizing:border-box}body{margin:0}a{color:#aabcf8}header{background:#151a24;padding:22px 25px;border-bottom:1px solid #303948}
header nav{display:flex;gap:14px;flex-wrap:wrap}header h1{font-size:1.5rem;margin:0 0 12px}
main{max-width:1170px;margin:25px auto;padding:0 20px}h2{font-size:1.18rem;margin:0 0 12px}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:18px}.card{background:#1b202b;border:1px solid #303948;border-radius:10px;padding:22px;margin-bottom:16px}
label{display:block;margin:12px 0 6px;font-weight:600;font-size:.9rem}input,select{width:100%;padding:10px;background:#101722;border:1px solid #485162;border-radius:7px;color:#eff2f8;font:inherit}
button{border:0;background:#566fb9;border-radius:7px;color:#fff;padding:10px 14px;cursor:pointer;margin-top:15px;font:inherit}
button:hover{filter:brightness(1.1)}button.delete{background:#793f4c;margin:0}
.list{list-style:none;margin:0;padding:0}.list li{padding:13px 0;border-top:1px solid #303948}
small,.note{color:#afbdd0;line-height:1.5}small{display:block;font-size:.8rem;margin-top:5px}.note{background:#232d40;border-left:3px solid #6279bd;padding:11px;margin-bottom:15px}
.actions{display:flex;gap:14px;align-items:center;justify-content:space-between;flex-wrap:wrap}.actions form{margin:0}
.notice{background:#28364c;border:1px solid #566e9c;border-radius:8px;padding:12px;margin-bottom:15px}
fieldset.roles{border:1px solid #303948;border-radius:8px;margin:12px 0 0;padding:8px 12px 12px}fieldset.roles legend{font-weight:600;font-size:.9rem;padding:0 4px}
.role-group{margin-top:8px}.role-group strong{display:block;font-size:.78rem;color:#afbdd0;margin-bottom:4px}
.role-group label{display:inline-flex;align-items:center;gap:5px;margin:0 12px 5px 0;font-weight:400;font-size:.86rem}.role-group input,.check input{width:auto}
.check{display:flex;align-items:center;gap:8px;font-weight:400}
details.edit{margin-top:6px}details.edit summary{cursor:pointer;color:#aabcf8;font-size:.85rem}details.edit form{margin-top:6px}
.list li.actions{align-items:flex-start}.list li>div{flex:1;min-width:0}
@media(max-width:800px){.grid{grid-template-columns:1fr}main{padding:0 12px}.card{padding:15px}}
details.group{border:1px solid #303948;border-radius:8px;margin:0 0 8px;padding:0 12px}details.group>summary{cursor:pointer;padding:10px 0}
details.group>summary span{color:#afbdd0;font-weight:400}details.group[open]>summary{border-bottom:1px solid #303948}
`;

/** Typical roles as grouped check boxes, a field for roles outside the list, a note and, optionally, «former». */
function rolePicker({former = true, record} = {}) {
  const chosen = new Set(record?.roles ?? []);
  const groups = Object.entries(roleGroups).map(([group, title]) => {
    const roles = Object.entries(typicalRoles).filter(([, role]) => role.group === group);
    return `<div class="role-group"><strong>${esc(title)}</strong>${roles.map(([key, role]) =>
      `<label><input type="checkbox" name="roles" value="${esc(key)}"${chosen.has(key) ? " checked" : ""}>${esc(role.label)}</label>`).join("")}</div>`;
  }).join("");
  const custom = (record?.roles ?? []).filter(role => !Object.hasOwn(typicalRoles, role)).join(", ");
  return `<fieldset class="roles"><legend>Ролі</legend>${groups}
    <label>Інші ролі (через кому, якщо немає в списку)</label><input name="customRoles" maxlength="300" value="${esc(custom)}" placeholder="Наприклад: Режисура катсцен">
    <label>Примітка (необов'язково)</label><input name="note" maxlength="200" value="${esc(record?.note ?? "")}" placeholder="Наприклад: дизайн Аделіни; сцени душу й темного провулку">
    ${former ? `<label class="check"><input type="checkbox" name="former" value="1"${record?.former ? " checked" : ""}> Колишній учасник команди</label>` : ""}</fieldset>`;
}

/** The person fields of a record without a page; «Не встановлено» and the like mean no country. */
function personFields(person = {}) {
  return `<label>Ім'я або псевдонім</label><input name="name" maxlength="120" required value="${esc(person.name ?? "")}">
    <label>Країна (необов'язково)</label><input name="country" maxlength="80" list="participation-countries" value="${esc(person.country ?? "")}">
    <label>Посилання на людину (необов'язково)</label><input name="url" type="url" maxlength="1800" value="${esc(person.url ?? "")}">`;
}

/** «Змінити» under a record: the same fields, filled in; the game, team and person link stay as they are. */
function editForm(csrfToken, version, record, collection) {
  return `<details class="edit"><summary>Змінити</summary>
    <form method="post" action="/participation/save">${hidden(csrfToken, version, record.id)}
    <input type="hidden" name="action" value="update"><input type="hidden" name="collection" value="${collection}">
    ${record.person ? personFields(record.person) : ""}
    ${rolePicker({record})}
    <label>Джерело (URL, необов'язково)</label><input name="sourceUrl" type="url" maxlength="1800" value="${esc(record.sourceUrl ?? "")}">
    <button type="submit">Зберегти зміни</button></form></details>`;
}

function readPerson(form) {
  const country = one(form, "country");
  return {
    name: one(form, "name"),
    country: !country || /^(не встановлено|невідомо|—|-)$/i.test(country) ? null : country,
    url: optionalUrl(form, "url", "Посилання на людину"),
  };
}

/** Roles of a form: ticked typical roles first, then the ones written by hand, each once. */
function readRoles(form) {
  const roles = [...new Set([...form.getAll("roles").map(String), ...parseCustomRoles(one(form, "customRoles"))])];
  if (!roles.length) throw problem("Обери хоча б одну роль або впиши свою.");
  if (roles.some(role => role.length > 60)) throw problem("Назва ролі має бути не довшою за 60 символів.");
  const note = one(form, "note");
  return {roles, ...(note ? {note} : {}), ...(form.get("former") ? {former: true} : {})};
}

function hidden(csrfToken, version, id = "") {
  return `<input type="hidden" name="token" value="${esc(csrfToken)}">
  <input type="hidden" name="version" value="${esc(version)}">
  ${id ? `<input type="hidden" name="id" value="${esc(id)}">` : ""}`;
}

/**
 * Records grouped by team (memberships) or by game (credits): a folded group per team or game, by name, with how many
 * it holds; inside, current people first, then former ones, each by name.
 */
function groups(records, keyOf, nameOf, personOf, formerOf, row) {
  if (!records.length) return '<ul class="list"><li>Записів немає.</li></ul>';
  const byKey = new Map();
  for (const record of records) byKey.set(keyOf(record), [...(byKey.get(keyOf(record)) ?? []), record]);
  return [...byKey].sort(([a], [b]) => nameOf(a).localeCompare(nameOf(b), "uk")).map(([key, items]) => {
    const sorted = items.toSorted((a, b) => Number(Boolean(formerOf(a))) - Number(Boolean(formerOf(b))) || personOf(a).localeCompare(personOf(b), "uk"));
    return `<details class="group"><summary><strong>${esc(nameOf(key))}</strong> <span>(${items.length})</span></summary><ul class="list">${sorted.map(row).join("")}</ul></details>`;
  }).join("");
}

export async function renderParticipationEditor(csrfToken, notice = "") {
  const state = await loadState();
  const { data, games, developers, version } = state;
  const people = developers.filter(d => d.type === "person");
  const organizations = developers.filter(d => ["studio", "team"].includes(d.type));
  const names = new Map(developers.map(d => [d.id, d.name]));
  const gameNames = new Map(games.map(g => [g.id, g.title || g.originalTitle || g.id]));
  const gameChoices = games.map(g => `<option value="${esc(g.id)}">${esc(g.title || g.originalTitle || g.id)} (${esc(g.id)})</option>`).join("");
  const noticeText = ({ membership: "Зв'язок учасника з командою збережено.", credit: "Внесок у гру збережено.", inlinePerson: "Учасника без сторінки додано.", updated: "Зміни збережено.", deleted: "Запис видалено.", unchanged: "Дані не змінено." })[notice];
  const countries = [...new Set(developers.map(d => d.country?.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, "uk"));
  const personName = c => c.person ? `${c.person.name} (без сторінки${c.person.country ? `, ${c.person.country}` : ""})` : (names.get(c.personId) ?? c.personId);
  const creditName = personName;

  return `<!doctype html><html lang="uk"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Зв'язки учасників · Локальна панель</title><style>${styles}</style></head><body>
  <header><h1>Зв'язки розробників та участь в іграх</h1><nav>
  <a href="/">Черга</a><a href="/game-editor">Ігри</a><a href="/developer-editor">Розробники</a><a href="/participation">Зв'язки</a>
  </nav></header><main>
  ${noticeText ? `<div class="notice">${esc(noticeText)}</div>` : ""}
  <p class="note"><strong>Два різні факти:</strong> людина належить до команди; людина брала участь у створенні конкретної гри. Перше не підтверджує другого. Додавай лише публічно відомі професійні псевдоніми й перевірені внески.</p>
  <div class="grid"><section class="card"><h2>1. Людина ↔ команда або студія</h2>
    <form method="post" action="/participation/save">
    ${hidden(csrfToken, version)}<input type="hidden" name="action" value="addMembership">
    <label>Людина</label><select name="personId" required><option value="">— Обери —</option>${selectOptions(people)}</select>
    <label>Команда або студія</label><select name="organizationId" required><option value="">— Обери —</option>${selectOptions(organizations)}</select>
    ${rolePicker()}
    <label>Джерело (URL, необов'язково)</label><input name="sourceUrl" type="url" maxlength="1800" placeholder="https://...">
    <button type="submit">Додати членство</button></form>
    <small>Якщо людина працює самостійно, окрему студію створювати не потрібно.</small>
  </section><section class="card"><h2>2. Внесок конкретної людини в гру</h2>
    <form method="post" action="/participation/save">
    ${hidden(csrfToken, version)}<input type="hidden" name="action" value="addCredit">
    <label>Гра</label><select name="gameId" required><option value="">— Обери —</option>${gameChoices}</select>
    <label>Людина</label><select name="personId" required><option value="">— Обери —</option>${selectOptions(people)}</select>
    <label>У складі якої команди (необов'язково)</label><select name="organizationId"><option value="">Без прив'язки до команди</option>${selectOptions(organizations)}</select>
    <small>Якщо вибрана команда, членство цієї людини в ній повинно бути вже додане.</small>
    ${rolePicker()}
    <label>Джерело (URL, необов'язково)</label><input name="sourceUrl" type="url" maxlength="1800" placeholder="https://...">
    <button type="submit">Додати внесок</button></form>
  </section></div>
  <section class="card"><h2>3. Учасник без сторінки</h2>
    <p class="note">Для людей без власної сторінки: фрилансерів, запрошених художників, учасників зі списку команди. Вони показуються блоком «Інші учасники» на сторінці студії, а з внеском у гру — ще й в учасниках гри; у списку розробників їх немає. Один запис — одна людина. Ім'я пиши однаково в членстві та внесках: тоді на сторінці студії це один рядок.</p>
    <form method="post" action="/participation/save">
    ${hidden(csrfToken, version)}<input type="hidden" name="action" value="addInlinePerson">
    <fieldset class="roles"><legend>Що відомо</legend>
      <label class="check"><input type="radio" name="kind" value="member" checked> Учасник команди або студії — без конкретної гри</label>
      <label class="check"><input type="radio" name="kind" value="credit"> Внесок у конкретну гру</label>
    </fieldset>
    <div class="grid">
      <div><label>Команда або студія (для учасника — обов'язково)</label><select name="organizationId"><option value="">— Без команди (лише для внеску) —</option>${selectOptions(organizations)}</select></div>
      <div><label>Гра (лише для внеску)</label><select name="gameId"><option value="">— Обери —</option>${gameChoices}</select></div>
      <div><label>Ім'я або псевдонім</label><input name="name" maxlength="120" required></div>
      <div><label>Країна (необов'язково)</label><input name="country" maxlength="80" list="participation-countries" placeholder="Україна, Польща…"></div>
      <div><label>Посилання на людину (необов'язково)</label><input name="url" type="url" maxlength="1800" placeholder="Портфоліо, ArtStation, соцмережа…"></div>
    </div>
    ${rolePicker()}
    <label>Джерело (URL, необов'язково)</label><input name="sourceUrl" type="url" maxlength="1800" placeholder="Список команди, титри, допис…">
    <datalist id="participation-countries">${countries.map(country => `<option value="${esc(country)}">`).join("")}</datalist>
    <button type="submit">Додати учасника</button></form>
  </section>
  <div class="grid"><section class="card"><h2>Членства за командами (${data.memberships.length})</h2>
  ${groups(data.memberships, m => m.organizationId, id => names.get(id) ?? id, m => personName(m), m => m.former,
    m => `<li class="actions"><div><strong>${esc(personName(m))}</strong><br><small>${esc(rolesText(m))} ${m.sourceUrl ? `· <a href="${esc(m.sourceUrl)}" target="_blank" rel="noopener noreferrer">Джерело</a>` : ""}</small>${editForm(csrfToken, version, m, "memberships")}</div>
    <form method="post" action="/participation/save">${hidden(csrfToken, version, m.id)}<input type="hidden" name="action" value="deleteMembership"><button class="delete" type="submit">Видалити</button></form></li>`)}
  </section><section class="card"><h2>Внески за іграми (${data.credits.length})</h2>
  ${groups(data.credits, c => c.gameId, id => gameNames.get(id) ?? id, c => creditName(c), c => c.former,
    c => `<li class="actions"><div><strong>${esc(creditName(c))}</strong><br>
    <small>${esc(rolesText(c))}${c.organizationId ? ` · у складі ${esc(names.get(c.organizationId) ?? c.organizationId)}` : ""} ${c.sourceUrl ? `· <a href="${esc(c.sourceUrl)}" target="_blank" rel="noopener noreferrer">Джерело</a>` : ""}</small>${editForm(csrfToken, version, c, "credits")}</div>
    <form method="post" action="/participation/save">${hidden(csrfToken, version, c.id)}<input type="hidden" name="action" value="deleteCredit"><button class="delete" type="submit">Видалити</button></form></li>`)}
  </section></div>
  </main></body></html>`;
}

function one(form, key) {
  const values = form.getAll(key);
  if (values.length !== 1) throw problem(`Очікується одне поле ${key}`);
  return String(values[0]).trim();
}
function optionalUrl(form, key, label) {
  const url = one(form, key);
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (!["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password) throw new Error();
  } catch {
    throw problem(`${label} повинно бути коректним HTTP(S) URL`);
  }
  return url;
}
const urlOrNull = form => optionalUrl(form, "sourceUrl", "Джерело");

export async function saveParticipationFromForm(form) {
  const action = one(form, "action");
  const version = one(form, "version");
  const current = await loadState();
  if (version !== current.version) {
    throw problem("Ігри, розробники або зв'язки змінилися після відкриття форми. Онови сторінку.", 409);
  }
  const next = structuredClone(current.data);
  let notice;
  let affectedId;
  if (action === "addMembership") {
    const personId = one(form, "personId");
    const organizationId = one(form, "organizationId");
    const roles = readRoles(form);
    const sourceUrl = urlOrNull(form);
    affectedId = `mbr-${randomUUID()}`;
    next.memberships.push({ id: affectedId, personId, organizationId, ...roles, sourceUrl });
    notice = "membership";
  } else if (action === "addCredit") {
    const gameId = one(form, "gameId");
    const personId = one(form, "personId");
    const organizationId = one(form, "organizationId") || null;
    const roles = readRoles(form);
    const sourceUrl = urlOrNull(form);
    affectedId = `credit-${randomUUID()}`;
    next.credits.push({ id: affectedId, gameId, personId, organizationId, ...roles, sourceUrl });
    notice = "credit";
  } else if (action === "addInlinePerson") {
    const kind = one(form, "kind");
    const gameId = one(form, "gameId");
    const organizationId = one(form, "organizationId") || null;
    const roles = readRoles(form);
    const sourceUrl = urlOrNull(form);
    const person = readPerson(form);
    if (kind === "member") {
      // Known only from the team's list: no game is claimed.
      if (!organizationId) throw problem("Для учасника команди обери команду або студію.");
      affectedId = `mbr-${randomUUID()}`;
      next.memberships.push({ id: affectedId, person, organizationId, ...roles, sourceUrl });
    } else if (kind === "credit") {
      if (!gameId) throw problem("Для внеску обери гру.");
      affectedId = `credit-${randomUUID()}`;
      next.credits.push({ id: affectedId, gameId, person, organizationId, ...roles, sourceUrl });
    } else {
      throw problem("Обери, що відомо про учасника.");
    }
    notice = "inlinePerson";
  } else if (action === "update") {
    affectedId = one(form, "id");
    const collection = one(form, "collection");
    if (!["memberships", "credits"].includes(collection)) throw problem("Невідомий тип запису", 400);
    const index = next[collection].findIndex(item => item.id === affectedId);
    if (index === -1) throw problem("Запис для зміни не знайдено", 404);
    const current = next[collection][index];
    // Keys in a stable order; roles, note and «former» are replaced as a whole.
    const { roles: _roles, note: _note, former: _former, sourceUrl: _source, ...kept } = current;
    const roles = readRoles(form);
    const updated = { ...kept, ...(current.person ? { person: readPerson(form) } : {}), ...roles, sourceUrl: urlOrNull(form) };
    if (JSON.stringify(updated) === JSON.stringify(current)) return { notice: "unchanged" };
    next[collection][index] = updated;
    notice = "updated";
  } else if (action === "deleteMembership" || action === "deleteCredit") {
    affectedId = one(form, "id");
    const key = action === "deleteMembership" ? "memberships" : "credits";
    const before = next[key].length;
    next[key] = next[key].filter(item => item.id !== affectedId);
    if (next[key].length === before) throw problem("Запис для видалення не знайдено", 404);
    notice = "deleted";
  } else {
    throw problem("Невідома дія редактора", 400);
  }

  const errors = validateParticipation(next, current.developers, current.games);
  if (errors.length) throw problem(errors.join("\n"));
  const now = new Date().toISOString();
  const nonce = randomBytes(6).toString("hex");
  const temporary = `${dataPath}.${process.pid}-${nonce}.tmp`;
  const backup = join(backupDir, `participation-${now.replace(/[:.]/g, "-")}-${nonce}.json`);
  try {
    await writeFile(temporary, JSON.stringify(next, null, 2) + "\n", { encoding: "utf8", flag: "wx" });
    try {
      await run(process.execPath, [validatorPath], {
        cwd: root, env: { ...process.env, PARTICIPATION_JSON_PATH: temporary },
        windowsHide: true, timeout: 30000, maxBuffer: 2 * 1024 * 1024,
      });
    } catch (error) {
      throw problem(`Повна перевірка каталогу не пройдена:\n${String(error.stderr || error.stdout || error.message).trim()}`);
    }
    const changed = await loadState();
    if (changed.version !== current.version) {
      throw problem("Дані змінилися під час перевірки. Збереження скасовано.", 409);
    }
    await mkdir(backupDir, { recursive: true });
    await copyFile(dataPath, backup);
    if ((await loadState()).version !== current.version) {
      throw problem("Дані змінилися під час резервного копіювання. Збереження скасовано.", 409);
    }
    await rename(temporary, dataPath);
  } finally {
    await rm(temporary, { force: true });
  }
  try {
    await mkdir(dirname(auditPath), { recursive: true });
    await appendFile(auditPath, JSON.stringify({ action, affectedId, editedAt: now, backup: backup.replace(root, "").replaceAll("\\", "/") }) + "\n", "utf8");
  } catch (error) {
    throw problem(`Зв'язок уже збережено, але запис у журналі не вдався: ${error.message}`, 500);
  }
  return { notice };
}
