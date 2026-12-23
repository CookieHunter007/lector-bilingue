// Motor de emparejado: une párrafos y oraciones de dos traducciones del mismo libro
// y aprende un glosario inglés→español a partir de esas parejas. No usa red.
const Align = (() => {
  const I0 = '\uE000', I1 = '\uE001'; // marcas de cursiva dentro del texto
  const plain = t => t.replace(/[\uE000\uE001]/g, '');
  const norm = w => w.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const words = t => plain(t).toLowerCase().replace(/’/g, "'").match(/[\p{L}]+(?:'[\p{L}]+)*|\d+/gu) || [];
  const breathe = () => new Promise(r => setTimeout(r));
  const STOP_ES = new Set('de la el que y a en un una los las se no con por su lo al del es le para como más o pero sus me ya si sin sobre este esta era había ha he muy te mi tu nos fue ser son eso esto ese esa él ella ellos cuando también hasta donde quien desde todo nada qué cómo estaba tenía hacia entonces uno'.split(' '));
  const STOP_EN = new Set("the of and a an to in that it is was he she his her him they them their we you i my your our be been were are at on for with as by from this these those not no but or if so had have has do did does would could should will can may might must than then there here what when who how which all any some one up out into over just about it's don't didn't i'm you're he'd she'd that's its me us".split(' '));

  // ---------- idioma ----------
  function lang(sample) {
    const n = re => (sample.match(re) || []).length;
    return n(/\b(the|and|was|with|that)\b/gi) > n(/\b(que|los|una|con|por|del)\b/gi) ? 'en' : 'es';
  }

  // ---------- oraciones ----------
  const ABBR = /(?:^|[\s(“"«])(?:Mr|Mrs|Ms|Dr|St|Sr|Sra|Srta|Ud|Uds|Prof|Lt|Capt|Gen|etc|vs|[A-Z])\.$/;
  function sentences(t) {
    const re = /[.!?…]+[»”"’')\]\uE001]*\s+(?=[\uE000“"«‘'¡¿—–\-\s]*[A-ZÁÉÍÓÚÑÜ¡¿])/g, out = [];
    let a = 0, m;
    while ((m = re.exec(t))) {
      const end = m.index + m[0].length, s = t.slice(a, end);
      if (ABBR.test(plain(s.trimEnd()))) continue;
      out.push(s.trim()); a = end;
    }
    if (a < t.length) out.push(t.slice(a).trim());
    let open = false; // una cursiva que cruza oraciones se cierra y se reabre
    return out.filter(Boolean).map(s => {
      if (open) s = I0 + s;
      open = s.lastIndexOf(I0) > s.lastIndexOf(I1);
      return open ? s + I1 : s;
    });
  }

  // ---------- rasgos ----------
  const stem = w => norm(w).slice(0, 5);
  function marks(t, set) {
    const p = plain(t);
    if (/^[“"«—–\-]/.test(p)) set.add('#d');
    if (p.includes('?')) set.add('#q');
    if (p.includes('!')) set.add('#x');
    if (/^\uE000[^\uE001]*\uE001?.?$/.test(t)) set.add('#i');
  }
  function item(t, dict) {
    const st = new Set();
    for (const w of words(t)) {
      if (w.length > 3 || /\d/.test(w)) st.add(stem(w));
      if (dict && dict.has(w)) for (const [e] of dict.get(w)) if (e.length > 3) st.add(stem(e));
    }
    marks(t, st);
    return { n: plain(t).length, st };
  }

  // ---------- programación dinámica ----------
  const MOVES = [[1, 1, 0], [1, 0, 0], [0, 1, 0], [2, 1, 3], [1, 2, 3], [3, 1, 5.5], [1, 3, 5.5], [2, 2, 6.5], [4, 1, 8], [1, 4, 8]];
  function dp(A, B, idf, ratio, skip) {
    const n = A.length, m = B.length;
    if (!n || !m) return [[0, n, 0, m]].filter(b => b[1] || b[3]);
    const band = n * m < 3e6 ? m + 1 : Math.max(250, Math.ceil(m * .08));
    const W = Math.min(m + 1, 2 * band + 1);
    const lo = i => Math.max(0, Math.min(m + 1 - W, Math.round(i * m / n) - (W >> 1)));
    const sh = new Float32Array((n + 1) * W), cost = new Float32Array((n + 1) * W).fill(1e9), mv = new Uint8Array((n + 1) * W);
    const wB = new Float32Array(m), inv = new Map();
    for (let j = 0; j < m; j++) for (const s of B[j].st) {
      const w = idf(s); wB[j] += w;
      let l = inv.get(s); if (!l) inv.set(s, l = []); l.push(j);
    }
    for (let i = 0; i < n; i++) { const L = lo(i + 1); // sh[i+1][j+1]
      for (const s of A[i].st) { const l = inv.get(s); if (l) { const w = idf(s);
        for (const j of l) { const k = j + 1 - L; if (k >= 0 && k < W) sh[(i + 1) * W + k] += w; } } } }
    const S = (i, j) => { const k = j - lo(i); return k < 0 || k >= W ? 0 : sh[i * W + k]; };
    cost[0] = 0;
    for (let i = 0; i <= n; i++) { const L = lo(i);
      for (let k = 0; k < W; k++) { const j = L + k; let best = i + j ? 1e9 : 0, bm = 0;
        for (let q = 0; q < MOVES.length; q++) {
          const [a, b, pen] = MOVES[q], pi = i - a, pj = j - b;
          if (pi < 0 || pj < 0) continue;
          const pk = pj - lo(pi); if (pk < 0 || pk >= W) continue;
          let c = cost[pi * W + pk]; if (c >= best) continue;
          if (!a || !b) c += skip;
          else {
            let la = 0, lb = 0, w = 0, s = 0;
            for (let x = 0; x < a; x++) la += A[pi + x].n;
            for (let y = 0; y < b; y++) { lb += B[pj + y].n; w += wB[pj + y]; }
            for (let x = 1; x <= a; x++) for (let y = 1; y <= b; y++) s += S(pi + x, pj + y);
            la *= ratio;
            const z = (lb - la) / Math.sqrt(5 * (la + lb) / 2 + 12);
            c += pen + Math.min(z * z * .5, 14) + 5 * (1 - Math.min(1, 1.6 * s / (w + 3)));
          }
          if (c < best) { best = c; bm = q; }
        }
        cost[i * W + k] = best; mv[i * W + k] = bm;
      } }
    const out = [];
    for (let i = n, j = m; i || j;) { const [a, b] = MOVES[mv[i * W + j - lo(i)]]; out.push([i - a, i, j - b, j]); i -= a; j -= b; }
    return out.reverse();
  }

  // ---------- números de capítulo como anclas ----------
  const NUM = {};
  'one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty'.split(' ').forEach((w, i) => NUM[w] = i + 1);
  'uno dos tres cuatro cinco seis siete ocho nueve diez once doce trece catorce quince dieciseis diecisiete dieciocho diecinueve veinte'.split(' ').forEach((w, i) => NUM[w] = i + 1);
  'primero segundo tercero cuarto quinto sexto septimo octavo noveno decimo'.split(' ').forEach((w, i) => NUM[w] = i + 1);
  function roman(s) { const v = { i: 1, v: 5, x: 10, l: 50, c: 100 }; let t = 0; for (let i = 0; i < s.length; i++) t += v[s[i]] < (v[s[i + 1]] || 0) ? -v[s[i]] : v[s[i]]; return t; }
  function chapterNo(t) {
    if (t.length > 60) return 0;
    const m = norm(plain(t)).trim().match(/^(chapter|capitulo)?\s*([a-z]+|\d{1,3})\b\s*([.:\-–—].*)?$/);
    if (!m) return 0;
    if (/^\d/.test(m[2])) return +m[2];
    if (NUM[m[2]] && (m[1] || !m[3])) return NUM[m[2]];
    return /^[ivxlc]+$/.test(m[2]) ? roman(m[2]) : 0;
  }
  function chain(bl) { // la serie 1, 2, 3… más larga, con texto de por medio (descarta índices)
    const c = []; bl.forEach((b, i) => { const n = chapterNo(b); if (n) c.push([n, i]); });
    let best = [];
    c.forEach(([n0, i0], s) => { if (n0 !== 1) return;
      const r = [i0]; for (const [n, i] of c.slice(s + 1)) if (n === r.length + 1 && i - r[r.length - 1] > 5) r.push(i);
      if (r.length > best.length) best = r; });
    return best;
  }

  // ---------- IBM modelo 1: qué palabra traduce a cuál ----------
  async function learn(pairs, iters, tick) {
    const E = new Map(), S = new Map(), eN = [], id = (m, w) => { let i = m.get(w); if (i === undefined) m.set(w, i = m.size); return i; };
    id(E, '');
    const P = pairs.map(([a, b]) => [[0, ...a.map(w => id(E, w))], b.map(w => id(S, w))]);
    const cell = new Map(), V = S.size; let tot = 0;
    for (const [a, b] of P) { tot += a.length * b.length; for (const e of a) eN[e] = (eN[e] || 0) + 1; }
    const ix = new Int32Array(tot), ce = [], cs = []; let q = 0, k = 0;
    for (const [a, b] of P) { for (const s of b) for (const e of a) { const key = e * V + s; let c = cell.get(key); if (c === undefined) { cell.set(key, c = ce.length); ce.push(e); cs.push(s); } ix[q++] = c; } if (!(++k % 2500)) await breathe(); }
    const C = ce.length; let t = new Float32Array(C).fill(1);
    for (let it = 0; it < iters; it++) {
      const n = new Float32Array(C), sum = new Float32Array(E.size); q = 0;
      for (const [a, b] of P) for (let y = 0; y < b.length; y++) {
        let z = 0; for (let x = 0; x < a.length; x++) z += t[ix[q + x]];
        for (let x = 0; x < a.length; x++) n[ix[q + x]] += t[ix[q + x]] / z; q += a.length; }
      for (let c = 0; c < C; c++) sum[ce[c]] += n[c];
      for (let c = 0; c < C; c++) t[c] = n[c] / sum[ce[c]];
      tick && tick(it / iters); await breathe();
    }
    const en = [...E.keys()], es = [...S.keys()], d = new Map();
    for (let c = 0; c < C; c++) if (t[c] > .1 && ce[c] && eN[ce[c]] > 1) {
      const w = en[ce[c]], s = es[cs[c]];
      if (STOP_ES.has(s) && !STOP_EN.has(w)) continue;
      let l = d.get(w); if (!l) d.set(w, l = []); l.push([s, +t[c].toFixed(2)]);
    }
    for (const [w, l] of d) d.set(w, l.sort((a, b) => b[1] - a[1]).slice(0, 3));
    return d;
  }

  // en, es: listas de párrafos. Devuelve {pairs:[{a:[i0,i1], x:[[en,es],…]}], dict}
  async function run(en, es, tick = () => {}) {
    const len = l => l.reduce((s, t) => s + plain(t).length, 0);
    const ca = chain(en), cb = chain(es), k = Math.min(ca.length, cb.length);
    const cutA = [0, ...(k > 1 ? ca.slice(0, k) : []), en.length], cutB = [0, ...(k > 1 ? cb.slice(0, k) : []), es.length];
    const ratio = k > 2 ? len(es.slice(cb[0], cb[k - 1])) / len(en.slice(ca[0], ca[k - 1])) : len(es) / len(en);
    const mkIdf = B => { const df = new Map(); for (const b of B) for (const s of b.st) df.set(s, (df.get(s) || 0) + 1);
      return s => Math.min(6, Math.log((B.length + 1) / (df.get(s) || 1))); };
    async function paras(dict, base) {
      const A = en.map(t => item(t, dict)), B = es.map(t => item(t)), idf = mkIdf(B), out = [];
      for (let c = 0; c + 1 < cutA.length; c++) {
        for (const [a, b, x, y] of dp(A.slice(cutA[c], cutA[c + 1]), B.slice(cutB[c], cutB[c + 1]), idf, ratio, 4.6))
          out.push([a + cutA[c], b + cutA[c], x + cutB[c], y + cutB[c]]);
        tick(base + .2 * c / cutA.length); await breathe();
      }
      return { out, idf };
    }
    let { out } = await paras(null, 0);
    const wp = (a, b) => [words(a), words(b)], small = ([a, b]) => a.length && b.length && a.length < 45 && b.length < 45;
    const first = await learn(out.filter(b => b[1] - b[0] === 1 && b[3] - b[2] === 1).map(b => wp(en[b[0]], es[b[2]])).filter(small), 5, p => tick(.2 + .15 * p));
    const second = await paras(first, .35); out = second.out;
    const split = l => l.flatMap((t, i) => sentences(t).map((s, k) => i && !k ? '\n' + s : s));
    const pairs = []; let q = 0;
    for (const [a, b, c, d] of out) {
      const A = split(en.slice(a, b)), B = split(es.slice(c, d)); let x;
      if (!A.length || !B.length) x = A.length ? A.map(s => [s, '']) : B.map(s => ['', s]);
      else if (A.length === 1 || B.length === 1) x = [[A.join(' '), B.join(' ')]];
      else x = dp(A.map(t => item(t, first)), B.map(t => item(t)), second.idf, ratio, 5.5).map(([i, j, u, v]) => [A.slice(i, j).join(' '), B.slice(u, v).join(' ')]);
      if (x.length && (A.length || B.length)) pairs.push({ a: [a, b], x });
      if (!(++q % 400)) { tick(.55 + .1 * q / out.length); await breathe(); }
    }
    const dict = await learn(pairs.flatMap(p => p.x).map(([a, b]) => wp(a, b)).filter(small), 7, p => tick(.65 + .33 * p));
    return { pairs, dict: [...dict], anchors: k };
  }
  return { run, lang, plain, words, sentences, I0, I1 };
})();
if (typeof module !== 'undefined') module.exports = Align;
