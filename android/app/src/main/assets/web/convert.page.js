/*
 * Konwertowanie plików: zdjęcia → PDF/JPG/PNG, PDF → JPG/PNG, arkusze i CSV między sobą, kosztorys ATH → Excel.
 * Pliki źródłowe są pod adresem /conv/numer, gotowe przekazuje części Android Made (made.js).
 */
'use strict';

const main = document.getElementById('main');
const MAX_PAGES = 300;

const TARGETS = {
  image: [['pdf', 'PDF', 'Wszystkie zdjęcia w jednym pliku, każde na osobnej stronie.'],
    ['jpg', 'JPG', 'Mały plik, dobry do wysłania.'], ['png', 'PNG', 'Bez strat jakości, większy plik.']],
  pdf: [['jpg', 'JPG', 'Każda strona jako osobny obraz.'], ['png', 'PNG', 'Każda strona jako osobny obraz bez strat jakości.']],
  sheet: [['xlsx', 'Excel (XLSX)', 'Dane i formuły zostają. Kolory, czcionki i wykresy się nie przeniosą.'],
    ['csv', 'CSV', 'Same wartości, każdy arkusz w osobnym pliku.'],
    ['ods', 'ODS', 'Dla LibreOffice. Kolory, czcionki i scalone komórki się nie przeniosą.']],
  csv: [['xlsx', 'Excel (XLSX)', 'Liczby i daty zostaną rozpoznane. Numery z zerem na początku zostaną bez zmian.'], ['ods', 'ODS', 'Arkusz dla LibreOffice.']],
  ath: [['xlsx', 'Excel (XLSX)', 'Pozycje z działami, wyliczenia ilości i zestawienie materiałów w osobnych arkuszach. Narzutów nie przeliczam.']],
};
const KIND = { heic: 'image' };

let files = [], target = '', busy = false;
const kindOf = (f) => KIND[f.type] || (TARGETS[f.type] ? f.type : '');
const extOf = (f) => (/\.([^.]+)$/.exec(f.name) || ['', ''])[1].toLowerCase().replace('jpeg', 'jpg');

const { loading, done } = UI;
UI.loading = (m) => { busy = true; loading.call(UI, m); };
UI.done = () => { busy = false; done.call(UI); };
UI.bar({ menu: [] });

/* ---------- wybór plików i formatu ---------- */
function read() {
  let list = '[]';
  try { list = Bridge ? Bridge.convertList() : '[]'; } catch (e) { /* pusta lista */ }
  if (list === '') { UI.loading('Wczytuję pliki…'); return; }
  files = JSON.parse(list).map((f, i) => ({ ...f, i, src: '/conv/' + i }));
  UI.done();
  show();
}

function show() {
  UI.setSub(files.length ? `${files.length} ${plPlural(files.length, 'plik', 'pliki', 'plików')}` : '');
  const kinds = new Set(files.map(kindOf)), kind = kinds.size === 1 ? [...kinds][0] : '';
  const rows = files.map((f) => h('div', { class: 'f' }, fileIcon(f.name, f.type),
    h('div', { class: 't' }, h('div', { class: 'nm', text: f.name }),
      h('div', { class: 'meta', text: [f.size ? UI.formatSize(f.size) : '', kindOf(f) ? '' : 'tego rodzaju pliku nie zamienię'].filter(Boolean).join(' · ') })),
    h('button', { class: 'ibtn', 'aria-label': 'Usuń z listy: ' + f.name, html: icon('close'), onclick: () => { Bridge.convertRemove(f.i); read(); } })));
  const add = h('button', { class: 'btn ghost', html: icon('plus') + (files.length ? 'Dodaj pliki' : 'Wybierz pliki'), onclick: () => Bridge && Bridge.convertAdd() });
  const out = [h('div', { class: 'files' }, rows), h('div', { class: 'acts' }, add)];
  if (!files.length) {
    out.unshift(h('div', { class: 'none', text: 'Wybierz zdjęcia, pliki PDF, arkusze, CSV albo kosztorysy ATH. Wszystko dzieje się w telefonie, bez internetu.' }));
  } else if (!kind) {
    const good = [...kinds].filter(Boolean);
    out.push(h('p', { class: 'hint', text: good.length > 1 ? 'Zostaw na liście pliki jednego rodzaju, na przykład same zdjęcia albo same arkusze.' : 'Usuń z listy pliki, których nie da się zamienić.' }));
  } else {
    const same = files.every((f) => extOf(f) === extOf(files[0])) ? extOf(files[0]) : '';
    const list = TARGETS[kind].filter(([k]) => k !== same);
    if (!list.some(([k]) => k === target)) target = list[0][0];
    const hint = h('p', { class: 'hint' });
    const name = h('input', { type: 'text', maxlength: 100, autocomplete: 'off', enterkeyhint: 'done', value: Made.base(files[0].name), 'aria-label': 'Nazwa pliku PDF' });
    const nameRow = h('label', { class: 'name' }, 'Nazwa pliku', h('span', null, name, '.pdf'));
    const seg = h('div', { class: 'seg' }, list.map(([k, label]) => h('button', { text: label, 'data-k': k, onclick: () => { target = k; mark(); } })));
    const go = h('button', { class: 'btn', html: icon('convert') + 'Konwertuj', onclick: () => run(kind, name.value) });
    const mark = () => {
      for (const b of seg.children) { b.classList.toggle('on', b.dataset.k === target); b.setAttribute('aria-pressed', String(b.dataset.k === target)); }
      hint.textContent = list.find(([k]) => k === target)[2];
      nameRow.hidden = target !== 'pdf';
    };
    mark();
    out.push(h('h2', { class: 'sec', text: 'Zamień na' }), seg, hint, nameRow, h('div', { class: 'acts' }, go));
  }
  main.replaceChildren(...out);
}

/* ---------- konwersja ---------- */
const used = new Set();
/** Nazwy się nie powtarzają, także gdy dwa pliki źródłowe nazywają się tak samo. */
function unique(base, ext) {
  let n = `${base}.${ext}`;
  for (let i = 2; used.has(n.toLowerCase()); i++) n = `${base} (${i}).${ext}`;
  used.add(n.toLowerCase());
  return n;
}
const results = [];
async function out(name, content, size) {
  await Made.add(name, content);
  results.push({ name, size: content.size != null ? content.size : size() });
}

async function bytes(f) {
  const r = await fetch(f.src);
  if (!r.ok) throw new Error('Plik jest już niedostępny');
  return r.arrayBuffer();
}

async function drawImage(f, max) {
  const img = new Image();
  img.src = f.src;
  await img.decode();
  let w = img.naturalWidth, hh = img.naturalHeight;
  if (!w || !hh) { w = 1600; hh = 1200; } // SVG bez podanych wymiarów
  const k = Math.min(extOf(f) === 'svg' ? Math.max(1, 1600 / Math.max(w, hh)) : 1, max / Math.max(w, hh), Math.sqrt(40e6 / (w * hh)));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * k));
  c.height = Math.max(1, Math.round(hh * k));
  const g = c.getContext('2d');
  if (target !== 'png') { g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); }
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, 0, 0, c.width, c.height);
  return c;
}
async function encode(c, type = target === 'png' ? 'image/png' : 'image/jpeg') {
  const b = await new Promise((r) => c.toBlob(r, type, 0.9));
  c.width = c.height = 0;
  if (!b) throw new Error('Brak pamięci');
  return b;
}

async function images(list, step, name) {
  if (target !== 'pdf') {
    await each(list, step, async (f) => out(unique(Made.base(f.name), target), await encode(await drawImage(f, 12000))));
    return;
  }
  await UI.script('imagepdf.js');
  let size = 0, pages = 0;
  const file = unique(Made.base(name.trim() + '.pdf'), 'pdf');
  await Made.add(file, async (write) => {
    const pdf = new ImagePdf((b) => { size += b.size; return write(b); });
    await each(list, step, async (f) => {
      const c = await drawImage(f, 3508), [w, hh] = [c.width, c.height];
      const blob = await encode(c, 'image/jpeg');
      const [pw, ph] = w > hh ? [841.89, 595.28] : [595.28, 841.89], k = Math.min(pw / w, ph / hh);
      await pdf.addPage(blob, w, hh, w * k, hh * k);
      pages++;
    });
    if (pages) await pdf.end();
  });
  if (pages) results.push({ name: file, size });
}

async function pdfs(list, step) {
  const lib = await import('./lib/pdfjs/pdf.min.mjs');
  const code = await (await fetch('lib/pdfjs/pdf.worker.min.mjs')).text();
  lib.GlobalWorkerOptions.workerPort = new Worker(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })), { type: 'module' });
  const at = (p) => new URL(p, location.href).href;
  await each(list, step, async (f, progress) => {
    const task = lib.getDocument({ data: await bytes(f), cMapUrl: at('lib/pdfjs/cmaps/'), cMapPacked: true, standardFontDataUrl: at('lib/pdfjs/standard_fonts/'),
      wasmUrl: at('lib/pdfjs/wasm/'), iccUrl: at('lib/pdfjs/iccs/'), useWorkerFetch: false, isEvalSupported: false });
    task.onPassword = async (update, reason) => {
      const pass = await UI.prompt({ title: reason === 2 ? 'Nieprawidłowe hasło' : 'Plik chroniony hasłem', label: `Hasło do „${f.name}”:`, type: 'password', okLabel: 'Dalej' });
      if (pass == null) task.destroy(); else update(pass);
    };
    const doc = await task.promise, n = doc.numPages;
    try {
      let count = n;
      if (n > MAX_PAGES) {
        const ok = await new Promise((resolve) => UI.dialog({ title: 'Długi dokument', onClose: (v) => resolve(v === true),
          body: `„${f.name}” ma ${n} stron. Zamienię pierwszych ${MAX_PAGES}.`, buttons: [{ label: 'Pomiń plik', value: false }, { label: 'Dalej', primary: true, value: true }] }));
        if (!ok) return;
        count = MAX_PAGES;
      }
      for (let i = 1; i <= count; i++) {
        const page = await doc.getPage(i), base = page.getViewport({ scale: 1 });
        const vp = page.getViewport({ scale: Math.min(200 / 72, 4000 / Math.max(base.width, base.height)) }); // 200 dpi
        const c = document.createElement('canvas');
        c.width = Math.round(vp.width);
        c.height = Math.round(vp.height);
        await page.render({ canvas: c, viewport: vp, background: '#fff' }).promise;
        await out(unique(n > 1 ? `${Made.base(f.name)} - strona ${String(i).padStart(String(count).length, '0')}` : Made.base(f.name), target), await encode(c));
        page.cleanup();
        progress(i / count);
      }
    } finally {
      await task.destroy();
    }
  });
}

const book = async (wb, f) => {
  for (const ws of Object.values(wb.Sheets)) { // zapis SheetJS nie znosi pustych wierszy w układzie „dense”
    if (ws['!data'] && ws['!ref']) for (let r = XLSX.utils.decode_range(ws['!ref']).e.r; r >= 0; r--) ws['!data'][r] = ws['!data'][r] || [];
  }
  const data = XLSX.write(wb, { bookType: target, type: 'array', compression: true });
  await out(unique(Made.base(f.name), target), new Blob([data]));
};

async function sheets(list, step) {
  await UI.script('lib/xlsx.full.min.js');
  await UI.script('tables.js');
  XLSX.SSF.load('dd\\.mm\\.yyyy', 14); // data krótka Excela po polsku
  XLSX.SSF.load('dd\\.mm\\.yyyy hh:mm', 22);
  await each(list, step, async (f) => {
    const wb = XLSX.read(new Uint8Array(await bytes(f)), { type: 'array', dense: true, cellNF: true, cellStyles: target !== 'csv' });
    const props = (wb.Workbook || {}).WBProps || {};
    if (target === 'ods' && props.date1904) Tables.to1900(wb);
    if (target !== 'csv') { await book(wb, f); return; }
    const hidden = (i) => !!(((wb.Workbook || {}).Sheets || [])[i] || {}).Hidden;
    const made = wb.SheetNames.map((n, i) => [n, hidden(i) ? '' : Tables.toCsv(wb.Sheets[n], !!props.date1904)]).filter((x) => x[1]);
    if (!made.length) throw new Error('Arkusz jest pusty');
    for (const [n, csv] of made) await out(unique(made.length > 1 ? `${Made.base(f.name)} - ${Made.base(n + '.csv')}` : Made.base(f.name), 'csv'), new Blob([csv]));
  });
}

async function texts(list, step, kind) {
  await UI.script('lib/xlsx.full.min.js');
  await UI.script('tables.js');
  if (kind === 'ath') await UI.script('ath.js');
  await each(list, step, async (f) => {
    const { text } = decodeText(await bytes(f));
    await book(kind === 'ath' ? Tables.fromAth(Ath.parse(text.replace(/^\uFEFF/, ''))) : Tables.fromCsv(text), f);
  });
}

const failed = [];
/** Jeden zły plik nie przerywa pozostałych; brak miejsca w telefonie – tak. */
async function each(list, step, work) {
  for (let i = 0; i < list.length; i++) {
    const at = (part) => step((i + part) / list.length);
    UI.loading(list.length > 1 ? `Konwertuję ${i + 1} z ${list.length}…` : 'Konwertuję…');
    at(0);
    await new Promise((r) => setTimeout(r, 20));
    try {
      await work(list[i], at);
    } catch (e) {
      if (String(e.message) === 'NO_SPACE') throw e;
      console.error(e);
      failed.push(list[i].name);
    }
  }
}

async function run(kind, name) {
  if (busy || Made.busy) return;
  UI.loading('Konwertuję…'); // od razu – drugie naciśnięcie w trakcie ładowania bibliotek nie może zacząć drugiej konwersji
  used.clear();
  results.length = failed.length = 0;
  Made.clear();
  const step = (f) => UI.progress(f);
  try {
    if (kind === 'image') await images(files, step, name);
    else if (kind === 'pdf') await pdfs(files, step);
    else if (kind === 'sheet') await sheets(files, step);
    else await texts(files, step, kind);
  } catch (e) {
    console.error(e);
    Made.clear();
    UI.done();
    UI.dialog({ title: 'Nie udało się przekonwertować', body: String(e.message) === 'NO_SPACE' ? 'W telefonie brakuje miejsca. Zwolnij trochę pamięci i spróbuj ponownie.' : 'Spróbuj ponownie albo wybierz mniej plików naraz.' });
    return;
  }
  UI.done();
  if (!results.length) {
    Made.clear();
    UI.dialog({ title: 'Nie udało się przekonwertować', body: 'Nie da się odczytać ' + (failed.length > 1 ? 'tych plików' : 'tego pliku') + '. Może być uszkodzony albo chroniony hasłem.' });
    return;
  }
  showResults();
}

/* ---------- wynik ---------- */
function showResults() {
  const n = results.length;
  UI.setSub('Gotowe');
  const pop = UI.pushOverlay(() => { Made.clear(); show(); });
  const btn = (ico, label, onclick, cls = 'btn ghost') => h('button', { class: cls, 'data-made': true, html: icon(ico) + label, onclick });
  main.replaceChildren(
    h('div', { class: 'ok', role: 'status' }, h('div', { html: icon('check') }), h('b', { text: n === 1 ? 'Plik jest gotowy' : `Gotowe: ${n} ${plPlural(n, 'plik', 'pliki', 'plików')}` })),
    failed.length ? h('p', { class: 'hint bad', text: 'Nie udało się zamienić: ' + failed.join(', ') }) : '',
    h('div', { class: 'files' }, results.slice(0, 200).map((r) => h('div', { class: 'f' }, fileIcon(r.name),
      h('div', { class: 't' }, h('div', { class: 'nm', text: r.name }), h('div', { class: 'meta', text: UI.formatSize(r.size) }))))),
    h('div', { class: 'acts' },
      btn('save', 'Zapisz w telefonie', () => Made.save(), 'btn'),
      btn('share', 'Udostępnij', () => Made.share()),
      n === 1 ? btn('file', 'Otwórz', () => { if (!Made.busy && Bridge) Bridge.madeOpen(); }) : null,
      h('button', { class: 'btn plain', 'data-made': true, text: 'Wybierz inny format', onclick: () => { pop(); Made.clear(); show(); } })),
    n > 1 ? h('p', { class: 'hint', text: 'Zapisane pliki znajdziesz w folderze Pobrane/Czytnik plików.' }) : '');
  main.scrollTop = 0;
}

/* ---------- wołane z części Android ---------- */
window.onConvBusy = () => UI.loading('Wczytuję pliki…');
window.onConvChanged = () => read();
window.onBackExtra = () => { if (busy) UI.toast('Poczekaj, aż konwersja się skończy'); return busy; };
UI.goBack = () => { if (!window.handleBack()) Bridge.back(); };

read();
if (Q.get('start') != null && Bridge) {
  history.replaceState(null, '', location.pathname + '?name=' + encodeURIComponent(FILE.name));
  Bridge.convertAdd();
}
