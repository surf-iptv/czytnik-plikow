/*
 * Skanowanie dokumentów: strony ze zdjęć, kadrowanie, tryby obróbki i zapis do PDF, JPG albo PNG.
 * Zdjęcia robi podgląd na żywo (scancam.js) albo systemowy Aparat, a trzyma je część Android (Scans.java); tu zapamiętujemy tylko
 * ustawienia stron, więc skan przetrwa zamknięcie czytnika przez system.
 */
'use strict';

const MAX_OUT = 3508; // dłuższy bok A4 w 300 dpi
const MODES = [['doc', 'Dokument'], ['bw', 'Czarno-biały'], ['photo', 'Oryginał']];
const FORMATS = {
  pdf: { label: 'PDF', mime: 'application/pdf', hint: 'Wszystkie strony w jednym pliku.' },
  jpg: { label: 'JPG', mime: 'image/jpeg', hint: 'Każda strona to osobny obraz, mały plik.' },
  png: { label: 'PNG', mime: 'image/png', hint: 'Każda strona to osobny obraz bez strat jakości, większy plik.' },
  txt: { label: 'TXT', hint: 'Sam tekst odczytany z kartki. Najpierw go pokażę, żeby można było poprawić błędy.' },
};
/** 1 – ekran „Tekst ze zdjęcia”, 2 – tekst z otwartego obrazu (czytany od razu), 0 – zwykły skan. */
const textMode = Number(Q.get('text')) || 0;
const main = document.getElementById('main');
const dock = document.getElementById('dock');

/** Strony w kolejności: { name, quad: rogi kartki, rot: ćwierćobroty w prawo, mode } */
let pages = [];
let editor = null;

const listNames = () => { try { return JSON.parse(Bridge.scanPages()); } catch (e) { return []; } };
const remember = () => UI.store.set('scan', pages);

/*
 * Gdy trwa praca (wczytywanie zdjęć, przygotowanie i zapis pliku), pasek, menu i „wstecz” nie działają –
 * drugi zapis albo odrzucenie skanu w trakcie pierwszego zepsułoby przygotowywany plik.
 */
let busy = false;
const setBusy = (on) => { busy = on; for (const b of dock.children) b.disabled = on; };
const { loading, done } = UI;
UI.loading = (msg) => { setBusy(true); loading.call(UI, msg); };
UI.done = () => { setBusy(false); done.call(UI); };

UI.bar({
  menu: () => busy ? [] : [
    { icon: 'camera', label: 'Zdjęcie aplikacją Aparat', onClick: () => Bridge.scanPhoto() },
    { icon: 'image', label: 'Dodaj zdjęcia z telefonu', onClick: () => Bridge.scanGallery() },
    ...(pages.length ? [{ icon: 'trash', label: 'Odrzuć skan', onClick: discard }] : []),
  ],
});

/* ---------- obrazy ---------- */
async function loadImage(page) {
  const r = await fetch('/scan/' + page.name);
  if (!r.ok) throw new Error('Brak zdjęcia');
  return createImageBitmap(await r.blob());
}

/** Piksele zdjęcia zmniejszonego tak, by dłuższy bok miał najwyżej max. */
function pixels(bmp, max) {
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bmp.width * k));
  c.height = Math.max(1, Math.round(bmp.height * k));
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.drawImage(bmp, 0, 0, c.width, c.height);
  const d = g.getImageData(0, 0, c.width, c.height);
  c.width = c.height = 0;
  return d;
}

/** Gotowa strona: wyprostowana, poprawiona i obrócona. Zwraca kanwę z polem a4. */
async function render(page, max) {
  const bmp = await loadImage(page);
  let img, size;
  try {
    const q = page.quad;
    size = ScanDoc.outSize(q, bmp.width, bmp.height, max);
    // źródło z zapasem, bo kartka zajmuje tylko część zdjęcia
    const part = Math.max(Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]), Math.hypot(q[3][0] - q[0][0], q[3][1] - q[0][1]), 0.2);
    img = await ScanDoc.warp(pixels(bmp, max * 1.2 / part), q, size.w, size.h);
  } finally {
    bmp.close();
  }
  if (page.mode !== 'photo') await ScanDoc.enhance(img, page.mode === 'bw');
  const flat = document.createElement('canvas');
  flat.width = size.w;
  flat.height = size.h;
  flat.getContext('2d').putImageData(img, 0, 0);
  img = null;
  let out = flat;
  if (page.rot) {
    out = document.createElement('canvas');
    out.width = page.rot % 2 ? size.h : size.w;
    out.height = page.rot % 2 ? size.w : size.h;
    const g = out.getContext('2d');
    g.translate(out.width / 2, out.height / 2);
    g.rotate(page.rot * Math.PI / 2);
    g.drawImage(flat, -size.w / 2, -size.h / 2);
    flat.width = flat.height = 0;
  }
  out.a4 = size.a4;
  return out;
}

/** Rogi kartki na zdjęciu; gdy ich nie widać – ramka z podglądu, o ile kadr ma te same proporcje. */
async function findPage(page, hint) {
  const bmp = await loadImage(page);
  try {
    const q = ScanDoc.detect(pixels(bmp, 320), true);
    return q || (hint && Math.abs(hint.ratio / (bmp.width / bmp.height) - 1) < 0.02 ? hint.quad : null);
  } finally {
    bmp.close();
  }
}

/* ---------- aparat z podglądem na żywo ---------- */
/** Zdjęcie przekazane części Android, na które czekamy w sync(): { hint, resolve, reject }. */
let shot = null;
let camera = null;
function openCamera() {
  if (camera) return;
  if (editor) editor.close();
  camera = new ScanCam({
    async shoot(blob, hint) {
      UI.loading('Zapisuję zdjęcie…');
      try {
        need(Bridge.scanShotBegin());
        await write(blob);
        const saved = new Promise((resolve, reject) => { shot = { hint, resolve, reject }; });
        need(Bridge.scanShotEnd());
        await saved;
      } catch (e) {
        shot = null;
        UI.done();
        throw e;
      }
    },
    onClose() { camera = null; },
    onApp: () => Bridge.scanPhoto(),
  });
}

/* ---------- lista stron ---------- */
let drawing = 0;
async function show() {
  UI.setSub(pages.length ? `${pages.length} ${plPlural(pages.length, 'strona', 'strony', 'stron')}` : '');
  dock.hidden = !pages.length;
  const run = ++drawing;
  if (!pages.length) {
    main.replaceChildren(h('div', { class: 'empty' }, h('div', { html: icon('scan') }),
      h('div', { text: textMode ? 'Zrób zdjęcie kartki albo wybierz je z telefonu. Odczytam z niego tekst, który poprawisz i zapiszesz jako plik TXT.'
        : 'Połóż kartkę na ciemniejszym tle i zrób zdjęcie z góry. Brzegi kartki znajdą się same.' }),
      h('button', { class: 'btn', html: icon('camera') + 'Zrób zdjęcie', onclick: openCamera }),
      h('button', { class: 'btn ghost', html: icon('image') + 'Dodaj zdjęcia', onclick: () => Bridge.scanGallery() })));
    return;
  }
  const cells = pages.map((p, i) => h('button', { class: 'pg', 'aria-label': `Strona ${i + 1}`, onclick: () => openPage(p) },
    h('span', { class: 'th' }), h('span', { class: 'no', text: String(i + 1) })));
  main.replaceChildren(h('div', { class: 'grid' }, cells));
  for (let i = 0; i < pages.length && run === drawing; i++) {
    const p = pages[i], key = JSON.stringify(p);
    if (!p.thumb || p.thumb.key !== key) {
      try {
        const c = await render(p, 420);
        c.key = key;
        Object.defineProperty(p, 'thumb', { value: c, writable: true, configurable: true, enumerable: false });
      } catch (e) { console.error(e); continue; }
    }
    if (run === drawing) cells[i].firstChild.replaceChildren(p.thumb);
  }
}

/** Dołącza strony, które przybyły w części Android; nowe zdjęcie z aparatu od razu otwiera do kadrowania. */
async function sync(fromCamera) {
  const names = listNames();
  pages = pages.filter((p) => names.includes(p.name));
  const fresh = names.filter((n) => !pages.some((p) => p.name === n))
    .map((name) => ({ name, quad: ScanDoc.FULL, rot: 0, mode: UI.store.get('scanMode', 'doc') }));
  if (fresh.length) UI.loading('Szukam brzegów kartki…');
  const live = shot;
  shot = null;
  let found = true;
  for (const p of fresh) {
    let q = null;
    try { q = await findPage(p, fromCamera && live && live.hint); } catch (e) { console.error(e); }
    if (!q) found = false;
    p.quad = q || ScanDoc.FULL;
    if (!pages.some((x) => x.name === p.name)) pages.push(p);
  }
  remember();
  UI.done();
  if (editor) editor.close();
  show();
  if (live) { // z podglądu na żywo: ramkę było widać, więc od razu można robić następną stronę
    if (fresh.length) live.resolve(); else live.reject(new Error('Zdjęcie nie zostało zapisane'));
    if (fresh.length && !found) UI.toast(`Strona ${pages.length}: nie znalazłem brzegów kartki. Ustawisz je przyciskiem „Kadruj”.`, 4500);
  } else if (fromCamera && fresh.length === 1) openCrop(fresh[0], true);
}

function removePage(p) {
  Bridge.scanRemove(p.name);
  pages = pages.filter((x) => x !== p);
  remember();
}

/* ---------- jedna strona ---------- */
function openEditor(title, actions) {
  if (editor) editor.close();
  const stage = h('div', { class: 'stage' }), tools = h('div', { class: 'tools' });
  let pop, onResize = null;
  const el = h('div', { class: 'edit' },
    h('header', { class: 'bar' },
      h('button', { class: 'ibtn', 'aria-label': 'Wstecz', html: icon('back'), onclick: () => me.close() }),
      h('div', { class: 'title' }, h('div', { class: 'name', text: title })), actions), stage, tools);
  const me = {
    stage, tools,
    set onResize(f) { onResize = f; },
    close() {
      if (editor !== me) return;
      editor = null;
      el.remove();
      window.removeEventListener('resize', resized);
      pop();
      show();
    },
  };
  const resized = () => onResize && onResize();
  window.addEventListener('resize', resized);
  document.body.append(el);
  pop = UI.pushOverlay(() => me.close());
  editor = me;
  return me;
}

/** Układa kanwę na środku sceny; zwraca jej położenie. */
function place(stage, canvas) {
  const k = Math.min(stage.clientWidth / canvas.width, stage.clientHeight / canvas.height);
  const w = canvas.width * k, hh = canvas.height * k;
  const x = (stage.clientWidth - w) / 2, y = (stage.clientHeight - hh) / 2;
  Object.assign(canvas.style, { width: w + 'px', height: hh + 'px', left: x + 'px', top: y + 'px' });
  return { x, y, w, h: hh };
}

function toolButton(ico, text, onclick) {
  return h('button', { html: icon(ico), onclick }, h('span', { text }));
}

function openPage(p) {
  const i = pages.indexOf(p);
  const ed = openEditor(`Strona ${i + 1} z ${pages.length}`, [
    h('button', { class: 'ibtn', 'aria-label': 'Przesuń stronę wcześniej', disabled: i === 0, html: icon('left'), onclick: () => move(-1) }),
    h('button', { class: 'ibtn', 'aria-label': 'Przesuń stronę później', disabled: i === pages.length - 1, html: icon('right'), onclick: () => move(1) }),
    h('button', { class: 'ibtn', 'aria-label': 'Usuń stronę', html: icon('trash'), onclick: () => UI.dialog({
      title: 'Usunąć stronę?', body: 'Zdjęcie tej strony zostanie usunięte ze skanu.',
      buttons: [{ label: 'Anuluj' }, { label: 'Usuń', primary: true, action: () => { removePage(p); ed.close(); } }],
    }) })]);
  const move = (d) => {
    pages.splice(i, 1);
    pages.splice(i + d, 0, p);
    remember();
    openPage(p);
  };
  const seg = h('div', { class: 'seg' }, MODES.map(([k, label]) => h('button', { text: label, 'data-k': k, onclick: () => {
    p.mode = k;
    UI.store.set('scanMode', k); // następne strony w tym samym trybie
    update();
  } })));
  const turn = (d) => { p.rot = (p.rot + d + 4) % 4; update(); };
  ed.tools.append(seg, h('div', { class: 'dock' },
    toolButton('crop', 'Kadruj', () => openCrop(p)),
    toolButton('rotateLeft', 'W lewo', () => turn(-1)),
    toolButton('rotateRight', 'W prawo', () => turn(1)),
    toolButton('check', 'Gotowe', () => ed.close())));
  let run = 0;
  async function update() {
    remember();
    for (const b of seg.children) { b.classList.toggle('on', b.dataset.k === p.mode); b.setAttribute('aria-pressed', String(b.dataset.k === p.mode)); }
    const mine = ++run;
    try {
      const c = await render(p, 1500);
      if (mine !== run || editor !== ed) return;
      c.className = 'pic';
      ed.stage.replaceChildren(c);
      place(ed.stage, c);
      ed.onResize = () => place(ed.stage, c);
    } catch (e) {
      console.error(e);
      UI.toast('Nie udało się pokazać strony');
    }
  }
  update();
}

/** Ustawianie rogów kartki palcem; lupa pokazuje miejsce zasłonięte palcem. */
async function openCrop(p, fresh = false) {
  const ed = openEditor(fresh ? `Strona ${pages.indexOf(p) + 1} – brzegi kartki` : 'Brzegi kartki', []);
  let quad = p.quad.map((c) => [...c]);
  const save = () => {
    const px = quad.map(([x, y]) => [x * pic.width, y * pic.height]);
    if (!ScanDoc.convex(px)) { UI.toast('Rogi się krzyżują – ustaw je na rogach kartki'); return false; }
    p.quad = quad;
    remember();
    return true;
  };
  let pic;
  try {
    const bmp = await loadImage(p);
    const d = pixels(bmp, 1600);
    bmp.close();
    pic = h('canvas', { class: 'pic' });
    pic.width = d.width;
    pic.height = d.height;
    pic.getContext('2d').putImageData(d, 0, 0);
  } catch (e) {
    ed.close();
    UI.toast('Nie udało się wczytać zdjęcia');
    return;
  }
  if (editor !== ed) return;
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'frame');
  const poly = document.createElementNS(NS, 'polygon');
  svg.append(poly);
  const dots = quad.map(() => { const c = document.createElementNS(NS, 'circle'); c.setAttribute('r', 13); svg.append(c); return c; });
  const loupe = h('canvas', { class: 'loupe', width: 232, height: 232, hidden: true });
  ed.stage.append(pic, svg, loupe);
  let box;
  const at = (c) => [box.x + c[0] * box.w, box.y + c[1] * box.h];
  const draw = () => {
    const pts = quad.map(at);
    poly.setAttribute('points', pts.map((q) => q.join()).join(' '));
    pts.forEach(([x, y], i) => { dots[i].setAttribute('cx', x); dots[i].setAttribute('cy', y); });
  };
  const layout = () => { box = place(ed.stage, pic); draw(); };
  layout();

  ed.tools.append(
    h('div', { class: 'dock' },
      toolButton('scan', 'Wykryj', async () => {
        const q = await findPage(p).catch(() => null);
        if (!q) UI.toast('Nie widać brzegów kartki – ustaw rogi palcem');
        else { quad = q; draw(); }
      }),
      toolButton('page', 'Całe zdjęcie', () => { quad = ScanDoc.FULL.map((c) => [...c]); draw(); })),
    h('div', { class: 'two' },
      fresh ? h('button', { class: 'btn ghost', html: icon('camera') + 'Kolejna strona', onclick: () => { if (save()) { ed.close(); Bridge.scanPhoto(); } } }) : null,
      h('button', { class: 'btn', html: icon('check') + 'Gotowe', onclick: () => { if (save()) { ed.close(); if (!fresh) openPage(p); } } })));
  layout(); // narzędzia zmniejszyły scenę
  ed.onResize = layout;

  let drag = null;
  const zoomAt = (i, x) => {
    const g = loupe.getContext('2d'), k = 2.2 * box.w / pic.width * 2; // 2,2× względem ekranu
    const [px, py] = [quad[i][0] * pic.width, quad[i][1] * pic.height];
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#000';
    g.fillRect(0, 0, 232, 232);
    g.setTransform(k, 0, 0, k, 116 - px * k, 116 - py * k);
    g.drawImage(pic, 0, 0);
    g.strokeStyle = '#2f6fed';
    g.lineWidth = 3 / k;
    g.beginPath();
    for (const d of [3, 1]) { g.moveTo(px, py); g.lineTo(quad[(i + d) % 4][0] * pic.width, quad[(i + d) % 4][1] * pic.height); }
    g.stroke();
    loupe.hidden = false;
    loupe.style.top = '0';
    loupe.style.left = x > ed.stage.clientWidth / 2 ? '0' : 'auto';
    loupe.style.right = x > ed.stage.clientWidth / 2 ? 'auto' : '0';
  };
  const local = (e) => { const r = ed.stage.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  ed.stage.addEventListener('pointerdown', (e) => {
    if (drag) return;
    const [x, y] = local(e);
    const d = quad.map((c) => { const q = at(c); return Math.hypot(q[0] - x, q[1] - y); });
    const i = d.indexOf(Math.min(...d));
    if (d[i] > 60) return;
    const q = at(quad[i]);
    drag = { i, id: e.pointerId, dx: q[0] - x, dy: q[1] - y }; // róg nie skacze pod palec
    ed.stage.setPointerCapture(e.pointerId);
    zoomAt(i, x);
  });
  ed.stage.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const [x, y] = local(e), lim = (v) => Math.min(1, Math.max(0, v));
    quad[drag.i] = [lim((x + drag.dx - box.x) / box.w), lim((y + drag.dy - box.y) / box.h)];
    draw();
    zoomAt(drag.i, x);
  });
  const end = (e) => { if (drag && e.pointerId === drag.id) { drag = null; loupe.hidden = true; } };
  ed.stage.addEventListener('pointerup', end);
  ed.stage.addEventListener('pointercancel', end);
}

/* ---------- zapis ---------- */
function defaultName() {
  const d = new Date(), z = (n) => String(n).padStart(2, '0');
  return `Skan ${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}.${z(d.getMinutes())}`;
}

/** Ciemne tło i jasne litery (np. zrzut ekranu w trybie nocnym) – wtedy większość obrazu jest ciemna, a średnia wyższa od mediany. */
function lightOnDark(c) {
  const t = document.createElement('canvas');
  t.width = t.height = 200;
  const g = t.getContext('2d', { willReadFrequently: true });
  g.drawImage(c, 0, 0, 200, 200);
  const d = g.getImageData(0, 0, 200, 200).data, v = [];
  for (let i = 0; i < d.length; i += 4) v.push(d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11);
  const mean = v.reduce((a, b) => a + b, 0) / v.length;
  v.sort((a, b) => a - b);
  return v[v.length >> 1] < 110 && mean > v[v.length >> 1] + 2;
}

/** Strona przygotowana do odczytu: zawsze oczyszczona, niezależnie od trybu wybranego do zapisu. */
async function forReading(p) {
  const dark = lightOnDark(await render({ ...p, mode: 'photo' }, 600));
  if (!dark) return render({ ...p, mode: 'doc' }, MAX_OUT);
  const c = await render({ ...p, mode: 'photo' }, MAX_OUT), g = c.getContext('2d');
  g.globalCompositeOperation = 'difference';
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  return c;
}

async function readText(name) {
  if (busy || !pages.length) return;
  const n = pages.length, out = [];
  let turned = false;
  UI.loading(n > 1 ? `Czytam tekst – strona 1 z ${n}…` : 'Czytam tekst…');
  try {
    for (let i = 0; i < n; i++) {
      if (i) UI.loading(`Czytam tekst – strona ${i + 1} z ${n}…`);
      const c = await forReading(pages[i]);
      const { text, turn } = await Ocr.read(c, (f) => UI.progress((i + f) / n));
      out.push(text);
      if (turn && pages[i]) { // strona leżała bokiem albo do góry nogami – na liście też ma być prosto
        pages[i].rot = (pages[i].rot + turn) % 4;
        remember();
        turned = true;
      }
      c.width = c.height = 0;
    }
  } catch (e) {
    console.error(e);
    UI.done();
    UI.dialog({ title: 'Tekst ze zdjęcia', body: Ocr.message(e) });
    return;
  } finally {
    await Ocr.stop(); // model zajmuje dużo pamięci
  }
  UI.done();
  if (turned) show();
  const text = out.filter(Boolean).join('\n\n');
  if (!text) UI.dialog({ title: 'Nie znalazłem tekstu', body: 'Sprawdź, czy kadr obejmuje kartkę i czy litery są ostre (przy drobnym druku zrób zdjęcie z bliska). Najlepiej wychodzi wyraźny druk, pismo ręczne gorzej.' });
  else showText(text, name);
}

function askSave() {
  if (textMode) { readText(defaultName().replace('Skan', 'Tekst')); return; }
  let format = UI.store.get('scanFormat', 'pdf');
  if (!FORMATS[format]) format = 'pdf';
  const input = h('input', { type: 'text', value: defaultName(), maxlength: 100, autocomplete: 'off', enterkeyhint: 'done', 'aria-label': 'Nazwa pliku' });
  const hint = h('div', { class: 'hint' });
  const seg = h('div', { class: 'seg' }, Object.entries(FORMATS).map(([k, f]) => h('button', { text: f.label, 'data-k': k, onclick: () => { format = k; mark(); } })));
  const mark = () => {
    for (const b of seg.children) { b.classList.toggle('on', b.dataset.k === format); b.setAttribute('aria-pressed', String(b.dataset.k === format)); }
    hint.textContent = pages.length > 1 || format === 'pdf' || format === 'txt' ? FORMATS[format].hint : FORMATS[format].hint.replace('Każda strona to osobny obraz', 'Obraz').replace('Obraz, mały', 'Mały');
  };
  mark();
  UI.dialog({
    title: 'Zapisz skan', body: h('div', { class: 'save' }, seg, input, hint),
    buttons: [{ label: 'Anuluj' }, { label: 'Zapisz', primary: true, action: () => {
      const name = input.value.trim().replace(/\.(pdf|jpe?g|png|txt)$/i, '').trim();
      if (!name.replace(/[.\s]/g, '')) { UI.toast('Wpisz nazwę pliku'); return false; }
      UI.store.set('scanFormat', format);
      setTimeout(() => (format === 'txt' ? readText(name) : save(format, name)));
      return true;
    } }],
  });
}

async function write(blob) {
  const CH = 768 * 1024; // wielokrotność 3 – każdy kawałek base64 dekoduje się osobno
  for (let i = 0; i < blob.size; i += CH) {
    const url = await new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = () => reject(r.error);
      r.readAsDataURL(blob.slice(i, i + CH));
    });
    if (!Bridge.scanOutChunk(url.slice(url.indexOf(',') + 1))) throw new Error('Brak miejsca');
  }
}
const need = (ok) => { if (!ok) throw new Error('Nie udało się zapisać'); };

async function save(format, name) {
  if (busy) return;
  UI.loading('Przygotowuję skan…');
  const f = FORMATS[format], n = pages.length;
  try {
    Bridge.scanOutClear();
    let pdf = null;
    if (format === 'pdf') { need(Bridge.scanOutBegin(`${name}.pdf`)); pdf = new ImagePdf(write); }
    for (let i = 0; i < n; i++) {
      const c = await render(pages[i], MAX_OUT);
      const [w, hh, a4] = [c.width, c.height, c.a4];
      const blob = await new Promise((r) => c.toBlob(r, format === 'png' ? 'image/png' : 'image/jpeg', 0.85));
      c.width = c.height = 0;
      if (!blob) throw new Error('Brak pamięci');
      if (pdf) {
        // A4 dokładnie, inne kształty (paragon, wizytówka) mieszczą się w A4
        const [pw, ph] = w > hh ? [841.89, 595.28] : [595.28, 841.89];
        const k = Math.min(pw / w, ph / hh);
        await pdf.addPage(blob, w, hh, a4 ? pw : w * k, a4 ? ph : hh * k);
      } else {
        need(Bridge.scanOutBegin(n > 1 ? `${name} (${String(i + 1).padStart(String(n).length, '0')}).${format}` : `${name}.${format}`));
        await write(blob);
        need(Bridge.scanOutEnd());
      }
      UI.progress((i + 1) / n);
    }
    if (pdf) { await pdf.end(); need(Bridge.scanOutEnd()); }
    UI.done();
    Bridge.scanSave(f.mime);
  } catch (e) {
    console.error(e);
    Bridge.scanOutClear();
    UI.done();
    UI.toast('Nie udało się przygotować skanu – sprawdź wolne miejsce w telefonie', 4000);
  }
}

function discard() {
  UI.dialog({
    title: textMode ? 'Zakończyć?' : 'Odrzucić skan?', body: textMode ? 'Dodane tu zdjęcia znikną z aplikacji. Pliki w telefonie zostaną.' : 'Niezapisane strony zostaną usunięte.',
    buttons: [{ label: 'Zostań' }, { label: textMode ? 'Zakończ' : 'Odrzuć', primary: true, action: close }],
  });
}
function close() { UI.store.set('scan', []); Bridge.scanClose(); }

/* ---------- wołane z części Android ---------- */
window.onScanBusy = () => UI.loading('Chwileczkę…');
window.onScanChanged = (fromCamera) => sync(fromCamera);
window.onScanSaved = (count, gallery) => {
  UI.done();
  UI.dialog({
    title: 'Skan zapisany', dismissable: false,
    body: `${count} ${plPlural(count, 'obraz', 'obrazy', 'obrazów')} ${gallery ? 'w galerii, w albumie „Skany” (folder Pictures/Skany).' : 'w wybranym folderze.'}`,
    buttons: [{ label: 'Skanuj dalej', action: () => { pages.forEach((p) => Bridge.scanRemove(p.name)); pages = []; remember(); show(); } }, { label: 'Gotowe', primary: true, action: close }],
  });
};
window.onBackExtra = () => {
  if (busy) { UI.toast('Poczekaj, aż skan będzie gotowy'); return true; }
  if (!pages.length || textMode === 2) { // zdjęcie zostaje otwarte pod spodem
    if (textMode) { close(); return true; }
    return false;
  }
  discard();
  return true;
};
UI.goBack = () => { if (!window.handleBack()) Bridge.back(); };

dock.append(
  toolButton('camera', 'Strona', openCamera),
  toolButton('image', 'Zdjęcia', () => Bridge.scanGallery()),
  textMode ? toolButton('text', 'Odczytaj', askSave) : toolButton('save', 'Zapisz', askSave));

const known = listNames();
pages = UI.store.get('scan', []).filter((p) => p && known.includes(p.name) && Array.isArray(p.quad));
if (textMode === 2) UI.loading('Wczytuję zdjęcie…');
else sync(false);
/** Otwarty obraz jest już pierwszą stroną – czytamy go od razu. */
let started = false;
window.onScanReady = async () => {
  if (started) return;
  started = true;
  await sync(false);
  if (textMode === 2) readText(defaultName().replace('Skan', 'Tekst'));
};
if (textMode === 2 && known.length) onScanReady();
if (Q.get('start') != null && !known.length) {
  history.replaceState(null, '', location.pathname + '?name=' + encodeURIComponent(FILE.name)); // odświeżenie nie włącza aparatu
  openCamera();
}
