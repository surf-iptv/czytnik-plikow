/*
 * Wiadomości z Outlooka (.msg, MS-OXMSG): plik OLE z właściwościami MAPI. Wynik ma tę samą postać co parser
 * plików .eml (mime.js), więc dalej obsługuje je ta sama przeglądarka. Kontener OLE czyta XLSX.CFB.
 */
'use strict';

const Msg = (() => {
  const CFB = XLSX.CFB;
  const utf8 = (s) => new TextEncoder().encode(s);
  /** Nagłówki jak w .eml: bajty UTF-8 zapisane jako znaki 0–255 – takie rozumie Mime.words. */
  const raw = (s) => { let out = ''; for (const b of utf8(s)) out += String.fromCharCode(b); return out; };
  const charset = (cp) => ({ 65001: 'utf-8', 20127: 'us-ascii', 20866: 'koi8-r', 932: 'shift_jis', 936: 'gbk', 949: 'euc-kr', 950: 'big5' }[cp]
    || (cp >= 28591 && cp <= 28605 ? `iso-8859-${cp - 28590}` : cp >= 1250 && cp <= 1258 ? `windows-${cp}` : cp === 874 ? 'windows-874' : ''));
  const decode = (bytes, cp) => Mime.decodeBytes(bytes, charset(cp) || 'windows-1250');

  /** Drzewo „folderów” pliku OLE: { nazwa: { file } albo { kids } }. */
  function tree(cfb) {
    const root = { kids: new Map() };
    cfb.FullPaths.forEach((path, i) => {
      const parts = path.split('/').slice(1).filter(Boolean);
      if (!parts.length) return;
      let at = root;
      for (const p of parts) {
        if (!at.kids.has(p)) at.kids.set(p, { kids: new Map() });
        at = at.kids.get(p);
      }
      if (cfb.FileIndex[i].type === 2) at.file = new Uint8Array(cfb.FileIndex[i].content || []);
    });
    return root;
  }

  /** Właściwości jednego obiektu: strumień stałych (po nagłówku o długości skip) i strumienie __substg1.0_. */
  function props(dir, skip) {
    const fixed = new Map(), streams = new Map();
    const p = dir.kids.get('__properties_version1.0');
    if (p && p.file) {
      const d = new DataView(p.file.buffer, p.file.byteOffset, p.file.byteLength);
      for (let o = skip; o + 16 <= d.byteLength; o += 16) fixed.set(d.getUint16(o + 2, true), { type: d.getUint16(o, true), d, o: o + 8 });
    }
    for (const [name, node] of dir.kids) {
      const m = /^__substg1\.0_([0-9A-F]{4})([0-9A-F]{4})$/i.exec(name);
      if (m) streams.set(parseInt(m[1], 16), { type: parseInt(m[2], 16), node });
    }
    const me = {
      cp: 0,
      int: (id) => { const f = fixed.get(id); return f ? f.d.getInt32(f.o, true) : null; },
      bool: (id) => { const f = fixed.get(id); return !!f && f.d.getUint16(f.o, true) !== 0; },
      time(id) {
        const f = fixed.get(id);
        if (!f || f.type !== 0x40) return null;
        const ms = (f.d.getUint32(f.o + 4, true) * 4294967296 + f.d.getUint32(f.o, true)) / 10000 - 11644473600000;
        const t = new Date(ms);
        return ms > 0 && !isNaN(t) ? t : null;
      },
      bin: (id) => { const s = streams.get(id); return s && s.node.file ? s.node.file : null; },
      dir: (id) => { const s = streams.get(id); return s && s.type === 0x0d ? s.node : null; },
      text(id) {
        const s = streams.get(id);
        if (!s || !s.node.file) return '';
        const t = s.type === 0x1f ? new TextDecoder('utf-16le').decode(s.node.file) : s.type === 0x1e ? decode(s.node.file, me.cp) : '';
        return t.replace(/\0+$/, '');
      },
      type: (id) => (streams.get(id) || {}).type,
    };
    return me;
  }

  /* ---------- treść RTF ---------- */
  const DICT = '{\\rtf1\\ansi\\mac\\deff0\\deftab720{\\fonttbl;}{\\f0\\fnil \\froman \\fswiss \\fmodern \\fscript \\fdecor MS Sans SerifSymbolArialTimes New RomanCourier{\\colortbl\\red0\\green0\\blue0\r\n\\par \\pard\\plain\\f0\\fs20\\b\\i\\u\\tab\\tx';
  const MAX_RTF = 64 * 1024 * 1024;

  /** Rozpakowanie LZFu (MS-OXRTFCP). */
  function unpackRtf(b) {
    if (!b || b.length < 16) return null;
    const d = new DataView(b.buffer, b.byteOffset, b.byteLength), size = Math.min(d.getUint32(4, true), MAX_RTF), magic = d.getUint32(8, true);
    if (magic === 0x414c454d) return b.subarray(16, 16 + size); // „MELA” – bez kompresji
    if (magic !== 0x75465a4c) return null;
    const ring = new Uint8Array(4096).fill(32), out = new Uint8Array(size);
    for (let i = 0; i < DICT.length; i++) ring[i] = DICT.charCodeAt(i);
    let w = DICT.length, n = 0, i = 16;
    const put = (c) => { out[n++] = c; ring[w] = c; w = (w + 1) & 4095; };
    while (i < b.length && n < size) {
      const flags = b[i++];
      for (let k = 0; k < 8 && i < b.length && n < size; k++) {
        if (!(flags & (1 << k))) { put(b[i++]); continue; }
        const ref = (b[i] << 8) | b[i + 1];
        i += 2;
        let from = ref >> 4;
        if (from === w) return out.subarray(0, n);
        for (let c = (ref & 15) + 2; c > 0 && n < size; c--) { put(ring[from]); from = (from + 1) & 4095; }
      }
    }
    return out.subarray(0, n);
  }

  /** HTML schowany w RTF (MS-OXRTFEX); null, gdy to zwykły RTF. */
  function htmlFromRtf(u8) {
    const head = new TextDecoder('latin1').decode(u8.subarray(0, 4000));
    if (!/\\fromhtml1/.test(head)) return null;
    const ansi = Number((/\\ansicpg(\d+)/.exec(head) || [])[1]) || 1252;
    const FCS = { 0: 1252, 128: 932, 129: 949, 134: 936, 136: 950, 161: 1253, 162: 1254, 163: 1258, 177: 1255, 178: 1256, 186: 1257, 204: 1251, 222: 874, 238: 1250 };
    const fonts = new Map(), out = [];
    let bytes = [], bytesCp = 0;
    const flush = () => { if (bytes.length) { out.push(decode(new Uint8Array(bytes), bytesCp)); bytes = []; } };
    let st = { skip: false, rtf: false, cp: ansi, uc: 1, fonttbl: false, font: 0 }, drop = 0;
    const stack = [];
    const emit = (s) => { if (st.skip || st.rtf) return; flush(); out.push(s); };
    const byte = (c) => {
      if (st.skip || st.rtf) return;
      if (bytesCp !== st.cp) flush();
      bytesCp = st.cp;
      bytes.push(c);
    };
    for (let i = 0; i < u8.length;) {
      const c = u8[i];
      if (c === 123) { stack.push({ ...st }); i++; continue; }
      if (c === 125) { if (stack.length) st = stack.pop(); drop = 0; i++; continue; }
      if (c === 13 || c === 10) { i++; continue; }
      if (c !== 92) { if (drop) drop--; else byte(c); i++; continue; }
      const nx = u8[i + 1];
      if (nx === 39) {
        const v = parseInt(String.fromCharCode(u8[i + 2], u8[i + 3]), 16);
        i += 4;
        if (drop) drop--; else if (v >= 0) byte(v);
        continue;
      }
      if (!((nx >= 97 && nx <= 122) || (nx >= 65 && nx <= 90))) {
        i += 2;
        if (nx === 42) { // {\*\słowo …} – zostają tylko znaczniki HTML
          const m = /^\\htmltag(\d*) ?/.exec(String.fromCharCode(...u8.subarray(i, i + 24)));
          if (m) { st.skip = false; st.rtf = false; i += m[0].length; } else st.skip = true;
        } else if (nx === 126) emit('&nbsp;');
        else if (nx === 95) emit('&shy;');
        else if (nx === 92 || nx === 123 || nx === 125) byte(nx);
        continue;
      }
      let e = i + 1;
      while (e < u8.length && ((u8[e] >= 97 && u8[e] <= 122) || (u8[e] >= 65 && u8[e] <= 90))) e++;
      const word = String.fromCharCode(...u8.subarray(i + 1, Math.min(e, i + 40)));
      let ns = e;
      if (u8[e] === 45) e++;
      while (u8[e] >= 48 && u8[e] <= 57) e++;
      const arg = e > ns ? Number(String.fromCharCode(...u8.subarray(ns, e))) : null;
      if (u8[e] === 32) e++;
      i = e;
      switch (word) {
        case 'fonttbl': st.skip = true; st.fonttbl = true; break;
        case 'colortbl': case 'stylesheet': case 'info': case 'pict': st.skip = true; break;
        case 'f': if (st.fonttbl) st.font = arg; else if (arg != null) st.cp = fonts.get(arg) || ansi; break;
        case 'fcharset': if (st.fonttbl) fonts.set(st.font, FCS[arg] || ansi); break;
        case 'plain': st.cp = ansi; break;
        case 'htmlrtf': st.rtf = arg !== 0; break;
        case 'uc': st.uc = arg == null ? 1 : arg; break;
        case 'u': emit(String.fromCharCode(arg < 0 ? arg + 65536 : arg)); drop = st.uc; break;
        case 'par': case 'line': emit('\r\n'); break;
        case 'tab': emit('\t'); break;
        case 'lquote': emit('‘'); break;
        case 'rquote': emit('’'); break;
        case 'ldblquote': emit('“'); break;
        case 'rdblquote': emit('”'); break;
        case 'bullet': emit('•'); break;
        case 'endash': emit('–'); break;
        case 'emdash': emit('—'); break;
        case 'bin': i += Math.max(0, arg || 0); break;
        default:
      }
    }
    flush();
    return out.join('');
  }

  /* ---------- wiadomość ---------- */
  /** Wiadomość załączona w innej: jej „folder” staje się osobnym plikiem .msg. */
  function embedded(dir, names) {
    const c = CFB.utils.cfb_new();
    const put = (node, path) => {
      for (const [name, n] of node.kids) {
        if (n.file) {
          let data = n.file;
          if (!path && name === '__properties_version1.0') { // nagłówek na najwyższym poziomie jest o 8 bajtów dłuższy
            data = new Uint8Array(n.file.length + 8);
            data.set(n.file.subarray(0, 24));
            data.set(n.file.subarray(24), 32);
          }
          CFB.utils.cfb_add(c, `/${path}${name}`, data);
        } else put(n, `${path}${name}/`);
      }
    };
    put(dir, '');
    if (names) put({ kids: new Map([['__nameid_version1.0', names]]) }, '');
    return new Uint8Array(CFB.write(c, { type: 'array' }));
  }

  const person = (name, email) => {
    const mail = /^[^\s@<>]+@[^\s@<>]+$/.test(email) ? email : '';
    const n = name.replace(/["<>]/g, '').replace(/^'(.*)'$/, '$1').trim();
    return !mail ? n : !n || n.toLowerCase() === mail.toLowerCase() ? mail : `"${n}" <${mail}>`;
  };

  async function parse(data) {
    const root = tree(CFB.read(new Uint8Array(data), { type: 'array' }));
    const p = props(root, 32);
    if (!root.kids.has('__properties_version1.0')) throw new Error('To nie jest wiadomość z Outlooka');
    p.cp = p.int(0x3ffd) || 0;
    const sub = (prefix) => [...root.kids].filter(([n]) => n.startsWith(prefix)).sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([, n]) => { const o = props(n, 8); o.cp = p.cp; return o; });

    const headers = new Map();
    const set = (k, v) => { if (v) headers.set(k, [raw(v)]); };
    const sent = p.text(0x007d).replace(/\r?\n[ \t]+/g, ' '); // oryginalne nagłówki z serwera, jeśli są
    const was = (k) => ((new RegExp(`^${k}:[ \\t]*(.+)$`, 'im').exec(sent) || [])[1] || '').trim();
    set('subject', p.text(0x0037));
    const from = (was('From').match(/[^\s@<>"]+@[^\s@<>"]+/) || [])[0];
    set('from', person(p.text(0x0042) || p.text(0x0c1a), [0x5d02, 0x5d01, 0x0065, 0x0c1f].map(p.text).find((x) => x.includes('@')) || from || ''));
    const to = { 1: [], 2: [], 3: [] };
    for (const r of sub('__recip_version1.0_')) (to[(r.int(0x0c15) || 1) & 3] || to[1]).push(person(r.text(0x3001), [0x39fe, 0x3003].map(r.text).find((x) => x.includes('@')) || ''));
    const list = (k, id) => to[k].filter(Boolean).join(', ') || p.text(id).replace(/;\s*/g, ', ');
    set('to', list(1, 0x0e04));
    set('cc', list(2, 0x0e03));
    set('bcc', list(3, 0x0e02));
    const when = p.time(0x0039) || p.time(0x0e06) || p.time(0x3007);
    if (when) set('date', when.toUTCString());
    set('x-mailer', was('X-Mailer'));

    const part = (type, body, cs) => ({ type, body, params: { charset: cs || 'utf-8' }, headers: new Map(), parts: [] });
    let html = null, plain = null;
    const cpid = p.int(0x3fde);
    if (p.type(0x1013) === 0x102) html = part('text/html', p.bin(0x1013), charset(cpid) || (/charset\s*=\s*["']?([\w-]+)/i.exec(new TextDecoder('latin1').decode(p.bin(0x1013).subarray(0, 3000))) || [])[1]);
    else if (p.text(0x1013)) html = part('text/html', utf8(p.text(0x1013)));
    if (p.text(0x1000).trim()) plain = part('text/plain', utf8(p.text(0x1000)));
    if (!html) {
      const rtf = unpackRtf(p.bin(0x1009));
      if (rtf && rtf.length) {
        let code = htmlFromRtf(rtf);
        if (code == null) {
          const box = document.createElement('div');
          try {
            await Rtf.render(rtf.slice().buffer, box, 'read');
            code = [...box.querySelectorAll('.odt-page')].map((s) => s.innerHTML).join('');
          } catch (e) { console.error(e); }
        }
        if (code) html = part('text/html', utf8(code));
      }
    }

    const attachments = [], resources = [];
    const shown = html ? Mime.text(html) : '';
    for (const a of sub('__attach_version1.0_')) {
      const inner = a.dir(0x3701), mime = a.text(0x370e).toLowerCase();
      let name = a.text(0x3707) || a.text(0x3704) || a.text(0x3001) || 'zalacznik';
      let body = a.bin(0x3701);
      if (inner && a.int(0x3705) === 5) {
        const ip = props(inner, 24);
        ip.cp = p.cp;
        name = `${ip.text(0x0037) || name}`.slice(0, 100).replace(/\.msg$/i, '') + '.msg';
        body = embedded(inner, root.kids.get('__nameid_version1.0'));
      } else if (inner) { // obiekt OLE, np. wklejony wykres – nie ma czego otworzyć
        continue;
      }
      const r = { ...part(mime || 'application/octet-stream', body || new Uint8Array(0)), filename: name, id: a.text(0x3712).replace(/^<|>$/g, ''), location: a.text(0x3713) };
      const inBody = (r.id && shown.includes('cid:' + r.id)) || (r.location && shown.includes(r.location));
      if (inBody && !mime) r.type = /\.png$/i.test(name) ? 'image/png' : /\.gif$/i.test(name) ? 'image/gif' : 'image/jpeg';
      if (inBody && r.type.startsWith('image/')) resources.push(r);
      else attachments.push({ name, part: r });
    }
    return { msg: { headers }, info: { html, plain, attachments, resources } };
  }

  return { parse, unpackRtf, htmlFromRtf };
})();
