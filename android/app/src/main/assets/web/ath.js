/*
 * Kosztorysy ATH – tekstowy format wymiany programu Norma (Athenasoft), zapisywany też przez inne
 * programy, np. SEKO Prix. Sekcje [NAZWA] i wiersze klucz=pola rozdzielone tabulatorem. Format nie ma
 * publicznego opisu; znaczenie pól ustalone i sprawdzone na plikach z Normy 3.22–4.55 i SEKO Prix 9.
 */
'use strict';

const Ath = {
  detect: (text) => /^\s*\[KOSZTORYS ATHENASOFT\]/.test(text),

  parse(text) {
    const clean = (s) => (s || '').replace(/[\u0000-\u0008\u000b-\u001f]/g, '').replace(/ {2,}/g, ' ').trim();
    const num = (s) => { const v = parseFloat(String(s == null ? '' : s).replace(',', '.')); return Number.isFinite(v) ? v : null; };
    const doc = { head: {}, title: {}, overheads: [], groups: [], items: 0, resources: new Map() };
    let sec = '', cur = null, group = null, pos = null;
    const addGroup = (level) => { group = { level, name: '', no: '', positions: [] }; doc.groups.push(group); return group; };

    for (const line of text.split(/\r\n|\n|\r/)) {
      const m = /^\[([^\]=]+)\]\s*$/.exec(line);
      if (m) {
        sec = m[1].trim();
        cur = null;
        let n;
        if (sec === 'KOSZTORYS ATHENASOFT') cur = doc.head;
        else if (sec === 'STRONA TYT') cur = doc.title;
        else if (sec.startsWith('NARZUTY')) doc.overheads.push(cur = {});
        else if ((n = /^RMS ZEST (\d+)$/.exec(sec))) doc.resources.set(n[1], cur = {});
        else if ((n = /^ELEMENT (\d+)$/.exec(sec))) { cur = addGroup(Number(n[1])); pos = null; }
        else if (sec === 'POZYCJA') {
          if (!group) addGroup(1);
          pos = cur = { rows: [], use: [], mult: {} };
          group.positions.push(pos);
          doc.items++;
        } else if (sec === 'PRZEDMIAR' && pos) cur = pos;
        else if (sec.startsWith('MNOŻNIKI') && pos) cur = pos.mult;
        else if ((n = /^RMS (\d+)$/.exec(sec)) && pos) pos.use.push(cur = { ref: n[1] });
        continue;
      }
      const eq = line.indexOf('=');
      if (eq < 1 || !cur) continue;
      const key = line.slice(0, eq).trim(), f = line.slice(eq + 1).split('\t');
      if (sec === 'PRZEDMIAR') {
        if (key === 'wo') {
          // „0” w drugim polu: wiersz pomocniczy, liczony dopiero przez odwołanie w innym wierszu;
          // komentarz bywa osobnym polem albo wpisany w wyrażenie w nawiasach <…>
          const notes = [clean(f[3])];
          const expr = clean((f[2] || '').replace(/<([^>]*)>/g, (_, c) => { notes.push(clean(c)); return ''; }));
          cur.rows.push({ value: num(f[0]), aux: f[1] === '0', expr, note: notes.filter(Boolean).join(', ') });
        } else if (key === 'scn' && num(f[0]) != null) {
          // sumy częściowe są oznaczane literami A, B, C…; inna pozycja odwołuje się do nich jako „#p1B”
          const k = cur.rows.filter((r) => r.part).length, name = clean(f[2]);
          cur.rows.push({ value: num(f[0]), aux: true, part: true, note: `Suma częściowa ${k < 26 ? String.fromCharCode(65 + k) : k + 1}${name ? ' – ' + name : ''}` });
        }
        else if (key === 'ko' && clean(f.join(' '))) cur.rows.push({ value: null, note: clean(f.join(' ')) });
      } else if (!(key in cur) || key === 'na') cur[key] = f; // pola tekstowe nie powtarzają się
    }

    const t = (o, k, i = 0) => clean(o[k] && o[k][i]);
    const unit = (o) => t(o, 'jm').replace(/^(k?m|cm|dm|mm)([23])(?=$|[\s.])/, (_, a, b) => a + (b === '2' ? '²' : '³'));
    const resource = (id) => doc.resources.get(id);
    for (const [id, r] of doc.resources) {
      doc.resources.set(id, { kind: (t(r, 'ty') || 'M')[0], name: t(r, 'na'), unit: unit(r), price: num(t(r, 'ce')) || 0, total: num(t(r, 'il')), sum: null });
    }
    for (const g of doc.groups) {
      g.no = t(g, 'nu');
      g.name = t(g, 'na') || 'Bez nazwy';
      g.positions = g.positions.map((p) => {
        const pd = (p.pd || []).map(clean);
        // „wydawnictwo ⇥ katalog ⇥ numer…” albo cała podstawa powtórzona w dwóch polach
        const basis = pd[1] && pd[1] === pd[0] ? pd[0] : [pd[1], pd[2]].filter(Boolean).join(' ');
        const own = t(p, 'uw');
        const qty = num(t(p, 'ob'));
        return {
          no: t(p, 'nu'), name: t(p, 'na') || '(bez opisu)', qty, unit: unit(p), price: num(t(p, 'cj')) || 0, rows: p.rows, times: num(t(p, 'krn')) || 1,
          basis: [basis, own && !basis.toLowerCase().includes(own.toLowerCase()) ? own : ''].filter(Boolean).join(' – '),
          use: p.use.map((u) => {
            const r = resource(u.ref);
            if (!r) return null;
            const norm = num(t(u, 'nz')), k = num(t(p.mult, { R: 'wr', M: 'wm', S: 'ws' }[r.kind] || 'wm'));
            let total = num(t(u, 'il'));
            // część programów nie zapisuje ilości: nakład × obmiar × mnożnik (nie dla materiałów w %)
            if (total == null && norm != null && qty != null && r.unit !== '%') total = norm * qty * (k == null ? 1 : k) * (num(t(p, 'krn')) || 1);
            if (total != null) r.sum = (r.sum || 0) + total;
            return { r, norm, total };
          }).filter(Boolean),
        };
      });
    }
    // starsze pliki nie numerują pozycji – numerujemy kolejno, tak jak robi to wydruk
    const all = doc.groups.flatMap((g) => g.positions);
    if (all.length && all.every((p) => !p.no)) all.forEach((p, i) => { p.no = String(i + 1); });
    const count = [];
    for (const g of doc.groups) {
      count[g.level] = (count[g.level] || 0) + 1;
      count.length = g.level + 1;
      if (!g.no) g.no = Array.from({ length: g.level }, (_, i) => count[i + 1] || 1).join('.');
    }
    const info = (k, i) => t(doc.title, k, i);
    doc.info = {
      kind: info('na') || info('na', 1) || 'Kosztorys', object: info('nb') || t(doc.head, 'nan'), address: info('ab'),
      investor: [info('ni'), info('ai')], contractor: [info('nw'), info('aw')], office: [info('nfn'), info('afn')],
      author: info('nk'), trade: info('br'), date: info('dt'), currency: t(doc.head, 'wan') || 'PLN',
      program: (doc.head.pr || []).map(clean).filter(Boolean).join(' '),
      overheads: doc.overheads.map((o) => [t(o, 'na'), num(t(o, 'wa'))]).filter((o) => o[0] && o[1]),
    };
    doc.positions = all;
    // dwa tytuły: kosztorysu i przedmiaru – bez żadnej ceny plik jest przedmiarem
    if (info('na', 1) && all.every((p) => !p.price)) doc.info.kind = info('na', 1);
    return doc;
  },

  num: (v, max = 4) => (v == null ? '—' : v.toLocaleString('pl-PL', { maximumFractionDigits: max })),
  money(v, cur) { return v.toLocaleString('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ' + (cur === 'PLN' ? 'zł' : cur); },

  /** Wartość tylko wtedy, gdy plik podaje cenę jednostkową – narzutów nie liczymy za program kosztorysowy. */
  value: (p) => (p.price && p.qty != null ? Math.round(p.price * p.qty * 100) / 100 : null),
  total(list) {
    const v = list.map(this.value);
    return list.length && v.every((x) => x != null) ? v.reduce((a, b) => a + b, 0) : null;
  },

  head(doc) {
    const i = doc.info, d = h('section', { class: 'inv-head' }, h('div', { class: 'kind', text: i.kind }), h('h1', { text: i.object || FILE.name }));
    const two = (a) => a.filter((x) => x && x !== '-').join('\n');
    const rows = [['Adres', i.address], ['Inwestor', two(i.investor)], ['Wykonawca', two(i.contractor)], ['Biuro', two(i.office)],
      ['Sporządził', i.author], ['Branża', i.trade], ['Data', i.date],
      ['Narzuty', i.overheads.map(([n, v]) => `${n} ${this.num(v, 2)}%`).join('\n')]].filter((r) => r[1] && r[1] !== '-');
    const dl = h('dl', { class: 'kv' });
    for (const [k, v] of rows) dl.append(h('dt', { text: k }), h('dd', { text: v }));
    d.append(dl);
    return d;
  },

  renderItems(doc, box) {
    const cur = doc.info.currency, wrap = h('div', { class: 'inv ath' }, this.head(doc));
    const sum = this.total(doc.positions);
    if (sum != null) {
      wrap.append(h('section', { class: 'total' }, h('span', { class: 'lbl', text: 'Suma pozycji (ilość × cena jednostkowa z pliku)' }), h('span', { class: 'amt', text: this.money(sum, cur) })));
    } else {
      wrap.append(h('div', { class: 'small', text: doc.positions.some((p) => p.price)
        ? 'W pliku nie ma cen jednostkowych wszystkich pozycji, więc nie pokazuję sumy.' : 'Plik nie zawiera cen pozycji – pokazuję ilości i ich obliczenie.' }));
    }
    for (const g of doc.groups) {
      const s = h('section', { class: 'ath-g' }, h('h2', { class: 'lv' + Math.min(3, g.level) }, h('span', { class: 'no', text: g.no }), g.name));
      for (const p of g.positions) s.append(this.position(p, cur));
      wrap.append(s);
    }
    if (!doc.positions.length) wrap.append(h('div', { class: 'small', text: 'Kosztorys nie zawiera pozycji.' }));
    box.replaceChildren(wrap);
  },

  position(p, cur) {
    const v = this.value(p);
    const d = h('details', { class: 'card ath-p' }, h('summary', null,
      h('div', { class: 'top' }, h('span', { class: 'no', text: p.no }), h('span', { class: 'basis', text: p.basis || 'bez podstawy' })),
      h('div', { class: 'nm', text: p.name }),
      h('div', { class: 'q' }, h('b', { text: `${this.num(p.qty)} ${p.unit}` }), v != null ? h('span', { text: `× ${this.money(p.price, cur)} = ${this.money(v, cur)}` }) : null)));
    if (p.times !== 1) d.querySelector('.q').append(h('span', { text: `krotność ${this.num(p.times)}` }));
    if (p.rows.length) {
      const list = h('div', { class: 'rows' }, h('h3', { text: 'Obliczenie ilości' }));
      const aux = p.rows.some((r) => r.aux && !r.part);
      for (const r of p.rows) {
        // „#p10” to odwołanie do obmiaru innej pozycji
        const expr = (r.expr || '').replace(/#p(\d+[A-Z]?)/g, 'poz. $1');
        list.append(h('div', { class: r.aux ? 'r aux' : 'r' }, h('span', { text: [r.note, expr].filter(Boolean).join(': ') }),
          r.value == null ? null : h('b', { text: `${this.num(r.value)} ${p.unit}` })));
      }
      if (aux) list.append(h('div', { class: 'small', text: 'Wiersze szare są pomocnicze – nie wchodzą wprost do ilości.' }));
      d.append(list);
    }
    if (p.use.length) {
      const res = h('div', { class: 'rows res' });
      d.append(res);
      const fill = () => {
        if (res.firstChild) return;
        for (const [k, label] of this.KINDS) {
          const use = p.use.filter((u) => u.r.kind === k);
          if (!use.length) continue;
          res.append(h('h3', { text: label }));
          for (const u of use) {
            res.append(h('div', { class: 'r' }, h('span', { text: u.r.name }, u.norm == null ? null : h('i', { text: ` ${this.num(u.norm, 6)} ${u.r.unit}${u.r.unit === '%' ? '' : '/' + (p.unit || 'jedn.')}` })),
              u.r.unit === '%' ? null : h('b', { text: `${this.num(u.total)} ${u.r.unit}` })));
          }
        }
      };
      d.addEventListener('toggle', () => { if (d.open) fill(); }); // tysiące nakładów rysujemy dopiero po rozwinięciu
      d.fill = fill;
    }
    return d;
  },
  KINDS: [['R', 'Robocizna'], ['M', 'Materiały'], ['S', 'Sprzęt']],

  renderResources(doc, box) {
    const wrap = h('div', { class: 'inv ath' }), cur = doc.info.currency;
    for (const [k, label] of this.KINDS) {
      const list = [...doc.resources.values()].filter((r) => r.kind === k && r.unit !== '%' && (r.sum || r.total)).sort((a, b) => a.name.localeCompare(b.name, 'pl'));
      if (!list.length) continue;
      const c = h('section', { class: 'card rows' }, h('h3', { text: `${label} (${list.length})` }));
      for (const r of list) {
        const q = r.total || r.sum;
        c.append(h('div', { class: 'r' }, h('span', { text: r.name }, r.price ? h('i', { text: ` ${this.money(r.price, cur)}/${r.unit}` }) : null), h('b', { text: `${this.num(q)} ${r.unit}` })));
      }
      wrap.append(c);
    }
    if (!wrap.firstChild) wrap.append(h('div', { class: 'card', text: 'W pliku nie ma nakładów robocizny, materiałów ani sprzętu.' }));
    box.replaceChildren(wrap);
  },
};
if (typeof module !== 'undefined') module.exports = Ath;
