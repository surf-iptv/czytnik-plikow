/* Zamiana tabel: CSV ↔ arkusz oraz kosztorys ATH → arkusz (na SheetJS). Wspólne dla przeglądarki arkuszy i konwertera. */
'use strict';

function detectSep(text) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim()).slice(0, 30);
  let best = ',', bestScore = -1;
  for (const sep of [';', ',', '\t', '|']) {
    const counts = lines.map((l) => {
      let n = 0, q = false;
      for (const ch of l) { if (ch === '"') q = !q; else if (ch === sep && !q) n++; }
      return n;
    });
    const freq = {};
    for (const n of counts) if (n > 0) freq[n] = (freq[n] || 0) + 1;
    const top = Object.entries(freq).sort((a, b) => b[1] - a[1])[0];
    const score = top ? top[1] * 100 + Number(top[0]) : 0;
    if (score > bestScore) { bestScore = score; best = sep; }
  }
  return best;
}

const Tables = {
  DATE: 'dd\\.mm\\.yyyy',

  /**
   * Komórka z pola CSV. Liczby po polsku („1 234,50”) i z kropką; numery z zerem na początku i bardzo długie
   * (konto, EAN) zostają tekstem, bo arkusz by je zniekształcił. Daty tylko w zapisie dd.mm.rrrr i rrrr-mm-dd.
   */
  cell(s, sep) {
    const t = s.trim();
    if (!t) return null;
    const text = { t: 's', v: s };
    let m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(t), y, mo, d;
    if (m) [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
    else if ((m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t))) [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (m) {
      const ms = Date.UTC(y, mo - 1, d), back = new Date(ms);
      if (y < 1901 || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) return text;
      return { t: 'n', v: ms / 86400000 + 25569, z: this.DATE };
    }
    let n = t;
    if (/^-?\d{1,3}([ \u00a0\u202f]\d{3})+([.,]\d+)?$/.test(n)) n = n.replace(/[ \u00a0\u202f]/g, '');
    if (sep === ',' && /^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(n)) n = n.replace(/,/g, ''); // zapis angielski: 1,234.50
    else if (/^-?\d{1,3}(\.\d{3})+,\d+$/.test(n)) n = n.replace(/\./g, '').replace(',', '.'); // 1.234,50
    else n = n.replace(/^(-?\d+),(\d+)$/, '$1.$2');
    if (!/^-?\d+(\.\d+)?$/.test(n) || /^-?0\d/.test(n) || n.replace(/\D/g, '').length > 15 || /^\d{12,}$/.test(n)) return text;
    return { t: 'n', v: Number(n) };
  },

  fromCsv(text, sep = detectSep(text)) {
    // raw: wszystko jako tekst – o liczbach i datach decyduje cell()
    const src = XLSX.read(text.replace(/^\uFEFF/, ''), { type: 'string', raw: true, FS: sep });
    const ws = src.Sheets[src.SheetNames[0]], widths = [];
    for (const [ref, c] of Object.entries(ws)) {
      if (ref[0] === '!' || c.v == null) continue;
      const s = String(c.v), cell = this.cell(s, sep), i = XLSX.utils.decode_cell(ref).c;
      if (cell) ws[ref] = cell; else delete ws[ref];
      widths[i] = Math.min(60, Math.max(widths[i] || 8, s.length + 2));
    }
    ws['!cols'] = Array.from(widths, (w) => ({ wch: w || 8 }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Arkusz1');
    return wb;
  },

  /** Data tak, jak w arkuszu; amerykański zapis daty krótkiej (m/d/rr) to w pliku „data według języka”, więc po polsku. */
  date(c, date1904) {
    const us = /^m{1,2}\/d{1,2}\/y{2,4}( h{1,2}:mm)?$/i.exec(c.z);
    if (!us && c.w != null) return c.w;
    const o = { date1904 }; // pliki ze starszego Excela na Maca liczą dni od 1904 r.
    try {
      return XLSX.SSF.format(us ? this.DATE + (us[1] || '') : c.z, c.v, o);
    } catch (e) { // format, którego SheetJS nie zna
      return XLSX.SSF.format(this.DATE, c.v, o);
    }
  },

  /** Daty liczone od 1904 r. na zwykłe – SheetJS nie zapisuje w ODS informacji o początku liczenia. */
  to1900(wb) {
    for (const ws of Object.values(wb.Sheets)) {
      for (const row of ws['!data'] || []) {
        for (const c of row || []) if (c && c.t === 'n' && c.z && XLSX.SSF.is_date(c.z) && /[dy]/i.test(c.z.replace(/\[[^\]]*\]|"[^"]*"/g, ''))) c.v += 1462;
      }
    }
    wb.Workbook.WBProps.date1904 = false;
  },

  /** Wartości bez formuł; liczby z przecinkiem i separator „;” – tak otwiera je polski Excel. */
  toCsv(ws, date1904 = false) {
    const rows = ws['!data'] || [], out = [];
    for (let r = 0; r < rows.length; r++) {
      const line = [];
      (rows[r] || []).forEach((c, i) => {
        let v = '';
        if (c && c.t === 'n') v = c.z && XLSX.SSF.is_date(c.z) ? this.date(c, date1904) : String(Number(c.v.toPrecision(15))).replace('.', ',');
        else if (c && c.t === 'b') v = c.v ? 'PRAWDA' : 'FAŁSZ';
        else if (c && c.t === 'e') v = c.w || '#BŁĄD';
        else if (c && c.v != null) v = String(c.v);
        line[i] = /[;"\r\n]|^\s|\s$/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
      });
      out.push(Array.from(line, (v) => v || '').join(';').replace(/;+$/, ''));
    }
    while (out.length && !out[out.length - 1]) out.pop();
    return out.length ? '\uFEFF' + out.join('\r\n') + '\r\n' : '';
  },

  /** Kosztorys: pozycje z działami, wyliczenia ilości i zestawienie robocizny, materiałów i sprzętu. */
  fromAth(doc) {
    const wb = XLSX.utils.book_new(), i = doc.info, money = '#,##0.00';
    const sheet = (name, rows, cols, formats) => {
      const ws = XLSX.utils.aoa_to_sheet(rows);
      ws['!cols'] = cols.map((wch) => ({ wch }));
      for (const [ref, c] of Object.entries(ws)) {
        if (ref[0] !== '!' && c.t === 'n' && formats[XLSX.utils.decode_cell(ref).c]) c.z = formats[XLSX.utils.decode_cell(ref).c];
      }
      XLSX.utils.book_append_sheet(wb, ws, name);
      return ws;
    };
    const priced = doc.positions.some((p) => p.price);
    const rows = [[i.kind], [i.object || '']];
    for (const [k, v] of [['Adres', i.address], ['Inwestor', i.investor.filter((x) => x && x !== '-').join(', ')], ['Wykonawca', i.contractor.filter((x) => x && x !== '-').join(', ')],
      ['Sporządził', i.author], ['Data', i.date], ['Waluta', priced ? i.currency : '']]) if (v && v !== '-') rows.push([k, '', v]);
    rows.push([]);
    rows.push(['Lp.', 'Podstawa', 'Opis', 'J.m.', 'Ilość', ...(doc.positions.some((p) => p.times !== 1) ? ['Krotność'] : []), ...(priced ? ['Cena jedn.', 'Wartość'] : [])]);
    const times = rows[rows.length - 1].includes('Krotność'), values = [], detail = [['Lp.', 'Opis', 'Wyliczenie', 'Wynik', 'Uwagi']];
    for (const g of doc.groups) {
      rows.push([g.no, '', g.name]);
      for (const p of g.positions) {
        const v = Ath.value(p);
        rows.push([p.no, p.basis, p.name, p.unit, p.qty, ...(times ? [p.times] : []), ...(priced ? [p.price || null, v] : [])]);
        if (v != null) values.push({ r: rows.length - 1, v });
        p.rows.forEach((r, k) => detail.push([k ? '' : p.no, k ? '' : p.name, r.expr || '', r.value, r.note || '']));
      }
    }
    const ws = sheet('Kosztorys', rows, [9, 24, 70, 8, 12, ...(times ? [10] : []), ...(priced ? [12, 14] : [])], times ? { 6: money, 7: money } : { 5: money, 6: money });
    const col = (c) => XLSX.utils.encode_col(c), pc = times ? 6 : 5;
    for (const { r, v } of values) ws[`${col(pc + 1)}${r + 1}`] = { t: 'n', v, f: `ROUND(${col(4)}${r + 1}*${col(pc)}${r + 1},2)`, z: money };
    if (detail.length > 1) sheet('Przedmiar', detail, [9, 60, 50, 12, 40], {});
    const res = [...doc.resources.values()].filter((r) => r.unit !== '%' && (r.sum || r.total)).sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name, 'pl'));
    if (res.length) {
      const names = { R: 'Robocizna', M: 'Materiał', S: 'Sprzęt' };
      sheet('Zestawienie', [['Rodzaj', 'Nazwa', 'J.m.', 'Ilość', ...(res.some((r) => r.price) ? ['Cena'] : [])],
        ...res.map((r) => [names[r.kind] || r.kind, r.name, r.unit, Number((r.total || r.sum).toFixed(4)), ...(res.some((x) => x.price) ? [r.price || null] : [])])], [12, 60, 10, 14, 12], { 4: money });
    }
    return wb;
  },
};
