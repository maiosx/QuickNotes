const $ = id => document.getElementById(id);
const store = chrome.storage.local;
const title = $('title'), body = $('body');
// Each note ("n:id") and folder ("f:id") has its own key, so two open tabs don't overwrite each other.
let db = {}, current = null, folder = null;

const newId = p => p + ':' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const save = key => store.set({ [key]: db[key] });
const list = p => Object.keys(db).filter(k => k.startsWith(p)).sort((a, b) => db[a].made - db[b].made);

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}
function icon(name) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const u = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  u.setAttribute('href', '#' + name);
  s.append(u);
  return s;
}

function item(key, child) {
  const isFolder = key[0] === 'f', data = db[key];
  const name = (isFolder ? data.name : data.title) || 'Untitled';
  const wrap = el('div', 'item' + (child ? ' child' : '') + (key === (current || folder) || (isFolder && key === folder) ? ' on' : ''));
  const row = el('button', 'row');
  row.append(icon(isFolder ? 'folder' : 'note'), el('span', '', name));
  row.onclick = () => {
    if (!isFolder) return open(key);
    // First click selects the folder, a second one folds or unfolds it.
    if (folder === key) data.open = !data.open;
    else { folder = key; data.open = true; }
    current = null;
    save(key); show();
  };
  if (isFolder) {
    row.title = 'Press F2 or right-click to rename';
    row.setAttribute('aria-expanded', !!data.open);
    row.oncontextmenu = e => { e.preventDefault(); rename(key, wrap); };
    row.onkeydown = e => { if (e.key === 'F2') rename(key, wrap); };
  }
  const del = el('button', 'del');
  del.title = 'Delete';
  del.setAttribute('aria-label', 'Delete ' + name);
  del.append(icon('x'));
  del.onclick = () => remove(key, name);
  wrap.append(row, del);
  return wrap;
}

function tree() {
  const nodes = [];
  for (const f of list('f:')) {
    nodes.push(item(f));
    if (db[f].open) for (const n of list('n:')) if (db[n].folder === f) nodes.push(item(n, true));
  }
  for (const n of list('n:')) if (!db[db[n].folder]) nodes.push(item(n));
  $('tree').replaceChildren(...nodes);
}

function crumbs() {
  const note = db[current], f = db[note ? note.folder : folder];
  $('crumbs').textContent = [f && f.name, note && (note.title || 'Untitled')].filter(Boolean).join('  ›  ');
}
const blank = () => body.classList.toggle('blank', !body.textContent && !body.querySelector('li,h1,h2,h3,blockquote'));

function show() {
  const note = db[current];
  $('page').hidden = !note;
  $('empty').hidden = !!note;
  if (note) { title.value = note.title; body.innerHTML = note.html; blank(); }
  tree(); crumbs();
}
function open(key) {
  current = key;
  folder = db[db[key].folder] ? db[key].folder : null;
  store.set({ last: key });
  show();
}

$('addNote').onclick = () => {
  const key = newId('n');
  db[key] = { title: '', html: '', folder, made: Date.now() };
  if (db[folder]) { db[folder].open = true; save(folder); }
  save(key); open(key); title.focus();
};
$('addFolder').onclick = () => {
  const key = newId('f');
  db[key] = { name: 'New folder', open: true, made: Date.now() };
  save(key);
  folder = key; current = null; show();
  rename(key, $('tree').querySelector('.item.on'));
};

function rename(key, wrap) {
  const input = el('input', 'rename');
  input.value = db[key].name;
  input.setAttribute('aria-label', 'Folder name');
  let done = false;
  const finish = keep => {
    if (done) return;
    done = true;
    if (keep && db[key]) { db[key].name = input.value.trim() || db[key].name; save(key); }
    tree(); crumbs();
  };
  input.onblur = () => finish(true);
  input.onkeydown = e => {
    if (e.key === 'Enter') finish(true);
    if (e.key === 'Escape') finish(false);
  };
  wrap.firstChild.replaceWith(input);
  input.focus(); input.select();
}

function remove(key, name) {
  const inside = key[0] === 'f' ? list('n:').filter(n => db[n].folder === key) : [];
  const extra = inside.length ? ` and the ${inside.length} note(s) inside` : '';
  if (!confirm(`Delete “${name}”${extra}? This can’t be undone.`)) return;
  const keys = [key, ...inside];
  keys.forEach(k => delete db[k]);
  store.remove(keys);
  if (!db[current]) current = null;
  if (!db[folder]) folder = null;
  show();
}

function write() {
  if (!db[current]) return;
  Object.assign(db[current], { title: title.value, html: body.innerHTML });
  save(current);
}
title.oninput = () => { write(); tree(); crumbs(); };
title.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); body.focus(); } };

// Markdown shortcuts: type the marker, then a space.
const shortcuts = {
  '#': ['formatBlock', 'h1'], '##': ['formatBlock', 'h2'], '###': ['formatBlock', 'h3'],
  '>': ['formatBlock', 'blockquote'], '-': ['insertUnorderedList'], '*': ['insertUnorderedList'],
  '1.': ['insertOrderedList'], '[]': ['insertUnorderedList']
};
body.onkeydown = e => {
  const sel = getSelection(), node = sel.anchorNode;
  if (e.key === 'Tab') {
    e.preventDefault();
    document.execCommand(e.shiftKey ? 'outdent' : 'indent');
  }
  if (e.key !== ' ' || !sel.isCollapsed || node.nodeType !== 3) return;
  const mark = node.textContent.slice(0, sel.anchorOffset);
  const action = Object.hasOwn(shortcuts, mark) && shortcuts[mark];
  // Only at the very start of a line.
  if (!action || (node.previousSibling && node.previousSibling.nodeName !== 'BR')) return;
  e.preventDefault();
  const range = document.createRange();
  range.setStart(node, 0);
  range.setEnd(node, mark.length);
  sel.removeAllRanges();
  sel.addRange(range);
  document.execCommand('delete');
  document.execCommand(...[action[0], false, action[1]]);
  if (mark === '[]') {
    const at = getSelection().anchorNode;
    (at.nodeType === 3 ? at.parentElement : at).closest('ul')?.classList.add('todo');
  }
  write(); blank();
};
body.oninput = () => { write(); blank(); };
body.onclick = e => {
  const li = e.target.closest('.todo li');
  if (li && e.clientX - li.getBoundingClientRect().left < 24) { li.classList.toggle('done'); write(); }
};
// Plain text only, so pasted web pages can't bring in their markup.
body.onpaste = e => {
  e.preventDefault();
  document.execCommand('insertText', false, e.clipboardData.getData('text/plain'));
};
body.ondrop = e => e.preventDefault();

function theme(mode) {
  document.documentElement.dataset.theme = mode;
  const dark = mode === 'dark';
  $('themeText').textContent = dark ? 'Light mode' : 'Dark mode';
  $('themeIcon').setAttribute('href', dark ? '#sun' : '#moon');
}
$('theme').onclick = () => {
  db.theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  theme(db.theme); save('theme');
};

// Keep other open tabs in step.
chrome.storage.onChanged.addListener(changes => {
  if (document.hasFocus()) return;
  for (const [k, c] of Object.entries(changes)) {
    if (c.newValue === undefined) delete db[k]; else db[k] = c.newValue;
  }
  if (!db[current]) current = null;
  if (!db[folder]) folder = null;
  if (db.theme) theme(db.theme);
  show();
});

store.get(null).then(data => {
  db = data;
  theme(db.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
  if (db[db.last]) open(db.last); else show();
});
