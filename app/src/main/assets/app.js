'use strict';
const DAY = 864e5;
const $ = id => document.getElementById(id);
const view = $('view'), sheet = $('sheet'), shade = $('shade');

/* ---------- saved data ---------- */
const fresh = () => ({v: 1, words: {}, removed: {}, set: {share: '', pass: '', perDay: 10}, day: {}, last: null});
let db = fresh(), loadFailed = false;
try { const raw = Native.load(); if (raw) db = Object.assign(fresh(), JSON.parse(raw)); } catch (e) { loadFailed = true; }
const save = () => { if (!loadFailed && !Native.save(JSON.stringify(db))) toast('Could not save. Check that the phone has free space.'); };
const keyOf = w => w.normalize('NFC').toLowerCase().trim().replace(/[’]/g, "'").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
const today = () => { const d = new Date(); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].join('-'); };
const tidyDay = () => { if (db.day.d !== today()) db.day = {d: today(), seen: 0, done: 0}; return db.day; };
const startOfTomorrow = () => { const d = new Date(); d.setHours(24, 0, 0, 0); return +d; };

/* ---------- page helpers ---------- */
function el(tag, props, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (k === 'on') n.addEventListener('click', v);
    else if (k in n && k !== 'list') n[k] = v; else n.setAttribute(k, v);
  }
  n.append(...kids.flat().filter(x => x != null && x !== false));
  return n;
}
const btn = (label, on, cls) => el('button', {type: 'button', on, className: cls || ''}, label);
let toastTimer;
function toast(t) { $('toast').textContent = t; $('toast').className = 'on'; clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').className = '', 3500); }
function openSheet(...kids) { sheet.replaceChildren(...kids.flat().filter(Boolean), btn('Close', closeSheet, 'wide')); shade.hidden = false; sheet.scrollTop = 0; sheet.focus(); }
function closeSheet() { shade.hidden = true; view.focus(); }
shade.addEventListener('click', e => { if (e.target === shade) closeSheet(); });

let screen = {name: 'practice'};
const SCREENS = {};
function go(name, arg) { screen = {name, arg}; draw(); view.scrollTop = 0; }
function draw() {
  const root = {word: 'words', entry: 'dict', cards: 'practice', spell: 'practice'}[screen.name] || screen.name;
  $('tabs').replaceChildren(...[['practice', 'Practice'], ['words', 'Words'], ['dict', 'Dictionary'], ['sounds', 'Sounds'], ['setup', 'Setup']].map(([k, t]) => {
    const b = btn(t, () => go(k)); if (k === root) b.setAttribute('aria-current', 'page'); return b;
  }));
  view.replaceChildren(...SCREENS[screen.name](screen.arg).flat(3).filter(Boolean));
}
window.onBack = () => {
  if (!shade.hidden) { closeSheet(); return true; }
  if (screen.name === 'word') { go('words'); return true; }
  if (screen.name === 'entry') { go('dict'); return true; }
  if (screen.name !== 'practice') { go('practice'); return true; }
  return false;
};

/* ---------- web requests, through the phone ---------- */
const waiting = {}; let nextId = 0;
window.onHttp = (id, status, body) => { const f = waiting[id]; delete waiting[id]; if (f) f({status: +status, body}); };
const get = (url, headers) => new Promise(done => { const id = String(++nextId); waiting[id] = done; Native.get(id, url, JSON.stringify(headers || {})); });

/* ---------- pronunciation ---------- */
let cmu = null;
const cmuReady = fetch('cmudict.txt').then(r => r.text()).then(t => { cmu = t; }).catch(() => { cmu = ''; });
function cmuLookup(k) {
  const i = cmu ? cmu.indexOf('\n' + k + '\t') : -1;
  return i < 0 ? [] : cmu.slice(i + k.length + 2, cmu.indexOf('\n', i + 1)).split('|').map(arpaToIpa);
}
function ipasFor(w) {
  const k = keyOf(w.w), parts = k.split(/[\s-]+/);
  let r = [...new Set(cmuLookup(k))];
  if (!r.length && parts.length > 1) { const each = parts.map(p => cmuLookup(p)[0]); if (each.every(Boolean)) r = [each.join(' ')]; }
  return r.length ? r : w.info && w.info.ipa ? [w.info.ipa] : [];
}
function ipaKeys(ipa) {
  const row = el('div', {className: 'ipa'});
  for (const chunk of ipa.split(' ')) {
    let syl = null;
    for (const t of ipaParts(chunk)) {
      if (!syl || t === '.' || MARKS[t]) { syl = el('span', {className: 'syl'}); row.append(syl); } // syllables wrap as one piece
      if (t === '.') { syl.append(el('span', {className: 'dot', 'aria-hidden': 'true'}, '·')); continue; }
      const s = SOUNDS[t], known = s || MARKS[t], b = btn(t, () => showSound(t), 'key ' + (s ? s[0] : 'm'));
      b.disabled = !known;
      if (MARKS[t]) b.setAttribute('aria-label', MARKS[t][0]);
      syl.append(b);
    }
  }
  return row;
}
function marked(ex) { const m = ex.match(/^(.*)\[(.+)\](.*)$/); return [m[1], el('mark', {}, m[2]), m[3]]; }
function showSound(t) {
  if (MARKS[t]) return openSheet(el('h1', {}, t + '  ' + MARKS[t][0]), el('p', {}, MARKS[t][1]));
  const [kind, how, ...ex] = SOUNDS[t];
  openSheet(el('p', {className: 'soft'}, {v: 'Vowel', d: 'Two-part vowel (diphthong)', c: 'Consonant'}[kind]),
    el('div', {className: 'ipa'}, el('span', {className: 'word'}, t)), el('p', {}, how), el('p', {className: 'soft'}, 'Tap a word to hear the sound in it.'),
    el('div', {className: 'row'}, ex.map(x => { const plain = x.replace(/[\[\]]/g, ''), b = btn('', () => say(plain, .8)); b.append(...marked(x)); b.setAttribute('aria-label', plain); return b; })));
}
let player = null;
function say(text, rate) {
  if (player) { player.pause(); player = null; }
  if (!Native.speak(text, rate || 1)) toast('No English voice found. Add one in Android settings, under Text-to-speech.');
}
function sayWord(w) { // a real recording when there is one, the phone's voice otherwise
  if (!w.info || !w.info.audio) return say(w.w, .95);
  if (player) player.pause();
  const p = player = new Audio(w.info.audio); let failed = false;
  const fallback = () => { if (!failed && player === p) { failed = true; say(w.w, .95); } };
  p.onerror = fallback; p.play().catch(e => { if (e.name !== 'AbortError') fallback(); });
}

/* ---------- definitions ---------- */
const plain = html => new DOMParser().parseFromString(html || '', 'text/html').body.textContent.trim();
async function lookUp(word) {
  const q = encodeURIComponent(keyOf(word));
  let r = await get('https://api.dictionaryapi.dev/api/v2/entries/en/' + q), out = null;
  if (r.status === 200) try {
    const e = JSON.parse(r.body), ph = e.flatMap(x => x.phonetics || []);
    const us = ph.find(x => /-us\.mp3$/.test(x.audio || '')) || ph.find(x => x.audio);
    const audio = us ? us.audio.replace(/^\/\//, 'https://') : '';
    out = {ipa: (e.find(x => x.phonetic) || {}).phonetic || (ph.find(x => x.text) || {}).text || '', audio: audio.startsWith('https://') ? audio : '',
      m: e.flatMap(x => x.meanings || []).map(m => ({p: m.partOfSpeech || '', d: (m.definitions || []).slice(0, 3).map(d => ({t: d.definition, e: d.example || ''}))}))};
  } catch (e) { out = null; }
  if (!out || !out.m.length) {
    const first = r.status;
    r = await get('https://en.wiktionary.org/api/rest_v1/page/definition/' + q, {'User-Agent': 'Schwa/1.0 (personal vocabulary app)'});
    if (r.status === 200) try {
      out = {ipa: '', audio: '', m: (JSON.parse(r.body).en || []).map(m => ({p: (m.partOfSpeech || '').toLowerCase(),
        d: m.definitions.map(d => ({t: plain(d.definition), e: plain((d.examples || [])[0])})).filter(d => d.t).slice(0, 3)})).filter(m => m.d.length)};
    } catch (e) { out = null; }
    if (!out || !out.m.length) return r.status === 404 && first === 404 || r.status === 200 ? {none: true} : null; // null: try again later
  }
  const merged = {}; // one entry for each part of speech
  for (const m of out.m) (merged[m.p] = merged[m.p] || {p: m.p, d: []}).d.push(...m.d);
  out.m = Object.values(merged).map(m => ({p: m.p, d: m.d.slice(0, 4)}));
  return out;
}

/* ---------- offline dictionary (Open English WordNet), one file for each first letter ---------- */
const POS = {n: 'noun', v: 'verb', a: 'adjective', r: 'adverb'};
const shards = {};
function shard(k) {
  const f = /^[a-z]/.test(k) ? k[0] : '0';
  return shards[f] = shards[f] || fetch('dict/' + f + '.txt').then(r => { if (!r.ok) throw 0; return r.text(); }).catch(() => { delete shards[f]; return ''; });
}
async function dictLine(k) {
  const t = await shard(k), i = t.indexOf('\n' + k + '\t');
  return i < 0 ? null : t.slice(i + 1, t.indexOf('\n', i + 1)).split('\t');
}
/** Finds a word, or the base form of one: ran > run, boxes > box */
async function dictFind(word) {
  const k = keyOf(word);
  if (!k) return null;
  let r = await dictLine(k);
  if (r && r[1][0] === '>') r = await dictLine(r[1].slice(1));
  if (!r) for (const [end, ...bases] of [["'s", ''], ['ies', 'y'], ['ied', 'y'], ['iest', 'y'], ['ier', 'y'], ['es', 'e', ''], ['s', ''], ['ed', 'e', ''], ['ing', 'e', ''], ['est', 'e', ''], ['er', 'e', '']]) {
    if (!k.endsWith(end) || k.length < end.length + 2) continue;
    const stem = k.slice(0, -end.length), tries = bases.map(b => stem + b);
    if (/([^aeiou])\1$/.test(stem)) tries.push(stem.slice(0, -1)); // stopped > stop
    for (const t of tries) if ((r = await dictLine(t)) && r[1][0] !== '>') break; else r = null;
    if (r) break;
  }
  if (!r) return null;
  const by = {};
  for (const s of r.slice(2)) { const [p, t, ...ex] = s.split('\x1f'); (by[p] = by[p] || {p: POS[p], d: []}).d.push({t, e: ex[0] || '', ex}); }
  return {k: r[0], w: r[1], m: Object.values(by)};
}
async function dictSuggest(text) {
  const k = text.toLowerCase().replace(/[’]/g, "'").trimStart(), out = [];
  if (!k) return out;
  const t = await shard(k);
  for (let i = t.indexOf('\n' + k); i >= 0 && out.length < 30; i = t.indexOf('\n' + k, i + 1)) {
    const [key, name] = t.slice(i + 1, t.indexOf('\n', i + 1)).split('\t', 2);
    out.push(name[0] === '>' ? key : name);
  }
  return out;
}

/* ---------- a dictionary the user added (Kobo dicthtml), read by the phone ---------- */
const ask = async (fn, text) => {
  if (!Native.dictName()) return null;
  const r = await new Promise(done => { const id = String(++nextId); waiting[id] = done; Native[fn](id, text); });
  return r.status === 200 ? JSON.parse(r.body) : null;
};
/** Turns one entry's HTML into the same shape as the offline dictionary. Only text is kept, never markup. */
function customEntry(html) {
  const name = (html.match(/<a name="([^"]*)"/) || [])[1] || '';
  const body = new DOMParser().parseFromString(html.replace(/<a name="[^"]*"\s*\/?>(\s*<\/a>)?/, '').replace(/<var>[^]*$/, ''), 'text/html').body;
  const title = body.querySelector('b'), tidy = n => n.textContent.replace(/\s+/g, ' ').trim(), m = [];
  const walk = ol => { // a list inside a list belongs to the meaning before it
    const out = [];
    for (const c of ol.children) {
      if (c.matches('ol,ul')) { if (out.length) out[out.length - 1].sub.push(...walk(c)); else out.push(...walk(c)); continue; }
      const inner = [...c.children].filter(x => x.matches('ol,ul')), sub = inner.flatMap(walk);
      inner.forEach(x => x.remove());
      const t = tidy(c);
      if (t) out.push({t, e: '', ex: [], sub}); else out.push(...sub);
    }
    return out;
  };
  for (const ol of [...body.querySelectorAll('ol,ul')].filter(x => !x.parentElement.closest('ol,ul'))) {
    let b = ol.previousElementSibling;
    while (b && !b.matches('b,ol,ul') && !b.contains(title)) b = b.previousElementSibling;
    if (b && b !== title && b.contains(title)) b = [...b.querySelectorAll('b')].pop(); // the first heading shares a paragraph with the word
    if (b === title) b = null;
    const p = b && b.matches('b') ? tidy(b).toLowerCase() : '', d = walk(ol);
    if (d.length) m.push({p, d});
  }
  const text = tidy(body), w = plain(name), ipas = [...text.slice(0, 300).matchAll(/(US: )?(\/[^\/\s]+\/)/g)];
  if (!m.length && text) m.push({p: '', d: [{t: text.startsWith(w + ' ') ? text.slice(w.length + 1) : text, e: '', ex: [], sub: []}]});
  return {w, m, ipa: ipas.length ? (ipas.find(x => x[1]) || ipas[0])[2] : ''};
}
async function customFind(word) {
  const k = keyOf(word), r = k && await ask('dictFind', k);
  if (!r) return null;
  const minor = m => /^(symbol|synonym|usage note)/.test(m.p); // codes and notes go after the real meanings
  const read = list => list.map(customEntry).filter(e => e.m.length), useful = list => list.some(e => e.m.some(m => !minor(m)));
  const line = await dictLine(k), irregular = line && line[1][0] === '>';
  let all = read(r.heads);
  if (irregular || !useful(all)) { // ran > run, boxes > box: the base form can be in another part of the file
    const base = await dictFind(word), more = base && base.k !== k ? read((await ask('dictFind', base.k) || {heads: []}).heads) : [];
    if (useful(more)) all = more;
  }
  if (!useful(all)) { const other = read(r.variants).find(e => useful([e])); if (other) all = [other]; }
  if (!all.length) return null;
  const by = {};
  for (const m of all.flatMap(e => e.m)) (by[m.p] = by[m.p] || {p: m.p, d: []}).d.push(...m.d);
  return {w: (all.find(e => e.w === word) || all[0]).w, ipa: (all.find(e => e.ipa) || {ipa: ''}).ipa, m: Object.values(by).sort((a, b) => minor(a) - minor(b))};
}

/* ---------- example sentences ---------- */
/** Matches the word and its usual endings inside a sentence. */
function wordPattern(word) {
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), k = keyOf(word), stem = k.length > 3 ? k.replace(/[ey]$/, '') : k;
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${esc(stem)}${esc(stem.slice(-1))}?(?:e|es|s|ed|d|ing|er|r|est|st|ly|y|ies|ied|ier|iest|ily)?)(?![\\p{L}\\p{N}])`, 'iu');
}
function sentence(text, word) {
  const m = text.match(wordPattern(word));
  return m ? [text.slice(0, m.index), el('strong', {}, m[0]), text.slice(m.index + m[0].length)] : [text];
}
/** Up to two sentences that use the word. null: could not reach the service, try again later. */
async function findSentences(word) {
  const q = keyOf(word).replace(/["=]/g, '').split(/\s+/).map(x => '=' + x).join(' ');
  const r = await get('https://api.tatoeba.org/v1/sentences?lang=eng&sort=relevance&limit=20&word_count=5-&q=' + encodeURIComponent(/ /.test(q) ? '"' + q + '"' : q));
  if (r.status !== 200) return null;
  try {
    const pat = wordPattern(word), ok = JSON.parse(r.body).data.filter(s => !s.is_unapproved)
      .map(s => s.text.length <= 160 ? s.text : s.text.split(/(?<=[.!?])\s+/).find(t => pat.test(t)) || '') // from a long passage, only the sentence with the word
      .filter(t => t.length <= 220 && pat.test(t));
    const good = ok.filter(t => t.length >= 30); // very short sentences say little about the word
    return [...good, ...ok.filter(t => t.length < 30)].slice(0, 2);
  } catch (e) { return null; }
}
function sentences(list, word) {
  return list && list.length ? [el('p', {className: 'pos'}, 'In a sentence'), list.map(t => el('p', {className: 'sentence'}, sentence(t, word)))] : [];
}
/** What to show for a saved word: whole sentences first, dictionary examples when there are none. */
function examplesFor(w) {
  if (w.ex && w.ex.length) return w.ex;
  return w.info && w.info.m ? w.info.m.flatMap(m => m.d.map(d => d.e)).filter(Boolean).slice(0, 2) : [];
}

async function definitionFor(w) {
  const own = await customFind(w.w), info = await lookUp(w.w), d = own || (info && info.none ? await dictFind(w.w) : null);
  return d ? {ipa: info && info.ipa || d.ipa || '', audio: info && info.audio || '', m: d.m.map(m => ({p: m.p, d: m.d.slice(0, 4).map(x => ({t: x.t, e: x.e}))}))} : info;
}
async function sentencesFor(w) {
  const ex = await findSentences(w.w), d = ex && !ex.length ? await dictFind(w.w) : null;
  return d ? d.m.flatMap(m => m.d.flatMap(x => x.ex)).slice(0, 2) : ex;
}
let filling = false, fillAgain = false;
async function fillDefinitions() {
  if (filling) { fillAgain = true; return; }
  filling = true;
  do {
    fillAgain = false;
    // definitions for every word first, because the sentence service can be slow
    for (const [field, find] of [['info', definitionFor], ['ex', sentencesFor]]) {
      let misses = 0;
      for (const k of Object.keys(db.words)) {
        const w = db.words[k];
        if (!w || w[field]) continue;
        const got = await find(w);
        if (got && db.words[k] === w) { w[field] = got; misses = 0; save(); if (screen.name === 'words' ? !document.activeElement.matches('input') : screen.name === 'word' && screen.arg === k && shade.hidden) draw(); }
        else if (!got && ++misses >= 2) break; // offline, or the service asked us to slow down
        if (fillAgain && field === 'ex') break; // a new word needs its definition
        await new Promise(r => setTimeout(r, 700));
      }
    }
  } while (fillAgain);
  filling = false;
}

/* ---------- getting words in ---------- */
function addWords(list) {
  let n = 0;
  for (const x of list) {
    const text = String(x.text || '').trim(), k = keyOf(text);
    if (!k || k.length > 80 || Object.hasOwn(db.words, k) || Object.hasOwn(db.removed, k)) continue;
    db.words[k] = {w: text, book: String(x.book || ''), dict: String(x.dict || ''), added: Date.parse(x.added) || Date.now()};
    n++;
  }
  if (n) save();
  fillDefinitions();
  return n;
}
function parseWords(text) {
  text = text.replace(/^\ufeff/, '').trim();
  if (/^[\[{]/.test(text)) {
    const j = JSON.parse(text);
    if (j.schwaBackup) return {backup: j.schwaBackup};
    if (!Array.isArray(j.words)) throw new Error('no words');
    return {list: j.words};
  }
  if (/[\u0000\ufffd]/.test(text)) throw new Error('not text');
  return {list: text.split(/\r?\n/).map(t => ({text: t.split('\t')[0]}))};
}
const found = n => n ? `Added ${n} new ${n === 1 ? 'word' : 'words'}.` : 'No new words.';
window.onFile = (text, error) => {
  if (text == null) return toast('Could not read that file. ' + (error || ''));
  let r;
  try { r = parseWords(text); } catch (e) { return toast('That file has no word list in it.'); }
  if (!r.backup) { toast(found(addWords(r.list))); return draw(); }
  const b = r.backup;
  if (!b.words || typeof b.words !== 'object') return toast('That backup is damaged.');
  openSheet(el('h1', {}, 'Restore this backup?'), el('p', {}, `It has ${Object.keys(b.words).length} words and replaces the words and progress on this phone. Your Nextcloud link stays as it is.`),
    btn('Restore', () => { loadFailed = false; db = Object.assign(fresh(), {words: b.words, removed: b.removed || {}, day: b.day || {}, set: db.set}); save(); closeSheet(); draw(); toast('Backup restored.'); fillDefinitions(); }, 'main wide'));
};
window.onSaved = () => toast('Backup saved.');

function shareUrls(link) {
  const m = link.trim().match(/^(https:\/\/.+?)(?:\/index\.php)?\/s\/([A-Za-z0-9_-]+)/);
  return m && {token: m[2], urls: [m[1] + '/public.php/dav/files/' + m[2] + '/kobo-words.json', m[1] + '/public.php/webdav/kobo-words.json']};
}
let syncing = false;
async function sync(quiet) {
  const s = shareUrls(db.set.share);
  if (syncing || !s) return;
  syncing = true; if (!quiet) draw();
  let first = null, msg = '', ok = false;
  for (const [i, u] of s.urls.entries()) {
    const h = {'X-Requested-With': 'XMLHttpRequest'};
    if (db.set.pass || i) h.Authorization = 'Basic ' + btoa(String.fromCharCode(...new TextEncoder().encode(s.token + ':' + db.set.pass)));
    const r = await get(u, h);
    if (r.status === 200) {
      try { const p = parseWords(r.body); if (!p.list) throw 0; ok = true; msg = found(addWords(p.list)); } catch (e) { msg = 'Nextcloud sent something that is not a word list. Check the share link.'; }
      first = null; break;
    }
    if (first === null) first = r.status;
    if (r.status === 0) break;
  }
  if (first !== null) msg = first === 0 ? 'Could not reach Nextcloud. Check your connection and that the address uses a valid HTTPS certificate.'
    : first === 401 || first === 403 ? 'Nextcloud refused access. Check the share password.'
    : first === 404 ? 'No word list found. Send your words from the Kobo first, or check the link and password.'
    : `Nextcloud answered with error ${first}.`;
  db.last = {at: Date.now(), msg, ok}; save(); syncing = false;
  if (!quiet || (ok && msg !== found(0))) toast(msg);
  if (screen.name === 'practice' || (screen.name === 'setup' && !document.activeElement.matches('input'))) draw();
}
let lastAuto = 0;
window.onResume = () => { // look for new words when the app opens, at most every few minutes
  if (Date.now() - lastAuto > 5 * 6e4) { lastAuto = Date.now(); if (db.set.share) sync(true); }
  fillDefinitions(); // picks up anything still missing
};

/* ---------- review schedule ---------- */
function queue() {
  const day = tidyDay(), end = startOfTomorrow(), all = Object.keys(db.words);
  const due = all.filter(k => db.words[k].st && db.words[k].st.due < end).sort((a, b) => db.words[a].st.due - db.words[b].st.due);
  const unseen = all.filter(k => !db.words[k].st).sort((a, b) => db.words[b].added - db.words[a].added).slice(0, Math.max(0, db.set.perDay - day.seen));
  return {due, unseen, all: [...due, ...unseen]};
}
/** Days until the next review. grade: 0 forgot, 1 got it, 2 easy */
function nextGap(st, grade) {
  if (!grade) return 0;
  const g = st && st.gap || 0;
  if (st && st.lapsed) return 1;
  if (!g) return grade === 2 ? 4 : 1;
  return Math.min(365, Math.max(g + 1, Math.round((g < 2 ? 3 : g * st.ease) * (grade === 2 ? 1.4 : 1))));
}
function review(k, grade) {
  const w = db.words[k], day = tidyDay(), old = w.st, gap = nextGap(old, grade);
  if (!old) day.seen++;
  day.done++;
  const st = {ease: old ? old.ease : 2.3, gap, lapsed: !grade, n: (old ? old.n : 0) + 1};
  if (!grade) st.ease = Math.max(1.4, st.ease - .2);
  if (grade === 2) st.ease = Math.min(3, st.ease + .1);
  const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + gap);
  st.due = grade ? +d : Date.now();
  w.st = st; save();
}
const gapText = n => n < 1 ? 'again soon' : n === 1 ? 'tomorrow' : n < 31 ? n + ' days' : Math.round(n / 30.4) + (Math.round(n / 30.4) === 1 ? ' month' : ' months');

/* ---------- word details ---------- */
function pron(w) {
  const list = ipasFor(w);
  return [list.length ? list.map(ipaKeys) : el('p', {className: 'soft'}, 'No pronunciation symbols found for this word.'),
    el('div', {className: 'row'}, btn('Listen', () => sayWord(w)), btn('Slowly', () => say(w.w, .5)))];
}
function meanings(w, brief) {
  const i = w.info, kids = [];
  if (w.note) kids.push(el('p', {className: 'pos'}, 'Your note'), el('p', {}, w.note));
  if (!i) kids.push(el('p', {className: 'soft'}, 'The definition has not been downloaded yet. It needs an internet connection.'));
  else if (i.none) { if (!w.note) kids.push(el('p', {className: 'soft'}, 'No English definition found. You can write your own under Words.')); }
  else for (const m of brief ? i.m.slice(0, 2) : i.m) kids.push(el('p', {className: 'pos'}, m.p ? m.p[0].toUpperCase() + m.p.slice(1) : 'Meaning'),
    el('ol', {}, m.d.slice(0, brief ? 2 : 4).map(d => el('li', {}, d.t, d.e && !brief && !examplesFor(w).includes(d.e) ? el('span', {className: 'eg'}, '“' + d.e + '”') : null))));
  kids.push(...sentences(examplesFor(w).slice(0, brief ? 1 : 2), w.w));
  if (w.book) kids.push(el('p', {className: 'soft'}, 'Saved from ' + w.book));
  return kids;
}

/* ---------- screens ---------- */
SCREENS.practice = () => {
  const q = queue(), total = Object.keys(db.words).length, l = db.last;
  if (loadFailed) return [el('h1', {}, 'Your saved words could not be read'), el('p', {}, 'Nothing has been overwritten. If you have a backup, restore it from Setup.')];
  if (!total) return [el('h1', {}, 'Bring in your Kobo words'), el('p', {}, 'Connect the Nextcloud folder your Kobo sends words to, or open a word list or KoboReader.sqlite saved on this phone.'),
    btn('Connect Nextcloud', () => go('setup'), 'main wide'), btn('Open a file', () => Native.openFile(), 'wide'), btn('Add a word by hand', addByHand, 'wide'), l && !l.ok ? el('p', {className: 'soft'}, l.msg) : null];
  return [el('h1', {}, 'Practice'), el('p', {className: 'count'}, String(q.all.length)),
    el('p', {}, q.all.length ? `${q.due.length} to review, ${q.unseen.length} new` : 'Nothing left for today. Come back tomorrow, or spell some words now.'),
    q.all.length ? btn('Start flashcards', () => { session = {q: q.all, done: 0, open: false}; go('cards'); }, 'main wide') : null,
    btn('Listen and spell', startSpelling, 'wide'),
    el('p', {className: 'soft'}, `${tidyDay().done} ${tidyDay().done === 1 ? 'card' : 'cards'} answered today · ${total} ${total === 1 ? 'word' : 'words'} in total`), l && !l.ok ? el('p', {className: 'soft'}, l.msg) : null];
};

let session = null;
const bar = s => el('div', {className: 'bar'}, (() => { const i = el('i'); i.style.width = 100 * s.done / (s.done + s.q.length) + '%'; return i; })());
SCREENS.cards = () => {
  const s = session;
  s.q = s.q.filter(k => db.words[k]);
  if (!s.q.length) return [el('h1', {}, 'Done for now'), el('p', {}, `You worked through ${s.done} ${s.done === 1 ? 'word' : 'words'}.`), btn('Back to Practice', () => go('practice'), 'main wide')];
  const k = s.q[0], w = db.words[k];
  if (!s.open) return [bar(s), el('p', {className: 'word'}, w.w), pron(w), btn('Show meaning', () => { s.open = true; draw(); }, 'main wide')];
  const answer = g => { review(k, g); s.q.shift(); if (g) s.done++; else s.q.splice(Math.min(4, s.q.length), 0, k); s.open = false; go('cards'); };
  const choice = (t, g) => { const b = btn(t, () => answer(g)); b.append(el('br'), el('span', {className: 'soft small'}, gapText(nextGap(w.st, g)))); return b; };
  return [bar(s), el('p', {className: 'word'}, w.w), pron(w), meanings(w, true), el('div', {className: 'row'}, choice('Forgot', 0), choice('Got it', 1), choice('Easy', 2))];
};

let spell = null;
function startSpelling() {
  const all = Object.keys(db.words).map(k => [Math.random(), k]).sort((a, b) => a[0] - b[0]).slice(0, 10).map(x => x[1]);
  spell = {q: all, done: 0, right: 0, answer: null}; go('spell'); sayWord(db.words[all[0]]);
}
SCREENS.spell = () => {
  const s = spell;
  s.q = s.q.filter(k => db.words[k]);
  if (!s.q.length) return [el('h1', {}, `${s.right} of ${s.done} spelled correctly`), btn('Another round', startSpelling, 'main wide'), btn('Back to Practice', () => go('practice'), 'wide')];
  const k = s.q[0], w = db.words[k], hear = el('div', {className: 'row'}, btn('Listen', () => sayWord(w)), btn('Slowly', () => say(w.w, .5)));
  if (s.answer !== null) {
    const ok = keyOf(s.answer) === k;
    return [bar(s), el('p', {className: ok ? 'right' : 'wrong'}, ok ? 'Correct' : `You wrote “${s.answer || 'nothing'}”`), el('p', {className: 'word'}, w.w), pron(w), meanings(w, true),
      btn('Next', () => { s.done++; if (ok) s.right++; s.q.shift(); s.answer = null; go('spell'); if (s.q.length) sayWord(db.words[s.q[0]]); }, 'main wide')];
  }
  const box = el('input', {type: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: false, 'aria-label': 'Type the word you hear', placeholder: 'Type the word you hear'});
  const check = () => { s.answer = box.value.trim(); draw(); };
  box.addEventListener('keydown', e => { if (e.key === 'Enter') check(); });
  const list = ipasFor(w);
  return [bar(s), el('h1', {}, 'Listen and spell'), hear, list.length ? [el('p', {className: 'soft'}, 'Or read the symbols:'), ipaKeys(list[0])] : null, el('p', {}, box), btn('Check', check, 'main wide')];
};

let search = '';
SCREENS.words = () => {
  const list = el('ul', {className: 'list'}), note = el('p', {className: 'soft'});
  const fill = () => {
    const f = search.toLowerCase(), hits = Object.entries(db.words).filter(([k, w]) => k.includes(f) || w.book.toLowerCase().includes(f)).sort((a, b) => b[1].added - a[1].added);
    list.replaceChildren(...hits.map(([k, w]) => el('li', {}, el('button', {type: 'button', on: () => go('word', k)}, el('b', {}, w.w),
      el('span', {className: 'soft small'}, !w.st ? 'New' : w.st.due < startOfTomorrow() ? 'Due' : gapText(Math.max(1, Math.round((w.st.due - Date.now()) / DAY))))))));
    note.textContent = hits.length ? '' : search ? 'No words match that.' : 'No words yet. Bring some in from Setup.';
  };
  const box = el('input', {type: 'search', value: search, placeholder: 'Search words or books', 'aria-label': 'Search words or books'});
  box.addEventListener('input', () => { search = box.value; fill(); });
  fill();
  return [el('h1', {}, 'Words'), box, btn('+ Add a word', addByHand, 'link'), list, note];
};
function addByHand() {
  const box = el('input', {type: 'text', autocapitalize: 'off', 'aria-label': 'Word'});
  openSheet(el('h1', {}, 'Add a word'), el('p', {}, box), btn('Add', () => {
    const k = keyOf(box.value); if (!k) return box.focus();
    if (Object.hasOwn(db.words, k)) return toast('You already have that word.');
    delete db.removed[k]; addWords([{text: box.value}]); closeSheet(); go('word', k);
  }, 'main wide'));
  box.focus();
}
SCREENS.word = k => {
  const w = db.words[k];
  if (!w) return SCREENS.words();
  return [btn('‹ All words', () => go('words'), 'link'), el('p', {className: 'word'}, w.w), pron(w), meanings(w),
    w.info && w.info.none ? btn('Look it up again', () => { delete w.info; draw(); fillDefinitions(); }, 'wide') : null,
    btn('Open in the dictionary', () => go('entry', w.w), 'wide'),
    btn(w.note ? 'Edit your note' : 'Add your own note', () => {
      const box = el('textarea', {value: w.note || '', rows: 4, 'aria-label': 'Your note'});
      openSheet(el('h1', {}, w.w), el('p', {}, box), btn('Save note', () => { w.note = box.value.trim(); save(); closeSheet(); draw(); }, 'main wide'));
    }, 'wide'),
    btn('Remove this word', () => openSheet(el('h1', {}, `Remove “${w.w}”?`), el('p', {}, 'Its progress is deleted, and it will not come back the next time your Kobo words are picked up. It stays in My Words on the Kobo.'),
      btn('Remove', () => { delete db.words[k]; db.removed[k] = 1; save(); closeSheet(); go('words'); }, 'wide danger')), 'link danger')];
};

/* ---------- dictionary ---------- */
let dictText = '', entry = null;
const oxford = word => btn('Look up in Oxford', () => { if (!Native.openOxford(word)) toast('No web browser found.'); }, 'wide');
SCREENS.dict = () => {
  const list = el('ul', {className: 'list'}), note = el('p', {className: 'soft'});
  const box = el('input', {type: 'search', value: dictText, placeholder: 'Look up a word', 'aria-label': 'Look up a word', autocapitalize: 'off', autocomplete: 'off', spellcheck: false, enterKeyHint: 'search'});
  const open = w => { if (keyOf(w)) go('entry', w.trim()); };
  const fill = async () => {
    const asked = dictText, own = asked.trim() ? await ask('dictSuggest', asked.trimStart()) : null;
    let hits = await dictSuggest(asked);
    if (own && own.length) {
      const seen = new Set(own.map(keyOf)), order = w => w.toLowerCase();
      hits = [...own, ...hits.filter(w => !seen.has(keyOf(w)))].sort((a, b) => order(a) < order(b) ? -1 : order(a) > order(b) ? 1 : 0).slice(0, 30);
    }
    if (asked !== dictText) return; // they kept typing
    list.replaceChildren(...hits.map(w => el('li', {}, el('button', {type: 'button', on: () => open(w)}, el('b', {}, w), Object.hasOwn(db.words, keyOf(w)) ? el('span', {className: 'soft small'}, 'Saved') : ''))));
    list.hidden = !hits.length;
    note.textContent = !asked.trim() ? 'Over 150,000 words, and it works offline.' : hits.length ? '' : 'No word starts like that. Press search to try online.';
  };
  box.addEventListener('input', () => { dictText = box.value; fill(); });
  box.addEventListener('keydown', e => { if (e.key === 'Enter') open(box.value); });
  fill();
  return [el('h1', {}, 'Dictionary'), box, note, list];
};
async function loadEntry(word) {
  const e = entry = {word, busy: true}, redraw = () => { if (entry === e && screen.name === 'entry') draw(); };
  const own = await customFind(word), d = own || await dictFind(word);
  if (d) Object.assign(e, {w: d.w, m: d.m, info: own && {ipa: own.ipa}, busy: false});
  else {
    const i = await lookUp(word);
    Object.assign(e, {w: word, m: i && i.m || [], info: i && i.m ? i : null, offline: !i, busy: false});
  }
  redraw();
  const saved = db.words[keyOf(e.w)];
  e.ex = saved && saved.ex || (e.m.length ? await findSentences(e.w) : null);
  if (e.ex && e.ex.length) redraw();
}
function subList(sub) {
  const li = d => el('li', {}, d.t, d.sub.length ? el('ul', {className: 'sub'}, d.sub.map(li)) : null);
  const ul = el('ul', {className: 'sub'}, sub.slice(0, 3).map(li)), rest = sub.slice(3);
  if (!rest.length) return ul;
  const more = btn(`Show ${rest.length} more`, () => { ul.append(...rest.map(li)); more.remove(); }, 'link');
  return [ul, more];
}
window.onDict = (state, error) => {
  if (state === 'busy') return toast('Adding the dictionary…');
  if (state === 'failed') return toast('Could not add that dictionary. ' + (error || ''));
  entry = null; toast('Dictionary added.'); if (screen.name === 'setup' || screen.name === 'entry') draw(); fillDefinitions();
};
SCREENS.entry = word => {
  if (!entry || entry.word !== word) loadEntry(word);
  const e = entry, back = btn('‹ Dictionary', () => go('dict'), 'link');
  if (e.busy) return [back, el('p', {className: 'word'}, word), el('p', {className: 'soft'}, 'Looking it up…')];
  const k = keyOf(e.w), w = {w: e.w, info: e.info}, saved = Object.hasOwn(db.words, k);
  if (!e.m.length) return [back, el('p', {className: 'word'}, word), el('p', {}, e.offline ? 'It is not in the offline dictionary, and the online one could not be reached.' : 'No definition found. Check the spelling.'),
    e.offline ? btn('Try again', () => { entry = null; draw(); }, 'wide') : null, oxford(word)];
  return [back, el('p', {className: 'word'}, e.w), k !== keyOf(word) ? el('p', {className: 'soft'}, `“${word}” is a form of “${e.w}”.`) : null, pron(w),
    saved ? btn('Saved in your words', () => go('word', k), 'wide') : btn('Add to my words', () => { delete db.removed[k]; addWords([{text: e.w}]); toast('Added to your words.'); draw(); }, 'main wide'),
    e.m.map(m => {
      const item = d => el('li', {}, d.t, d.e ? el('span', {className: 'eg'}, '“', sentence(d.e, e.w), '”') : null,
        d.sub && d.sub.length ? subList(d.sub) : null);
      const ol = el('ol', {}, m.d.slice(0, 5).map(item)), rest = m.d.slice(5);
      const more = rest.length ? btn(`Show ${rest.length} more`, () => { ol.append(...rest.map(item)); more.remove(); }, 'link') : null;
      return [el('p', {className: 'pos'}, m.p ? m.p[0].toUpperCase() + m.p.slice(1) : 'Meaning'), ol, more];
    }), sentences(e.ex, e.w), oxford(e.w)];
};

SCREENS.sounds = () => [el('h1', {}, 'Sounds'), el('p', {}, 'Every symbol stands for one sound. Tap one to see how to make it and hear it in words.'),
  [['v', 'Vowels'], ['d', 'Two-part vowels'], ['c', 'Consonants']].map(([kind, title]) => [el('h2', {}, title), el('div', {className: 'sounds'},
    Object.entries(SOUNDS).filter(([, s]) => s[0] === kind).map(([t, s]) => { const b = btn(t, () => showSound(t), 'key ' + kind); b.append(el('small', {}, s[2].replace(/[\[\]]/g, ''))); return b; }))]),
  el('h2', {}, 'Stress marks'), Object.entries(MARKS).map(([t, m]) => el('p', {}, el('b', {}, t + ' ' + m[0] + '. '), m[1])),
  el('p', {className: 'soft small'}, 'Symbols follow General American pronunciation. Other accents differ.')];

SCREENS.setup = () => {
  const share = el('input', {type: 'url', value: db.set.share, placeholder: 'https://cloud.example.com/s/…', autocapitalize: 'off', autocomplete: 'off'});
  const pass = el('input', {type: 'password', value: db.set.pass, autocomplete: 'off'}), per = el('input', {type: 'number', min: 0, max: 100, value: db.set.perDay, inputMode: 'numeric'});
  per.addEventListener('change', () => { db.set.perDay = Math.min(100, Math.max(0, Math.round(+per.value) || 0)); per.value = db.set.perDay; save(); });
  const l = db.last;
  const go2 = btn(syncing ? 'Checking…' : 'Save and get words', () => {
    if (!shareUrls(share.value)) return toast('The link should look like https://your-cloud/s/abc123');
    db.set.share = share.value.trim(); db.set.pass = pass.value; save(); sync();
  }, 'main wide');
  go2.disabled = syncing;
  return [el('h1', {}, 'Setup'), el('h2', {}, 'Kobo words from Nextcloud'), el('p', {}, 'Use the same share link as in the Kobo’s config file. The app checks for new words each time you open it.'),
    el('label', {}, 'Share link', share), el('label', {}, 'Share password, if you set one', pass), go2,
    l ? el('p', {className: 'soft'}, new Date(l.at).toLocaleString([], {dateStyle: 'medium', timeStyle: 'short'}) + ': ' + l.msg) : null,
    el('h2', {}, 'From a file'), el('p', {}, 'Open kobo-words.json, a text file with one word on each line, or KoboReader.sqlite.'), btn('Open a file', () => Native.openFile(), 'wide'),
    el('h2', {}, 'Your own dictionary'), el('p', {}, Native.dictName() ? `Using ${Native.dictName()}. Words are looked up there first.` : 'Add a Kobo dictionary file, such as dicthtml-en-en.zip. Words are then looked up there first. Encrypted dictionaries from Kobo do not work.'),
    btn(Native.dictName() ? 'Replace the dictionary' : 'Add a dictionary', () => Native.openDict(), 'wide'),
    Native.dictName() ? btn('Remove the dictionary', () => { Native.dictRemove(); entry = null; draw(); toast('Dictionary removed.'); }, 'link danger') : null,
    el('h2', {}, 'Practice'), el('label', {}, 'New words each day', per),
    el('h2', {}, 'Backup'), el('p', {}, 'Saves your words and progress to a file. Your Nextcloud link is left out. Use “Open a file” to restore it.'),
    btn('Save a backup', () => Native.saveFile('schwa-backup-' + today() + '.json', JSON.stringify({schwaBackup: {words: db.words, removed: db.removed, day: db.day}})), 'wide'),
    el('p', {className: 'soft small'}, 'Definitions and recordings come from Free Dictionary and Wiktionary (CC BY-SA). Example sentences come from Tatoeba (CC BY 2.0 FR). Looking up a word or its sentences sends that word to them. The offline dictionary is Open English WordNet 2024 (CC BY 4.0), based on Princeton WordNet. Pronunciations come from the CMU Pronouncing Dictionary.')];
};

for (const w of Object.values(db.words)) if (w.ex && !w.ex.length) delete w.ex; // none found last time, so look again
draw();
cmuReady.then(() => { if (['word', 'cards', 'entry'].includes(screen.name)) draw(); });
window.onResume();
