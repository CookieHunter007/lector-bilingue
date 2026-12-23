// Lee un EPUB (File/Blob) y devuelve {title, author, cover, blocks, starts, lang}
const Epub = (() => {
  const BLOCK = new Set('p div h1 h2 h3 h4 h5 h6 li ul ol dl dt dd blockquote section article header footer aside main nav table tr td th caption figure figcaption pre hr body center'.split(' '));
  const SKIP = new Set('script style svg img image head title rt rp audio video'.split(' '));
  const dir = p => p.includes('/') ? p.slice(0, p.lastIndexOf('/') + 1) : '';
  function join(base, href) {
    const out = [];
    let h = href.split('#')[0]; try { h = decodeURIComponent(h); } catch {}
    for (const s of (h.startsWith('/') ? h : base + h).split('/')) s === '..' ? out.pop() : s && s !== '.' && out.push(s);
    return out.join('/');
  }
  const els = (d, n) => [...d.getElementsByTagNameNS('*', n)];
  function doc(t, xml) { // primero como XHTML (respeta <p/>), si está mal formado como HTML
    let d = new DOMParser().parseFromString(t, xml ? 'text/xml' : 'application/xhtml+xml');
    if (d.getElementsByTagName('parsererror').length && !xml) d = new DOMParser().parseFromString(t, 'text/html');
    return d;
  }
  function read(d) {
    const out = [], ids = {}; let buf = '';
    const flush = () => {
      let t = buf.replace(/\s+/g, ' ').replace(/\uE000( ?)\uE001/g, '$1').trim(); buf = '';
      if (/[\p{L}\d]/u.test(t) && !/PAGEREF|^TOC \\/.test(t)) out.push(t);
    };
    (function walk(n) {
      if (n.nodeType === 3) { buf += n.data; return; }
      if (n.nodeType !== 1) return;
      const g = n.localName.toLowerCase();
      if (SKIP.has(g)) return;
      const b = BLOCK.has(g); if (b) flush();
      const id = n.getAttribute('id'); if (id) ids[id] = out.length;
      if (g === 'br') { buf += ' '; return; }
      const it = g === 'i' || g === 'em'; if (it) buf += '\uE000';
      for (const c of n.childNodes) walk(c);
      if (it) buf += '\uE001';
      if (b) flush();
    })(els(d, 'body')[0] || d.documentElement);
    return { out, ids };
  }
  function isToc(d) {
    const b = els(d, 'body')[0]; if (!b) return false;
    const a = els(b, 'a').filter(x => x.getAttribute('href') && x.textContent.trim());
    return a.length > 12 && a.reduce((s, x) => s + x.textContent.length, 0) > b.textContent.replace(/\s+/g, ' ').length * .4;
  }
  async function open(file) {
    let zip; try { zip = await JSZip.loadAsync(file); } catch { throw Error(`«${file.name}» no es un EPUB válido.`); }
    const get = async p => { const f = zip.file(p); return f ? f.async('string') : null; };
    const con = await get('META-INF/container.xml');
    const opfPath = con ? els(doc(con, 1), 'rootfile')[0]?.getAttribute('full-path') : Object.keys(zip.files).find(f => /\.opf$/i.test(f));
    if (await get('META-INF/encryption.xml').then(t => t && /EncryptedData/.test(t) && !/font|obfusc/i.test(t))) throw Error(`«${file.name}» tiene protección DRM y no se puede leer.`);
    const opfT = opfPath && await get(opfPath); if (!opfT) throw Error(`«${file.name}» no es un EPUB válido.`);
    const opf = doc(opfT, 1), base = dir(opfPath), man = {};
    for (const i of els(opf, 'item')) man[i.getAttribute('id')] = { href: join(base, i.getAttribute('href') || ''), type: i.getAttribute('media-type') || '', prop: i.getAttribute('properties') || '' };
    const spine = els(opf, 'itemref').map(r => man[r.getAttribute('idref')]).filter(Boolean);
    const labels = [], items = Object.values(man);
    const nav = items.find(i => /\bnav\b/.test(i.prop)), ncx = items.find(i => /ncx/.test(i.type));
    const src = nav || ncx, tt = src && await get(src.href);
    if (tt) {
      const d = doc(tt, !nav);
      const list = nav ? els(els(d, 'nav')[0] || d, 'a').map(a => [a.textContent, a.getAttribute('href')])
        : els(d, 'navPoint').map(n => [els(n, 'text')[0]?.textContent, els(n, 'content')[0]?.getAttribute('src')]);
      for (const [t, h] of list) if (t && h) labels.push({ t: t.replace(/\s+/g, ' ').trim(), f: join(dir(src.href), h), id: h.split('#')[1] });
    }
    const blocks = [], starts = [];
    for (const s of spine) {
      const t = await get(s.href); if (!t) continue;
      const d = doc(t); if (isToc(d)) continue;
      const { out, ids } = read(d), at = blocks.length, mine = labels.filter(l => l.f === s.href);
      for (const l of mine) starts.push({ t: l.t, i: at + (l.id && ids[l.id] || 0) });
      if (!labels.length && out.length) starts.push({ t: out[0].length < 50 ? out[0].replace(/[\uE000\uE001]/g, '') : `Sección ${starts.length + 1}`, i: at });
      blocks.push(...out);
    }
    if (blocks.length < 5) throw Error(`No encontré texto en «${file.name}».`);
    const meta = n => els(opf, n)[0]?.textContent.trim() || '';
    let cov = items.find(i => /cover-image/.test(i.prop)) || man[els(opf, 'meta').find(m => m.getAttribute('name') === 'cover')?.getAttribute('content')];
    if (!cov || !/^image/.test(cov.type)) cov = items.find(i => /^image/.test(i.type) && /cover/i.test(i.href));
    const cf = cov && zip.file(cov.href), cover = cf ? new Blob([await cf.async('arraybuffer')], { type: cov.type }) : null;
    const mid = blocks.slice(blocks.length >> 2, (blocks.length >> 2) + 120).join(' ');
    return { title: meta('title') || file.name.replace(/\.epub$/i, ''), author: meta('creator'), cover, blocks, starts, lang: Align.lang(mid) };
  }
  return { open };
})();
