{
const $ = i => document.getElementById(i), esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt()};`);
const rich = s => esc(s).replace(/\uE000/g, '<i>').replace(/\uE001/g, '</i>');
const ls = { get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
const X = '<svg class="i"><path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/></svg>';
const cfg = { mode: 'en', mix: 50, fs: 19, tone: '', rate: .85, font: 'Literata', lh: 1.6, mx: 26, just: 1, paged: 1, ...ls.get('cfg', {}) };
let pos = ls.get('pos', {}), voc = ls.get('voc', {}); // voc[id]={w,g,en,es,at,del?}
let books = [], B = null, ch = 0, flip = new Set(), rev = null, dict = null, cur = null, tts = null, ai = null, store = null;

// ---------- muestra (texto propio) ----------
const DEMO = { id: 'demo', title: 'The Lamp Keeper', titleEs: 'La guardiana de la lámpara', author: 'Relato de muestra', demo: 1,
  chapters: [{ t: 'The Lamp Keeper', a: 0 }], dict: [['lamp', [['lámpara', .9]]], ['keeper', [['guardiana', .8]]], ['fog', [['niebla', .9]]], ['harbor', [['puerto', .9]]], ['stairs', [['escalones', .8]]], ['boat', [['barca', .8]]], ['climbed', [['subió', .8]]], ['oil', [['aceite', .9]]], ['whispered', [['susurró', .8]]], ['lit', [['encendió', .8]]], ['bell', [['campana', .9]]], ['waited', [['esperó', .9]]]],
  pairs: [
    [['The Lamp Keeper', 'La guardiana de la lámpara']],
    [['Every evening, Marta climbed the ninety stairs of the old tower.', 'Cada tarde, Marta subió los noventa escalones de la vieja torre.'], ['She carried a can of oil in one hand and a book in the other.', 'Llevaba una lata de aceite en una mano y un libro en la otra.']],
    [['The harbor below was quiet.', 'El puerto, abajo, estaba en silencio.'], ['A thick fog had come in from the sea, and nobody could see the rocks.', 'Una niebla espesa había llegado del mar y nadie podía ver las rocas.']],
    [['“Not tonight,” she whispered. “Nobody gets lost tonight.”', '–Esta noche no –susurró–. Esta noche no se pierde nadie.']],
    [['She lit the lamp and waited.', 'Encendió la lámpara y esperó.'], ['An hour later, a small bell rang somewhere in the dark.', 'Una hora después, una pequeña campana sonó en algún lugar de la oscuridad.'], ['A boat was coming home.', 'Una barca volvía a casa.']],
  ].map((x, i) => ({ h: !i, a: [i, i + 1], x })) };

// ---------- guardado: libros en el teléfono; avance y palabras también en la cuenta ----------
const idb = new Promise(r => { try { const q = indexedDB.open('lector', 1); q.onupgradeneeded = () => q.result.createObjectStore('books', { keyPath: 'id' }); q.onsuccess = () => r(q.result); q.onerror = () => r(null); } catch { r(null); } });
const tx = async (m, f) => { const d = await idb; if (!d) return null; return new Promise((y, n) => { const t = d.transaction('books', m), q = f(t.objectStore('books')); t.oncomplete = () => y(q.result); t.onerror = t.onabort = () => n(t.error); }); };
const pend = {};
function sync(id, v) { if (!store) return; clearTimeout(pend[id]); pend[id] = setTimeout(() => store.doc(id).set(v).catch(() => {}), 1500); }
const wid = w => 'w-' + encodeURIComponent(w).replace(/[^\w-]/g, '_');
async function cloud() {
  if (!window.claude?.use) return;
  window.claude.use('tts').then(t => { tts = t; if (t) $('rateS').hidden = false; });
  window.claude.use('sample').then(s => ai = s);
  const [db, user] = await Promise.all([window.claude.use('db'), window.claude.use('user')]);
  if (!db || !user) return;
  try {
    const id = await user.id(); if (!id) return;
    const col = db.collection('data/users/' + id), s = await col.get(), seen = {};
    for (const d of s.docs) { const v = d.data(); seen[d.id] = v.at;
      if (d.id.startsWith('w-')) { if (!voc[v.w] || voc[v.w].at < v.at) voc[v.w] = { ...v }; }
      else if (d.id.startsWith('p-')) { const k = d.id.slice(2); if (!pos[k] || pos[k].at < v.at) pos[k] = { ...v }; } }
    store = { doc: i => col.doc(i) };
    for (const v of Object.values(voc)) if (!(seen[wid(v.w)] >= v.at)) sync(wid(v.w), v);
    for (const k in pos) if (k !== 'demo' && !(seen['p-' + k] >= pos[k].at)) sync('p-' + k, pos[k]);
    ls.set('voc', voc); ls.set('pos', pos); if (!$('lib').hidden) library();
  } catch {}
}

// ---------- biblioteca ----------
const live = () => Object.values(voc).filter(v => !v.del).sort((a, b) => b.at - a.at);
let urls = [];
function library() {
  urls.forEach(URL.revokeObjectURL); urls = [];
  $('lib').classList.toggle('has', books.length > 0);
  if (!held) $('cta').textContent = books.length ? '+ Agregar otro libro' : 'Cargar los dos EPUB';
  $('books').innerHTML = [...books, DEMO].map(b => { const p = pos[b.id], pc = Math.round((p?.pc || 0) * 100); let c = `<span class="cv">${esc(b.title)}</span>`;
    if (b.cover) { const u = URL.createObjectURL(b.cover); urls.push(u); c = `<img class="cv" src="${u}" alt="">`; }
    return `<div class="bk"><button data-o="${esc(b.id)}"><span class="shelf"><span class="tome">${c}${p ? `<i>${pc}%</i>` : ''}</span></span><b>${esc(b.title)}</b><small>${esc(b.titleEs || '')}</small></button>${b.demo ? '' : `<button class="ib" data-d="${esc(b.id)}" aria-label="Quitar ${esc(b.title)}">${X}</button>`}</div>`; }).join('');
  $('vocN').textContent = live().length;
}
let arm = null;
$('books').onclick = async e => {
  const o = e.target.closest('[data-o]'), d = e.target.closest('[data-d]');
  if (o) openBook([...books, DEMO].find(b => b.id === o.dataset.o));
  if (d) { const id = d.dataset.d; if (arm !== id) { arm = id; return say('Tocá otra vez el tacho para quitar el libro de este teléfono.'); }
    arm = null; books = books.filter(b => b.id !== id); await tx('readwrite', s => s.delete(id)).catch(() => {}); say(''); library(); }
};
function say(t) { $('msg').textContent = t; $('msg').hidden = !t; }
function prog(t, p) { $('prog').hidden = t === null; if (t !== null) { $('step').textContent = t; $('pbar').style.width = p * 100 + '%'; } }

// ---------- carga ----------
let held = null, busy = false;
$('file').onchange = async e => {
  const fs = [...e.target.files]; e.target.value = ''; if (!fs.length || busy) return;
  busy = true; say('');
  try {
    if (!window.JSZip) throw Error('No se pudo cargar el lector de EPUB. Revisá la conexión y volvé a abrir la app.');
    const got = held ? [held] : [];
    for (const f of fs.slice(0, 2)) { prog(`Abriendo ${f.name}`, .03); await new Promise(r => setTimeout(r, 30)); got.push(await Epub.open(f)); }
    const en = got.findLast(b => b.lang === 'en'), es = got.findLast(b => b.lang === 'es');
    if (!en || !es) { held = en || es; prog(null); $('cta').textContent = en ? 'Elegir el EPUB en español' : 'Elegir el EPUB en inglés';
      say(`${got.length > 1 ? 'Los dos archivos están en el mismo idioma. ' : ''}Ya tengo «${held.title}» en ${en ? 'inglés' : 'español'}. Falta el mismo libro en ${en ? 'español' : 'inglés'}.`); return; }
    const r = await Align.run(en.blocks, es.blocks, p => prog(p < .55 ? 'Emparejando párrafos' : p < .65 ? 'Emparejando oraciones' : 'Armando el diccionario del libro', .06 + p * .92));
    const both = r.pairs.filter(p => p.x.some(x => x[0] && x[1])).length;
    const at = new Map(en.starts.map(s => [s.i, s.t])); // capítulos: los del libro en inglés
    let st = [...at].sort((a, b) => a[0] - b[0]).map(([a, t]) => ({ a, t }));
    st = st.filter((c, i) => i === st.length - 1 || en.blocks.slice(c.a, st[i + 1].a).join('').length > 200 || (st[i + 1].a = c.a, false));
    if (!st.length) st = [{ a: 0, t: en.title }]; st[0].a = 0;
    const pairs = r.pairs.map(p => ({ a: p.a, x: p.x, h: p.x.length === 1 && p.x[0][0].length < 60 && Align.plain(p.x[0][0]).length > 0 && !/[.,!?…”"’;]$/.test(Align.plain(p.x[0][0])) && !/^[“"—–-]/.test(p.x[0][0]) }));
    const b = { id: 'b' + [en.title, en.blocks.length, es.blocks.length].join('|').split('').reduce((h, c) => (h * 31 + c.charCodeAt()) >>> 0, 7).toString(36), title: en.title, titleEs: es.title, author: en.author || es.author, cover: en.cover || es.cover, chapters: st, pairs, dict: r.dict, at: Date.now() };
    held = null; prog(null);
    books = [b, ...books.filter(o => o.id !== b.id)];
    let saved = true; try { saved = await tx('readwrite', s => s.put(b)) !== null; navigator.storage?.persist?.().catch(() => {}); } catch { saved = false; }
    library();
    const pct = Math.round(both / r.pairs.length * 100);
    say(!saved ? 'Podés leerlo ahora, pero este navegador no deja guardarlo: habrá que cargarlo de nuevo la próxima vez.' : pct < 70 ? `Solo pude emparejar el ${pct}% de los párrafos. ¿Son dos versiones del mismo libro?` : '');
    if (saved && pct >= 70) openBook(b);
  } catch (x) { say(x.message || 'No se pudo leer el archivo.'); }
  finally { busy = false; prog(null); }
};

// ---------- lector ----------
const rd = $('rd'), scr = $('scr'), txt = $('txt');
let pg = 0, np = 1, here = { i: 0, f: 0 };
const paged = () => cfg.paged !== 0;
const chOf = i => { let c = 0; while (c + 1 < B.first.length && B.first[c + 1] <= i) c++; return c; };
function openBook(b) {
  B = b; dict = new Map(b.dict); loadDic(); rev = null; flip.clear();
  if (!b.first) { b.first = b.chapters.map(c => { const i = b.pairs.findIndex(p => p.a[0] >= c.a && p.a[1] > p.a[0]); return i < 0 ? b.pairs.length : i; }); b.first[0] = 0;
    b.cum = [0]; for (const p of b.pairs) b.cum.push(b.cum[b.cum.length - 1] + p.x.reduce((s, x) => s + x[0].length, 0)); }
  try { sessionStorage.setItem('open', b.id); } catch {}
  $('lib').hidden = true; rd.hidden = false; ui(false); theme();
  if ((cfg.hint || 0) < 2) { $('hint').hidden = false; rd.classList.add('nudge'); setCfg('hint', 2); }
  const p = pos[b.id], s = Math.max(0, b.chapters.findIndex(c => /prolog|pr[oó]logo|^(chapter |cap[ií]tulo )?(1|one|uno|i)\b/i.test(c.t)));
  go(Math.min(p?.i ?? b.first[s], b.pairs.length - 1), p?.f || 0);
}
const pick = (i, k) => ((i * 2654435761 + k * 40503) >>> 0) % 100 < cfg.mix ? 'en' : 'es';
const span = (k, l, t) => `<span data-x="${k}" data-l="${l}" lang="${l}" class="${l}">${rich(t.trim())}</span>`;
function para(i, langs) { // langs(k) → idioma de cada oración; \n marca párrafo nuevo
  const out = ['']; B.pairs[i].x.forEach((x, k) => { const l = langs(k); x[l === 'en' ? 0 : 1].split('\n').forEach((t, n) => {
    if (n && out[out.length - 1]) out.push(''); if (t.trim()) out[out.length - 1] += (out[out.length - 1] ? ' ' : '') + span(k, l, t); }); });
  return out.filter(Boolean);
}
function inner(i) {
  const p = B.pairs[i], m = cfg.mode, f = flip.has(i), P = (l, c = '') => l.map(t => `<p class="${c}">${t}</p>`).join('');
  if (m === 'dos') return P(para(i, () => 'en'), 'en') + P(para(i, () => 'es'), 'es');
  if (m === 'mix' && !f) return P(para(i, k => !p.x[k][0] || !p.x[k][1] || p.h ? 'en' : pick(i, k)));
  const l = m === 'es' ? (f ? 'en' : 'es') : (f ? 'es' : 'en'); return P(para(i, () => l));
}
const isOrn = p => /^[\s*·•⁂❦~—–_-]{1,12}$/.test(p.x.map(x => x[0]).join(''));
const isEpi = p => { let all = 0, it = 0; for (const x of p.x) { all += x[0].replace(/[^\p{L}]/gu, '').length; for (const m of x[0].matchAll(/\uE000([^\uE001]*)/g)) it += m[1].replace(/[^\p{L}]/gu, '').length; } return all > 0 && it / all > .85; };
function draw() {
  const a = B.first[ch], z = B.first[ch + 1] ?? B.pairs.length; let h = '', head = true, first = true;
  for (let i = a; i < z; i++) { const t = inner(i); if (!t) continue; const p = B.pairs[i]; let c = '';
    if (isOrn(p)) c = ' orn';
    else if (p.h) c = ' h' + (head && !B.pairs[i + 1]?.h ? ' last' : '');
    else { if (head && i - a < 8 && isEpi(p)) c = ' epi';
      else { // capitular solo si el capítulo empieza con una letra
        const s = t.replace(/<[^>]*>/g, ''); if (first && s.length > 90 && /^(\p{L}{2}|\p{L}\s)/u.test(s)) c = ' first'; first = head = false; } }
    h += `<div class="p${c}" data-i="${i}">${t}</div>`; }
  h += `<div class="nav">${ch ? '<button data-go="-1">Capítulo anterior</button>' : ''}${ch + 1 < B.chapters.length ? '<button data-go="1">Capítulo siguiente</button>' : ''}</div>`;
  stopTurn(); txt.className = 'tx' + (cfg.mode === 'es' ? ' only' : cfg.mode === 'dos' ? ' dos' : '');
  txt.innerHTML = h;
  $('chT').textContent = $('runT').textContent = B.chapters[ch].t;
  document.querySelectorAll('#modes button').forEach(b => b.setAttribute('aria-pressed', b.dataset.m === cfg.mode));
  $('mixr').hidden = cfg.mode !== 'mix'; $('mixl').textContent = `Inglés ${cfg.mix}%`; $('mix').value = cfg.mix;
  layout();
}
let step = 1;
function layout() { // medidas de página en píxeles enteros para que ninguna página quede corrida
  rd.classList.toggle('paged', paged()); rd.classList.toggle('just', cfg.just !== 0);
  const exact = scr.getBoundingClientRect().width, W = Math.floor(exact);
  const mx = Math.round(Math.max(cfg.mx, (W - 640) / 2)), cw = W - 2 * mx;
  rd.style.setProperty('--mx', mx + 'px'); rd.style.setProperty('--cw', cw + 'px'); rd.style.setProperty('--gap', 2 * mx + 'px');
  rd.style.setProperty('--left', mx + (exact - W) / 2 + 'px'); rd.style.setProperty('--lh', cfg.lh);
  step = W || 1; scr.scrollLeft = 0; txt.style.transform = ''; leafTxt = null; prepSoon();
  np = paged() ? Math.max(1, Math.round((txt.scrollWidth + 2 * mx) / step)) : 1;
}
const move = (el, n) => el.style.transform = n ? `translateX(${-n * step}px)` : '';
// ---------- pasar la hoja: se dobla siguiendo el dedo ----------
const leaf = $('leaf'), flap = $('flap'), shade = $('shade');
let leafTxt = null, turning = null;
const calm = () => matchMedia('(prefers-reduced-motion:reduce)').matches;
const parts = on => { leaf.style.opacity = on ? 1 : 0; flap.hidden = shade.hidden = !on; };
function prepLeaf() { if (!leafTxt) { leafTxt = txt.cloneNode(true); leafTxt.removeAttribute('id'); $('leafIn').replaceChildren(leafTxt); } }
let prepT; const prepSoon = () => { clearTimeout(prepT); prepT = setTimeout(() => B && !rd.hidden && paged() && !turning && prepLeaf(), 300); };
function showLeaf(n) { prepLeaf(); move(leafTxt, n); parts(true); } // copia de la página n, encima de la real
// k: 0 = hoja plana a la derecha, 1 = ya pasó a la izquierda. Solo mueve capas: no redibuja nada
function frames(k) {
  const W = turning.W ||= leaf.clientWidth, x = W * (1 - k), tx = v => `translateX(${v}px)`;
  return [[leaf, { transform: tx(x - W) }], [$('leafIn'), { transform: tx(W - x) }], [flap, { transform: `${tx(2 * x - W)} scaleX(${k})` }],
    [shade, { transform: tx(x), opacity: Math.min(1, (1 - k) * 4) }]];
}
function fold(k) { turning.k = k; for (const [el, css] of frames(k)) Object.assign(el.style, css); }
function startTurn(d) { // prepara la hoja; devuelve false si cambia de capítulo
  stopTurn(); const n = pg + d; if (n < 0 || n >= np) return false;
  if (d > 0) { showLeaf(pg); move(txt, n); turning = { d, n }; fold(0); }
  else { showLeaf(n); turning = { d, n }; fold(1); }
  return true;
}
function animate(to, done) {
  const t = turning, ms = 120 + 200 * Math.abs(to - t.k), end = frames(to); t.done = done;
  if (!leaf.animate) { fold(to); return stopTurn(); }
  t.anims = frames(t.k).map(([el, css], n) => el.animate([css, end[n][1]], { duration: ms, easing: 'cubic-bezier(.3,.55,.35,1)', fill: 'forwards' }));
  t.anims[0].onfinish = () => turning === t && stopTurn();
}
function stopTurn() { // termina en el acto la vuelta que esté en curso
  const t = turning; if (!t) return; turning = null;
  parts(false); t.done ? t.done() : move(txt, pg); t.anims?.forEach(a => a.cancel());
}
function endTurn(yes) { // completa o devuelve la hoja
  const { d, n } = turning, back = pg;
  animate((d > 0) === yes ? 1 : 0, () => setPage(yes ? n : back));
}
const lines = p => { const r = document.createRange(); r.selectNodeContents(p); return [...r.getClientRects()].filter(q => q.width > 1); };
function top() { // primer párrafo visible y cuánto se leyó de él
  const R = scr.getBoundingClientRect();
  if (paged()) {
    const P = txt.querySelectorAll('.p'); let a = 0, z = P.length;
    while (a < z) { const m = a + z >> 1, r = P[m].getClientRects(); r.length && r[r.length - 1].right > R.left + 2 ? z = m : a = m + 1; }
    for (let n = a; n < P.length; n++) { const L = lines(P[n]), k = L.findIndex(q => q.right > R.left + 2 && q.left < R.right - 2);
      if (k >= 0) return { i: +P[n].dataset.i, f: k / L.length }; if (L.length && L[0].left > R.right) break; }
  } else {
    for (const p of txt.querySelectorAll('.p')) { const r = p.getBoundingClientRect(); if (r.bottom > R.top + 10) return { i: +p.dataset.i, f: Math.max(0, (R.top + 8 - r.top) / r.height) }; }
  }
  return { i: (B.first[ch + 1] ?? B.pairs.length) - 1, f: 1 };
}
function setPage(n) {
  pg = Math.max(0, Math.min(np - 1, n)); scr.scrollLeft = 0; move(txt, pg); setTimeout(save, 0);
}
function go(i, f = 0, end) {
  ch = chOf(i); draw();
  let p = null; for (const e of txt.querySelectorAll('.p')) if (+e.dataset.i >= i) { p = e; break; }
  if (paged()) {
    let n = end ? np - 1 : 0;
    if (!end && p && (i !== B.first[ch] || f)) { const L = lines(p), q = L[Math.min(L.length - 1, Math.floor(f * L.length))];
      if (q) n = Math.floor((q.left - txt.getBoundingClientRect().left + 4) / step); }
    scr.scrollTop = 0; setPage(n);
  } else {
    scr.scrollLeft = 0; scr.scrollTop = end ? scr.scrollHeight : !p || (i === B.first[ch] && !f) ? 0 : p.offsetTop - scr.offsetTop + f * p.offsetHeight - 8; save();
  }
}
function turn(d) {
  $('hint').hidden = true;
  if (!paged()) { scr.scrollBy({ top: d * (scr.clientHeight - 60), behavior: 'smooth' }); return; }
  stopTurn();
  if (pg + d >= 0 && pg + d < np) { if (calm()) return setPage(pg + d); startTurn(d); return endTurn(true); }
  const i = d > 0 ? (ch + 1 < B.chapters.length ? B.first[ch + 1] : null) : (ch > 0 ? B.first[ch - 1] : null);
  if (i === null) return;
  if (calm()) return go(i, 0, d < 0);
  if (d > 0) { showLeaf(pg); const old = leaf.firstChild; go(i); leaf.replaceChildren(old); leafTxt = null; turning = { d, n: 0 }; parts(true); fold(0); animate(1, () => { leafTxt = null; move(txt, pg); prepSoon(); }); }
  else { go(i, 0, true); txt.animate([{ opacity: 0 }, { opacity: 1 }], 260); }
}
function save() {
  if (!B || rd.hidden) return; const t = top(); here = t;
  const last = ch === B.chapters.length - 1, end = last && (paged() ? pg === np - 1 : scr.scrollTop + scr.clientHeight > scr.scrollHeight - 20);
  const pc = end ? 1 : (B.cum[t.i] + t.f * (B.cum[t.i + 1] - B.cum[t.i])) / (B.cum[B.cum.length - 1] || 1);
  $('pl').firstElementChild.style.width = pc * 100 + '%';
  $('pgN').textContent = paged() ? `${pg + 1} de ${np}` : ''; $('pcN').textContent = Math.floor(pc * 100) + '%'; $('pct').textContent = `${Math.floor(pc * 100)}% del libro`;
  if (pos[B.id]?.i === t.i && pos[B.id].f === t.f) return;
  pos[B.id] = { i: t.i, f: t.f, pc, at: Date.now() }; ls.set('pos', pos); if (!B.demo) sync('p-' + B.id, pos[B.id]);
}
const again = () => { if (B && !rd.hidden) { const t = top(); go(t.i, t.f); } };
let st; scr.onscroll = () => { if (paged()) scr.scrollLeft = 0; else { clearTimeout(st); st = setTimeout(save, 200); } };
document.fonts?.addEventListener?.('loadingdone', () => B && !rd.hidden && go(here.i, here.f));
let rt; const ro = new ResizeObserver(() => { clearTimeout(rt); rt = setTimeout(() => B && !rd.hidden && go(here.i, here.f), 150); }); ro.observe(scr);
const setCfg = (k, v) => { cfg[k] = v; ls.set('cfg', cfg); };
function ui(on) { rd.classList.toggle('ui', on); $('drw').style.transform = ''; if (on) { $('hint').hidden = true; rd.classList.remove('nudge'); } }
// arrastrar la barra hacia abajo abre el menú; arrastrar el menú hacia arriba lo cierra
function dragger(el, opening) {
  let y0 = null, moved = 0;
  el.addEventListener('pointerdown', e => { y0 = e.clientY; moved = 0; el.setPointerCapture?.(e.pointerId); $('drw').classList.add('drag'); });
  el.addEventListener('pointermove', e => { if (y0 === null) return; const dy = e.clientY - y0, H = $('drw').offsetHeight; moved = Math.max(moved, Math.abs(dy));
    $('drw').style.transform = `translateY(${opening ? Math.min(0, -H + Math.max(0, dy)) : Math.min(0, dy)}px)`; });
  const end = e => { if (y0 === null) return; const dy = e.clientY - y0, H = $('drw').offsetHeight; y0 = null; $('drw').classList.remove('drag');
    ui(moved < 8 ? opening : opening ? dy > H * .25 : dy > -H * .25); };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
}
dragger($('run'), true); dragger($('grab'), false);
$('run').onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); ui(true); } };
$('foot').onclick = () => ui(true);
$('hint').onclick = () => { $('hint').hidden = true; rd.classList.remove('nudge'); };
$('modes').onclick = e => { const m = e.target.dataset.m; if (!m) return; const t = top(); flip.clear(); setCfg('mode', m); go(t.i, t.f); };
$('mix').oninput = e => { const t = top(); setCfg('mix', +e.target.value); go(t.i, t.f); };
$('back').onclick = () => { save(); rd.hidden = true; $('lib').hidden = false; B = null; try { sessionStorage.removeItem('open'); } catch {} library(); theme(); };
// toques: deslizar o bordes pasan página, palabra abre el diccionario, centro muestra el menú
let t0 = null, swiped = false;
scr.addEventListener('pointerdown', e => { t0 = { x: e.clientX, y: e.clientY, at: e.timeStamp }; swiped = false; });
scr.addEventListener('pointermove', e => {
  if (!t0 || !paged() || rd.classList.contains('ui')) return; const dx = e.clientX - t0.x, dy = e.clientY - t0.y;
  if (!t0.drag) { if (Math.abs(dx) < 14 || Math.abs(dx) < Math.abs(dy) * 1.2) return;
    t0.d = dx < 0 ? 1 : -1; t0.drag = !calm() && startTurn(t0.d) ? 'leaf' : 'jump'; swiped = true; try { scr.setPointerCapture(e.pointerId); } catch {} }
  if (t0.drag === 'leaf' && turning) { const k = Math.max(0, Math.min(1, -dx * t0.d / (step * .85))); fold(t0.d > 0 ? k : 1 - k); }
});
const drop = e => { if (!t0) return; const { d, drag, x, at } = t0, dx = e.clientX - x; t0 = null; if (!drag) return;
  const far = -dx * d, yes = e.type !== 'pointercancel' && (far > step * .22 || (far > 30 && e.timeStamp - at < 350));
  if (drag === 'leaf') { if (turning) endTurn(yes); } else if (yes) turn(d); };
scr.addEventListener('pointerup', drop); scr.addEventListener('pointercancel', drop);
scr.addEventListener('click', e => {
  if (swiped) return; const g = e.target.closest('[data-go]'); if (g) return go(B.first[ch + +g.dataset.go]);
  if (rd.classList.contains('ui')) return ui(false);
  const R = scr.getBoundingClientRect(), x = (e.clientX - R.left) / R.width;
  if (paged() && (x < .14 || x > .86)) return turn(x < .14 ? -1 : 1);
  const box = e.target.closest('.p'), w = e.target.closest('[data-x]');
  if (box && w && word(e, w, +box.dataset.i)) return;
  if (box) return;
  $('hint').hidden = true; ui(true);
});
addEventListener('keydown', e => { if (!B || rd.hidden || !$('veil').hidden || document.querySelector('.sh:not([hidden])')) return;
  if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') { e.preventDefault(); turn(1); } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); turn(-1); } });
function toggle(i) { const t = top(); flip.has(i) ? flip.delete(i) : flip.add(i); go(t.i, t.f); }

// ---------- diccionario (Wiktionary, en el archivo dict.json) ----------
let DIC = null, dicP = null;
const loadDic = () => dicP ||= fetch('dict.json').then(r => { if (!r.ok) throw 0; return r.json(); }).then(j => DIC = j).catch(() => { dicP = null; });
const RULES = [['ies', 'y'], ['ied', 'y'], ['ier', 'y'], ['iest', 'y'], ['ves', 'f'], ['ves', 'fe'], ['men', 'man'], ['es', 'e'], ['es', ''], ['s', ''], ['ed', 'e'], ['ed', ''], ['ing', 'e'], ['ing', ''], ['er', 'e'], ['er', ''], ['est', 'e'], ['est', ''], ['ly', ''], ['ily', 'y']];
function bases(k) { // la palabra y sus formas base que están en el diccionario
  const d = DIC.d, out = [];
  const add = w => { if (d[w] && !out.includes(w)) out.push(w); };
  if (DIC.x[k]) add(DIC.x[k]);
  for (const [a, b] of RULES) if (k.length > a.length + 1 && k.endsWith(a)) { const st = k.slice(0, -a.length);
    if (!d[k] || /^(ed|ing|s|es|ies|ied)$/.test(a)) { add(st + b); if (!b && /([b-df-hj-np-tv-z])\1$/.test(st)) add(st.slice(0, -1)); } }
  if (d[k]) out.splice(out.length && DIC.x[k] ? 1 : 0, 0, k);
  return out;
}
function lookup(w, next) {
  let k = w.toLowerCase().replace(/’/g, "'").replace(/'s$/, ''); if (/n't$/.test(k)) k = k.replace(/n't$/, '');
  const B = bases(k), d = DIC.d, phr = [];
  for (const b of [k, ...B]) for (let n = Math.min(3, next.length); n >= 1; n--) { const p = [b, ...next.slice(0, n)].join(' ');
    if (d[p] && !phr.includes(p)) phr.push(p); }
  const vb = /(ed|ing)$/.test(k) || (DIC.x[k] && !/s$/.test(k));
  const order = (e, l) => e === k || !vb ? l : [...l.filter(q => q[0] === 'verbo'), ...l.filter(q => q[0] !== 'verbo')];
  const ordE = (e, l) => e === k || !vb ? l : [...l.filter(q => q[0] === 'verb'), ...l.filter(q => q[0] !== 'verb')];
  return [...phr.slice(0, 2), ...B].slice(0, 3).map(e => ({ w: e, s: order(e, d[e]).slice(0, 4), en: DIC.e?.[e] && ordE(e, DIC.e[e]).slice(0, 4), base: e !== k && !e.includes(' ') }));
}
function dicHtml(r) {
  const en = cfg.dl === 'en', sw = `<div class="dl" role="group" aria-label="Idioma del diccionario"><button data-dl="es" aria-pressed="${!en}">Español</button><button data-dl="en" aria-pressed="${en}">English</button></div>`;
  return sw + r.map(e => { const L = en && e.en ? e.en : e.s, miss = en && !e.en;
    return `<div class="de"${en && !miss ? ' lang="en"' : ''}><b>${esc(e.w)}${e.base ? ` <small>· ${en ? 'base form of' : 'forma base de'} «${esc(cur.w)}»</small>` : ''}</b>${miss ? '<small class="nm">No English definition; showing Spanish.</small>' : ''}<ol>${L.map(([p, t, x]) => `<li><i>${esc(p)}</i>${esc(t)}${x ? `<span class="ex">“${esc(x)}”</span>` : ''}</li>`).join('')}</ol></div>`; }).join('');
}
$('wD').onclick = e => { const b = e.target.closest('[data-dl]'); if (b && cur) { setCfg('dl', b.dataset.dl); $('wD').innerHTML = dicHtml(cur.dic); } };
function fillDic() {
  if (!cur || cur.l !== 'en') { $('wD').innerHTML = ''; return; }
  if (!DIC) { $('wD').innerHTML = '<p class="de" style="color:var(--mut)">Cargando diccionario…</p>'; const c = cur; loadDic().then(() => { if (cur === c) { fillDic(); bookGl(); } else if (!DIC) $('wD').innerHTML = ''; }); return; }
  cur.dic = lookup(cur.w, cur.next); $('wD').innerHTML = cur.dic.length ? dicHtml(cur.dic) : '';
}
function bookGl() {
  const s = cur.g, d = cur.dic?.length;
  $('wG').innerHTML = s.length ? `<small class="lb">${d ? 'En este libro' : 'Traducción en este libro'}</small>${esc(s.join(', '))}` : d || (cur.l === 'en' && !DIC) ? '' : '<small>No está en el diccionario; mirá la oración.</small>';
}

// ---------- palabra ----------
function word(e, x, i) {
  let n, o; if (document.caretRangeFromPoint) { const r = document.caretRangeFromPoint(e.clientX, e.clientY); n = r?.startContainer; o = r?.startOffset; }
  else if (document.caretPositionFromPoint) { const r = document.caretPositionFromPoint(e.clientX, e.clientY); n = r?.offsetNode; o = r?.offset; }
  if (n?.nodeType !== 3 || !x.contains(n)) return false;
  const L = /[\p{L}\p{M}'’-]/u, t = n.data; let a = o, z = o; while (a && L.test(t[a - 1])) a--; while (z < t.length && L.test(t[z])) z++;
  const w = t.slice(a, z).replace(/^['’-]+|['’-]+$/g, ''); if (!w) return false;
  const rg = document.createRange(); rg.setStart(x, 0); rg.setEnd(n, z); const next = (Align.words(x.textContent.slice(rg.toString().length)) || []).slice(0, 3);
  const l = x.dataset.l, k = +x.dataset.x, [en, es] = B.pairs[i].x[k];
  if (l === 'es' && !rev) { rev = new Map(); for (const [E, g] of dict) for (const [s, p] of g) { if (!rev.has(s)) rev.set(s, []); rev.get(s).push([E, p]); } for (const g of rev.values()) g.sort((a, b) => b[1] - a[1]).splice(3); }
  const key = w.toLowerCase().replace(/’/g, "'"), D = l === 'en' ? dict : rev, other = Align.plain(l === 'en' ? es : en).trim();
  let g = D.get(key) || D.get(key.replace(/'s$/, '')) || []; const inS = new Set(Align.words(other));
  g = [...g].sort((a, b) => inS.has(b[0]) - inS.has(a[0]));
  const strong = g.filter(q => inS.has(q[0]) || q[1] > .3).map(q => q[0]);
  cur = { w, l, i, k, next, en: Align.plain(en).trim(), es: Align.plain(es).trim(), g: strong };
  document.querySelectorAll('.hit').forEach(h => h.classList.remove('hit'));
  x.closest('.p').querySelectorAll(`[data-x="${k}"]`).forEach(h => h.classList.add('hit'));
  $('wW').textContent = w; $('wW').lang = l;
  fillDic(); bookGl();
  const hit = g.filter(q => inS.has(q[0])).map(q => q[0]);
  $('wT').innerHTML = other ? esc(other).replace(/[\p{L}\d]+/gu, m => hit.includes(m.toLowerCase()) ? `<mark>${m}</mark>` : m) : 'Esta oración no está en la otra edición.';
  $('wSave').hidden = l !== 'en'; saveLbl();
  const v = tts || (window.speechSynthesis && window.SpeechSynthesisUtterance); $('wSay').hidden = !v || l !== 'en'; $('wSayS').hidden = !v || !cur.en;
  $('wP').hidden = cfg.mode === 'dos' || !other; $('wP').textContent = flip.has(i) ? 'Volver el párrafo' : `Párrafo en ${l === 'en' ? 'español' : 'inglés'}`;
  $('wAI').hidden = !ai; $('ai').hidden = true; ctl?.abort(); sheet('wS'); return true;
}
const vkey = () => cur.w.toLowerCase().replace(/’/g, "'");
const saveLbl = () => { const v = voc[vkey()]; $('wSave').textContent = v && !v.del ? 'Guardada ✓' : 'Guardar'; };
function putVoc(w, v) { voc[w] = v; ls.set('voc', voc); sync(wid(w), v); }
$('wSave').onclick = () => { const w = vkey(), v = voc[w]; putVoc(w, v && !v.del ? { ...v, del: true, at: Date.now() } : { w, g: cur.g.join(', ') || (cur.dic?.[0]?.s.slice(0, 2).map(q => q[1]).join('; ') ?? ''), en: cur.en, es: cur.es, at: Date.now() }); saveLbl(); };
$('wP').onclick = () => { toggle(cur.i); close(); };
async function speak(t) {
  if (tts) { try { await tts.speak(t.slice(0, 1900), { rate: cfg.rate, language: 'en' }); } catch (x) { if (x?.code === 'not_granted') { $('wSay').hidden = $('wSayS').hidden = true; } } return; }
  const u = new SpeechSynthesisUtterance(t); u.lang = 'en-US'; u.rate = cfg.rate; speechSynthesis.cancel(); speechSynthesis.speak(u);
}
$('wSay').onclick = () => speak(cur.w); $('wSayS').onclick = () => speak(cur.en);
let ctl; $('wAI').onclick = async () => {
  const el = $('ai'), c = ctl = new AbortController(); el.hidden = false; el.textContent = 'Pensando…';
  try { const r = await ai(`Ayudás a un hispanohablante a aprender inglés leyendo una novela. Explicale en español, en no más de 70 palabras y sin markdown, la palabra "${cur.w}" tal como se usa en esta oración: significado aquí, forma base si está conjugada, y si es parte de una expresión o phrasal verb. Terminá con un ejemplo corto nuevo en inglés.\nOración: ${cur.en}\nTraducción publicada: ${cur.es}`, { signal: c.signal, onText: ({ text }) => { if (c === ctl) el.textContent = text; } });
    if (c === ctl) el.textContent = r.text; }
  catch (x) { if (c !== ctl || c.signal.aborted) return; el.textContent = x?.code === 'rate_limited' ? 'Llegaste al límite por ahora. Probá más tarde.' : 'No se pudo pedir la explicación.'; if (x?.code === 'not_granted') $('wAI').hidden = true; }
};

// ---------- paneles ----------
function sheet(id) { close(); $(id).hidden = false; $(id).scrollTop = 0; $('veil').hidden = id === 'wS'; }
function close() { document.querySelectorAll('.sh').forEach(s => s.hidden = true); $('veil').hidden = true; }
const shut = () => { close(); ctl?.abort(); tts?.stop?.(); document.querySelectorAll('.hit').forEach(h => h.classList.remove('hit')); };
$('veil').onclick = shut; document.querySelectorAll('[data-close]').forEach(b => b.onclick = shut); addEventListener('keydown', e => e.key === 'Escape' && shut());
function chapters() { $('cL').innerHTML = B.chapters.map((c, i) => `<button class="ro" data-p="${B.first[i]}"${i === ch ? ' aria-current="true"' : ''}>${esc(c.t)}</button>`).join(''); }
$('chT').onclick = () => { $('q').value = ''; chapters(); sheet('cS'); $('cL').querySelector('[aria-current]')?.scrollIntoView({ block: 'center' }); };
let qt; $('q').oninput = () => { clearTimeout(qt); qt = setTimeout(() => {
  const f = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''), q = f($('q').value.trim()); if (q.length < 3) return chapters();
  const r = []; for (let i = 0; i < B.pairs.length && r.length < 60; i++) for (const x of B.pairs[i].x) { const s = x.map(Align.plain); if (f(s[0]).includes(q) || f(s[1]).includes(q)) { r.push([i, s]); break; } }
  $('cL').innerHTML = r.length ? r.map(([i, s]) => `<button class="ro" data-p="${i}">${esc(s[0].slice(0, 140))}<small>${esc(s[1].slice(0, 140))}</small></button>`).join('') : '<p>No aparece en el libro.</p>'; }, 250); };
$('cL').onclick = e => { const b = e.target.closest('[data-p]'); if (b) { shut(); ui(false); go(+b.dataset.p); } };
const FONTS = [['Literata', 'Literata'], ['EB Garamond', 'Garamond'], ['Lora', 'Lora'], ['Merriweather', 'Merriweather'], ['Crimson Pro', 'Crimson'], ['Atkinson Hyperlegible', 'Atkinson'], ['', 'Del teléfono']];
const addFont = f => f ? Promise.race([Promise.all(['400', '700', 'italic 400'].map(w => document.fonts.load(`${w} 16px "${f}"`))), new Promise(r => setTimeout(r, 3000))]).catch(() => {}) : Promise.resolve();
const ffOf = f => f ? `"${f}"` : (/iPhone|iPad|Mac/.test(navigator.userAgent) ? '"Iowan Old Style","Palatino"' : 'Georgia');
function look() { const r = document.documentElement; cfg.tone ? r.dataset.tone = cfg.tone : delete r.dataset.tone; r.style.setProperty('--fs', cfg.fs + 'px'); r.style.setProperty('--ff', ffOf(cfg.font)); $('fs').value = cfg.fs;
  const pr = (id, v) => document.querySelectorAll(`#${id} [data-v]`).forEach(b => b.setAttribute('aria-pressed', +b.dataset.v === v));
  pr('lhs', cfg.lh); pr('mxs', cfg.mx); pr('jus', cfg.just); pr('pgs', cfg.paged);
  document.querySelectorAll('[data-font]').forEach(b => b.setAttribute('aria-pressed', b.dataset.font === cfg.font));
  document.querySelectorAll('[data-t]').forEach(b => b.setAttribute('aria-pressed', b.dataset.t === cfg.tone)); document.querySelectorAll('[data-r]').forEach(b => b.setAttribute('aria-pressed', +b.dataset.r === cfg.rate)); theme(); }
// ---------- claro u oscuro ----------
const SUN = '<svg class="i" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/></svg>';
const MOON = '<svg class="i" viewBox="0 0 24 24"><path d="M20 14.5A8.5 8.5 0 019.500 4a8.500 8.500 0 1010.500 10.500z"/></svg>';
const sysDark = matchMedia('(prefers-color-scheme:dark)');
function dark() { const d = document.documentElement.dataset; return d.tone ? d.tone === 'noche' : d.theme ? d.theme === 'dark' : sysDark.matches; }
function theme() { // el botón muestra a qué modo se pasa
  const d = dark(), name = d ? 'Claro' : 'Oscuro';
  for (const b of document.querySelectorAll('.tg')) { b.innerHTML = (d ? SUN : MOON) + (b.id === 'tgL' ? `<span>${name}</span>` : ''); b.setAttribute('aria-label', 'Modo ' + name.toLowerCase()); }
  const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = $('lib').hidden ? (d ? '#07191b' : '#163f43') : (d ? '#24575c' : '#fffbf1');
}
document.querySelectorAll('.tg').forEach(b => b.onclick = () => {
  if (!dark()) { setCfg('light', cfg.tone); setCfg('tone', 'noche'); } else setCfg('tone', cfg.light === 'sepia' ? 'sepia' : 'claro');
  look();
});
sysDark.addEventListener?.('change', theme);
new MutationObserver(theme).observe(document.documentElement, { attributeFilter: ['data-theme'] });
$('fonts').innerHTML = FONTS.map(([f, n]) => `<button class="ch" data-font="${f}" style="font-family:${ffOf(f).replace(/"/g, "'")},serif;font-weight:400;font-size:17px">${n}</button>`).join('');
let previewed = false;
$('aa').onclick = () => { sheet('aS'); if (!previewed) { previewed = true; FONTS.forEach(([f]) => f && document.fonts.load(`16px "${f}"`).catch(() => {})); } };
$('fonts').onclick = async e => { const b = e.target.closest('[data-font]'); if (!b) return; const t = top(); setCfg('font', b.dataset.font); look(); await addFont(cfg.font); go(t.i, t.f); };
const opt = (id, k) => $(id).onclick = e => { const b = e.target.closest('[data-v]'); if (!b) return; const t = top(); setCfg(k, +b.dataset.v); look(); go(t.i, t.f); };
opt('lhs', 'lh'); opt('mxs', 'mx'); opt('jus', 'just'); opt('pgs', 'paged');
$('fs').oninput = e => { const t = top(); setCfg('fs', +e.target.value); look(); go(t.i, t.f); };
$('tones').onclick = e => { if (e.target.dataset.t !== undefined) { setCfg('tone', e.target.dataset.t); look(); } };
$('rates').onclick = e => { if (e.target.dataset.r) { setCfg('rate', +e.target.dataset.r); look(); } };
function vocab() { const l = live(); $('vH').textContent = l.length ? 'Pensá qué significa y tocá la palabra para comprobarlo.' : 'Todavía no hay ninguna. Mientras leés, tocá una palabra en inglés y elegí Guardar.';
  $('vL').innerHTML = l.map(v => `<div class="vo"><button data-v><b>${esc(v.w)}</b><small>${esc(v.en)}</small><span hidden><span class="gl">${esc(v.g)}</span><small>${esc(v.es)}</small></span></button><button class="ib" data-del="${esc(v.w)}" aria-label="Quitar ${esc(v.w)}">${X}</button></div>`).join(''); }
$('vocBtn').onclick = () => { vocab(); sheet('vS'); };
$('vL').onclick = e => { const d = e.target.closest('[data-del]'), v = e.target.closest('[data-v]'); if (d) { const w = d.dataset.del; putVoc(w, { ...voc[w], del: true, at: Date.now() }); vocab(); library(); } else if (v) { const s = v.querySelector('span'); s.hidden = !s.hidden; } };
addEventListener('visibilitychange', () => document.hidden && save());

look(); addFont(cfg.font).then(again); library();
tx('readonly', s => s.getAll()).catch(() => null).then(r => { books = (r || []).sort((a, b) => b.at - a.at); library();
  let o; try { o = sessionStorage.getItem('open'); } catch {} const b = [...books, DEMO].find(b => b.id === o); if (b && !B) openBook(b); });
cloud();
}
