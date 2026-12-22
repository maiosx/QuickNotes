const $ = id => document.getElementById(id);
const store = chrome.storage.local;
const title = $('title'), body = $('body');
// Each note ("n:id") and folder ("f:id") has its own key, so two open tabs don't overwrite each other.
let db = {}, current = null, folder = null;
let picked = new Set(), anchor = null;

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
  const wrap = el('div', 'item' + (child ? ' child' : '') + ((picked.size ? picked.has(key) : key === (current || folder) || (isFolder && key === folder)) ? ' on' : ''));
  wrap.dataset.key = key;
  const row = el('button', 'row');
  if (!isFolder) row.setAttribute('aria-pressed', picked.has(key));
  row.append(icon(isFolder ? 'folder' : 'note'), el('span', '', name));
  row.onclick = e => {
    if (!isFolder && (e.shiftKey || e.ctrlKey || e.metaKey)) return pick(key, e.shiftKey);
    picked.clear();
    if (!isFolder) { anchor = key; return open(key); }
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

function visible() {
  const keys = [];
  for (const f of list('f:')) {
    keys.push(f);
    if (db[f].open) keys.push(...list('n:').filter(n => db[n].folder === f));
  }
  keys.push(...list('n:').filter(n => !db[db[n].folder]));
  return keys;
}
function tree() {
  const keys = visible();
  picked = new Set(keys.filter(k => picked.has(k)));
  $('tree').replaceChildren(...keys.map(k => item(k, k[0] === 'n' && !!db[db[k].folder])));
  bulk();
}

// Shift selects the range from the last clicked note; Ctrl or Cmd toggles one.
function pick(key, range) {
  const notes = visible().filter(k => k[0] === 'n');
  const from = notes.includes(anchor) ? anchor : notes.includes(current) ? current : key;
  if (range) {
    const [a, b] = [notes.indexOf(from), notes.indexOf(key)].sort((x, y) => x - y);
    anchor = from;
    picked = new Set(notes.slice(a, b + 1));
  } else {
    if (!picked.size && notes.includes(current)) picked.add(current);
    picked.has(key) ? picked.delete(key) : picked.add(key);
    anchor = key;
  }
  tree();
  $('tree').querySelector(`[data-key="${key}"] .row`)?.focus();
}

const targets = () => picked.size ? [...picked] : db[current] ? [current] : [];
function bulk() {
  const n = targets().length;
  $('bulk').hidden = !n;
  $('count').hidden = $('bulkCancel').hidden = !picked.size;
  if (!n) return;
  $('count').textContent = `${picked.size} ${picked.size === 1 ? 'note' : 'notes'} selected`;
  $('move').replaceChildren(
    new Option('Move to…', ''),
    ...list('f:').map(f => new Option(db[f].name, f)),
    new Option('No folder', 'none'),
    new Option('New folder…', 'new'));
}
$('move').onchange = () => {
  let target = $('move').value;
  const keys = targets(), changes = {}, isNew = target === 'new';
  if (isNew) {
    target = newId('f');
    db[target] = { name: 'New folder', open: true, made: Date.now() };
  }
  if (target === 'none') target = null;
  for (const k of keys) { db[k].folder = target; changes[k] = db[k]; }
  if (target) { db[target].open = true; changes[target] = db[target]; }
  store.set(changes);
  if (keys.includes(current)) folder = target;
  picked.clear();
  tree(); crumbs();
  if (isNew) rename(target, $('tree').querySelector(`[data-key="${target}"]`));
};
function removePicked() {
  const keys = targets();
  if (!confirm(`Delete ${keys.length} ${keys.length === 1 ? 'note' : 'notes'}? This can’t be undone.`)) return;
  keys.forEach(k => delete db[k]);
  store.remove(keys);
  if (!db[current]) current = null;
  picked.clear();
  show();
}
$('bulkDelete').onclick = removePicked;
$('bulkCancel').onclick = () => { picked.clear(); tree(); };
document.addEventListener('keydown', e => {
  if (!picked.size || !e.target.closest('aside') || e.target.matches('select, input')) return;
  if (e.key === 'Escape') { picked.clear(); tree(); }
  if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); removePicked(); }
});

function crumbs() {
  const note = db[current], f = db[note ? note.folder : folder];
  $('crumbs').textContent = [f && f.name, note && (note.title || 'Untitled')].filter(Boolean).join('  ›  ');
}
const blank = () => body.classList.toggle('blank', !body.textContent && !body.querySelector('li,h1,h2,h3,blockquote'));

function rail(on) {
  document.querySelector('aside').classList.toggle('rail', on);
  const label = on ? 'Show sidebar' : 'Hide sidebar';
  $('toggle').title = label;
  $('toggle').setAttribute('aria-label', label);
  $('toggle').setAttribute('aria-expanded', !on);
}
function setRail(on) { db.rail = on; rail(on); save('rail'); }
$('toggle').onclick = () => setRail(!db.rail);

function show() {
  rail(!!db.rail);
  const note = db[current];
  $('page').hidden = !note;
  $('empty').hidden = !!note;
  if (note) { title.value = note.title; body.innerHTML = note.html; linkify(false); blank(); }
  tree(); crumbs();
}
function open(key) {
  current = key;
  folder = db[db[key].folder] ? db[key].folder : null;
  store.set({ last: key });
  show();
}

$('addNote').onclick = () => {
  picked.clear();
  const key = newId('n');
  db[key] = { title: '', html: '', folder, made: Date.now() };
  if (db[folder]) { db[folder].open = true; save(folder); }
  save(key); open(key); title.focus();
};
$('addFolder').onclick = () => {
  if (db.rail) setRail(false);
  picked.clear();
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

// Links: web addresses starting with http://, https:// or www.
const URL_PART = String.raw`(?:https?://|www\.)(?:\([^\s<>"()]*\)|[^\s<>"()])*(?:\([^\s<>"()]*\)|[^\s<>"().,;:!?'\]}])`;
const urlIn = new RegExp(String.raw`\b` + URL_PART, 'i'), urlOnly = new RegExp('^' + URL_PART + '$', 'i');
const toHref = text => /^www\./i.test(text) ? 'https://' + text : text;
const isText = n => n?.nodeType === 3;

// typing: leave alone an address with no space between it and the cursor, as it may not be finished.
function linkify(typing) {
  const before = body.innerHTML, sel = getSelection();
  let at = sel.anchorNode, offset = sel.anchorOffset, moved = false;
  const put = (n, o) => { at = n; offset = o; moved = true; };

  // Turn a link back into text if it was edited into something else, so it can be re-read.
  for (const a of body.querySelectorAll('a')) {
    const next = a.nextSibling;
    const grown = isText(next) && /^[^\s<>"]*[^\s<>".,;:!?)\]}']/.test(next.data);
    if (urlOnly.test(a.textContent) && !grown) { a.href = toHref(a.textContent); continue; }
    if (![...a.childNodes].every(isText)) continue;
    const parts = [a.previousSibling, ...a.childNodes, next].filter(isText);
    const text = document.createTextNode('');
    for (const part of parts) {
      if (part === at) put(text, text.length + offset);
      text.appendData(part.data);
    }
    a.replaceWith(text);
    parts.forEach(p => p.remove());
  }

  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) if (!walker.currentNode.parentElement.closest('a')) nodes.push(walker.currentNode);
  for (let node of nodes) {
    let match;
    while (node && (match = urlIn.exec(node.data))) {
      const start = match.index, end = start + match[0].length;
      const inNode = node === at, pos = offset;
      if (typing && inNode && pos >= end && !/\s/.test(node.data.slice(end, pos))) { if (!/\s/.test(node.data.slice(end))) break; }
      const link = node.splitText(start), rest = link.splitText(match[0].length);
      const a = el('a');
      a.href = toHref(link.data);
      link.replaceWith(a);
      a.append(link);
      if (inNode && pos > start) pos <= end ? put(link, pos - start) : put(rest, pos - end);
      node = rest;
    }
  }
  const changed = body.innerHTML !== before;
  if (changed && moved && document.activeElement === body) sel.collapse(at, offset);
  return changed;
}
function follow(e) {
  const a = e.target.closest('a');
  if (!a) return false;
  e.preventDefault();
  if (/^https?:$/.test(a.protocol)) chrome.tabs.create({ url: a.href });
  return true;
}
body.onauxclick = e => { if (e.button === 1) follow(e); };
body.onblur = () => { if (linkify(false)) write(); };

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
body.oninput = e => {
  if (!e.isComposing) linkify(true);
  write(); blank();
};
body.onclick = e => {
  if (follow(e)) return;
  const li = e.target.closest('.todo li');
  if (li && e.clientX - li.getBoundingClientRect().left < 24) { li.classList.toggle('done'); write(); }
};
// Plain text only, so pasted web pages can't bring in their markup.
body.onpaste = e => {
  e.preventDefault();
  document.execCommand('insertText', false, e.clipboardData.getData('text/plain'));
  if (linkify(false)) write();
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
