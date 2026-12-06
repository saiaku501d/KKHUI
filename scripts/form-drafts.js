// Чернетки локальної адмінпанелі. Жодних мережевих запитів і сторонніх залежностей.
// Дані залишаються у localStorage цього браузера й не потрапляють до публічного каталогу.
(() => {
  const submitted = document.querySelector('[data-submitted-draft]')?.dataset.submittedDraft;
  if (submitted) {
    try { localStorage.removeItem(`ukrainian-games-admin:draft:1:${submitted}`); }
    catch { /* Local storage may be disabled. */ }
    return;
  }
  const form = document.querySelector([
    'form[action="/developer-editor/save"]',
    'form[action="/developer-editor/create"]',
    'form[action="/game-editor/save"]',
    'form[action="/game-editor/create"]',
  ].join(','));
  if (!form) return;

  const action = form.getAttribute('action');
  const editing = action.endsWith('/save');
  const id = editing ? form.elements.namedItem('id')?.value : 'new';
  if (!id) return;

  const key = `ukrainian-games-admin:draft:1:${action}:${id}`;
  const createKey = `ukrainian-games-admin:draft:1:${action.replace(/\/save$/, '/create')}:new`;
  const search = new URLSearchParams(location.search);
  const result = search.get('notice');
  const SKIP = new Set(['token', 'version', 'developerVersion', 'recordVersion', 'id']);
  let storageEnabled = true;
  let dirty = false;
  let timer;

  function getItem(storageKey) {
    try { return localStorage.getItem(storageKey); }
    catch { storageEnabled = false; return null; }
  }
  function setItem(storageKey, value) {
    try { localStorage.setItem(storageKey, value); }
    catch { storageEnabled = false; }
  }
  function removeItem(storageKey) {
    try { localStorage.removeItem(storageKey); }
    catch { storageEnabled = false; }
  }
  function allFields() {
    return [...form.querySelectorAll('input[name], select[name], textarea[name]')]
      .filter(element => !SKIP.has(element.name) &&
        !['button', 'submit', 'password', 'file'].includes(element.type))
      .map(element => ({
        name: element.name,
        value: element.value,
        ...(element.type === 'checkbox' || element.type === 'radio'
          ? { checked: element.checked } : {}),
      }));
  }
  function persist() {
    clearTimeout(timer);
    if (!storageEnabled || !dirty) return;
    const draft = {
      schema: 1,
      action,
      id,
      recordVersion: form.elements.namedItem('recordVersion')?.value ?? null,
      savedAt: new Date().toISOString(),
      fields: allFields(),
    };
    const content = JSON.stringify(draft);
    if (content.length <= 250000) setItem(key, content);
  }
  function schedule() {
    dirty = true;
    clearTimeout(timer);
    timer = setTimeout(persist, 250);
  }
  function note(text, extra) {
    const panel = document.createElement('section');
    panel.style.cssText = 'padding:14px;margin:14px 0;background:#293649;border:1px solid #7082a5;border-radius:8px';
    const p = document.createElement('p');
    p.textContent = text;
    p.style.margin = '0 0 10px';
    panel.append(p);
    if (extra) extra(panel);
    form.before(panel);
    return panel;
  }
  function button(label, fn) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.style.cssText = 'margin:0 8px 8px 0';
    b.addEventListener('click', fn);
    return b;
  }

  // Після успішного POST браузер переходить на сторінку редагування.
  // Тільки тоді очищаємо чернетку; при помилці POST вона залишається.
  if (editing && ['saved', 'unchanged', 'created'].includes(result)) {
    removeItem(key);
    if (result === 'created') removeItem(createKey);
  }

  function rebuildRows(fields) {
    const definitions = [
      {prefix:'links', container:'dev-links-list', template:'dev-link-template'},
      {prefix:'aliases', container:'dev-aliases-list', template:'dev-alias-template'},
      {prefix:'links', container:'links-list', template:'link-template'},
      {prefix:'regional', container:'regions-list', template:'region-template'},
      {prefix:'sourceDescriptions', container:'source-descriptions-list', template:'source-description-template'},
    ];
    for (const def of definitions) {
      const list = document.getElementById(def.container);
      const template = document.getElementById(def.template);
      if (!list || !template) continue;
      const indices = new Set();
      const prefix = def.prefix.replaceAll('.', '\\.');
      const pattern = new RegExp(`^${prefix}\\[(\\d+)\\]\\.`);
      for (const field of fields) {
        const m = pattern.exec(field.name);
        if (m && Number.isSafeInteger(Number(m[1]))) indices.add(Number(m[1]));
      }
      list.replaceChildren();
      for (const index of [...indices].sort((a, b) => a - b)) {
        const container = document.createElement('div');
        container.innerHTML = template.innerHTML
          .replaceAll('__INDEX__', String(index))
          .replaceAll('__NEW_LINK_ID__', `link-${crypto.randomUUID()}`);
        if (container.firstElementChild) list.append(container.firstElementChild);
      }
    }
  }

  function restore(draft) {
    if (!Array.isArray(draft.fields)) return;
    rebuildRows(draft.fields);
    const regionalSelections = [];
    const values = new Map();
    for (const field of draft.fields) {
      if (SKIP.has(field.name)) continue;
      const k = field.checked === undefined ? field.name : `${field.name}\0${field.value}`;
      values.set(k, field);
    }
    for (const element of form.querySelectorAll('input[name], select[name], textarea[name]')) {
      if (SKIP.has(element.name)) continue;
      const checkbox = element.type === 'checkbox' || element.type === 'radio';
      const k = checkbox ? `${element.name}\0${element.value}` : element.name;
      const value = values.get(k);
      if (checkbox) element.checked = value?.checked === true;
      else if (value) {
        if (/^regional\[\d+\]\.linkId$/.test(element.name)) {
          regionalSelections.push([element, value.value]);
        } else element.value = value.value;
      }
    }
    // Після відновлення посилань перебудовуємо випадаючі списки.
    document.dispatchEvent(new Event('admin:draft-rows-restored'));
    for (const [element, value] of regionalSelections) element.value = value;
    dirty = true;
    persist();
  }

  const raw = getItem(key);
  if (raw) {
    let saved;
    try { saved = JSON.parse(raw); } catch { removeItem(key); }
    if (saved?.schema === 1 && saved.action === action && saved.id === id && Array.isArray(saved.fields)) {
      const recordVersion = form.elements.namedItem('recordVersion')?.value ?? null;
      const changedRecord = editing && recordVersion !== saved.recordVersion;
      if (changedRecord) {
        note('Є збережена чернетка, але саме цей запис уже змінився. Автоматичне відновлення заблоковано, щоб не перезаписати нові дані.', panel => {
          const details = document.createElement('details');
          const summary = document.createElement('summary');
          summary.textContent = 'Показати поля старої чернетки для ручного перенесення';
          const area = document.createElement('textarea');
          area.readOnly = true;
          area.style.cssText = 'width:100%;height:190px;margin-top:10px';
          area.value = JSON.stringify(saved.fields, null, 2);
          details.append(summary, area);
          panel.append(details);
          panel.append(button('Видалити стару чернетку', () => { removeItem(key); panel.remove(); }));
        });
      } else {
        note(`Знайдено чернетку від ${new Date(saved.savedAt).toLocaleString('uk-UA')}. Можна відновити поля без повторного введення.`, panel => {
          panel.append(button('Відновити чернетку', () => { restore(saved); panel.remove(); }));
          panel.append(button('Видалити чернетку', () => { removeItem(key); panel.remove(); }));
        });
      }
    }
  }

  if (!storageEnabled) note('Збереження чернетки браузером недоступне. Не закривай форму без збереження.');
  form.addEventListener('input', schedule);
  form.addEventListener('change', schedule);
  form.addEventListener('submit', () => { dirty = true; persist(); });
  document.addEventListener('click', event => {
    if (event.target.closest('#dev-add-link, #dev-add-alias, [data-dev-remove], [data-dev-alias-remove], #add-link, #add-region, [data-remove-row]')) {
      setTimeout(schedule, 0);
    }
  });
  window.addEventListener('pagehide', persist);
})();
