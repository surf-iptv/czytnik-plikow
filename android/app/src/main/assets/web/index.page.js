/* Skrypt strony index.html (wydzielony z HTML – Content-Security-Policy blokuje skrypty inline). */
  'use strict';
  let filter = 0, query = '', visible = [];

  UI.bar({
    home: true,
    actions: [{ icon: 'search', label: 'Szukaj', onClick: () => UI.find({
      placeholder: 'Szukaj pliku po nazwie…', plain: true,
      onSearch: (q) => { query = foldText(q); render(); },
      onNext: () => {}, onPrev: () => {},
      onClose: () => { query = ''; render(); },
    }) }],
    menu: () => [
      ...(visible.length ? [{ icon: 'check', label: 'Zaznacz pliki', onClick: () => picker.start() }] : []),
      { icon: 'trash', label: 'Wyczyść listę ostatnich', onClick: clearAll },
      { icon: 'info', label: 'O aplikacji', onClick: about },
    ],
  });

  const openBtn = document.getElementById('openBtn');
  openBtn.innerHTML = icon('folder') + 'Otwórz plik';
  openBtn.onclick = () => (Bridge ? Bridge.pickFile() : UI.toast('Wybór pliku działa w aplikacji'));
  const scanBtn = document.getElementById('scanBtn');
  scanBtn.innerHTML = icon('scan') + 'Skanuj';
  scanBtn.onclick = () => (Bridge ? Bridge.scanStart() : UI.toast('Skanowanie działa w aplikacji'));
  const textBtn = document.getElementById('textBtn');
  textBtn.innerHTML = icon('text') + 'Tekst ze zdjęcia';
  textBtn.onclick = () => (Bridge ? Bridge.scanText(false) : UI.toast('Odczyt tekstu działa w aplikacji'));
  const convBtn = document.getElementById('convBtn');
  convBtn.onclick = () => (picker.chosen.size ? picker.run('convert') : Bridge ? Bridge.convertFiles('', '[]') : UI.toast('Konwertowanie działa w aplikacji'));
  const packBtn = document.getElementById('packBtn');
  packBtn.onclick = () => (picker.chosen.size ? picker.run() : Bridge ? Bridge.packStart('') : UI.toast('Pakowanie działa w aplikacji'));
  /* ---------- foldery ---------- */
  function renderFolders() {
    let items = [];
    try { items = Bridge ? JSON.parse(Bridge.folders()) : [{ id: 'downloads', name: 'Pobrane' }]; } catch (e) { items = []; }
    document.getElementById('folders').replaceChildren(
      ...items.map((f) => h('button', { html: icon('folder'), onclick: () => openFolder(f) }, h('span', { text: f.name }))),
      h('button', { class: 'add', html: icon('plus'), onclick: () => (Bridge ? Bridge.folderAdd() : UI.toast('Foldery działają w aplikacji')) }, h('span', { text: 'Dodaj folder' })));
  }
  function openFolder(f) {
    if (!Bridge) { UI.toast('Foldery działają w aplikacji'); return; }
    if (Bridge.folderOpen(f.id, f.name)) return;
    UI.dialog({
      title: 'Zgoda na folder Pobrane',
      body: 'Android pokaże ekran ustawień. Włącz na nim dostęp do wszystkich plików dla Czytnika plików, a potem wróć przyciskiem Wstecz. Aplikacja tylko odczytuje pliki i nigdzie ich nie wysyła.',
      buttons: [{ label: 'Nie teraz' }, { label: 'Przejdź do ustawień', primary: true, action: () => { Bridge.folderAllow(); } }],
    });
  }
  renderFolders();
  document.getElementById('foot').innerHTML = icon('shield') + 'Działa bez internetu. Pliki nie opuszczają telefonu.';
  const chips = document.getElementById('chips');
  chips.append(...FILTERS.map(([text], i) => h('button', { text, onclick: () => { filter = i; render(); } })));
  if (Bridge && Bridge.version) document.getElementById('ver').textContent = 'Czytnik plików ' + Bridge.version();

  const picker = new FilePicker(document.getElementById('list'), {
    all: () => visible,
    pack: (ids) => Bridge && Bridge.packFiles('', JSON.stringify(ids)),
    convert: (ids) => Bridge && Bridge.convertFiles('', JSON.stringify(ids)),
    changed: (n) => {
      packBtn.innerHTML = icon('zip') + (n ? `Spakuj (${n})` : 'Spakuj do ZIP');
      convBtn.innerHTML = icon('convert') + (n ? `Konwertuj (${n})` : 'Konwertuj');
    },
  });

  function render() {
    draw();
    picker.paint();
  }
  function draw() {
    visible = [];
    let items = [];
    try { items = Bridge ? JSON.parse(Bridge.recents()) : UI.store.get('demoRecents', []); } catch (e) { items = []; }
    const list = document.getElementById('list');
    list.innerHTML = '';
    chips.hidden = !items.length;
    [...chips.children].forEach((b, i) => { b.classList.toggle('on', i === filter); b.setAttribute('aria-pressed', String(i === filter)); });
    if (!items.length) {
      list.append(h('div', { class: 'empty', html:
        'Tu pojawią się otwierane pliki.<br><br>Załączniki z Gmaila, pliki z Dysku Google czy z menedżera plików ' +
        'możesz też otwierać bezpośrednio: <b>Otwórz za pomocą → Czytnik plików</b>.' }));
      return;
    }
    const shown = items.filter((it) => FILTERS[filter][1](it.type) && (!query || foldText(it.name).includes(query)));
    visible = shown;
    if (!shown.length) {
      list.append(h('div', { class: 'empty', text: query ? 'Żaden plik na liście nie ma takiej nazwy.' : 'Na liście nie ma plików tego rodzaju.' }));
      return;
    }
    let group = null;
    for (const it of shown) {
      const [day, time] = it.time ? when(it.time) : ['Wcześniej', ''];
      if (day !== group) { group = day; list.append(h('h3', { class: 'day', text: day })); }
      const meta = [it.size ? UI.formatSize(it.size) : '', time].filter(Boolean).join(' · ');
      const kind = it.type === 'xml' && KsefSeen.has(it.name, it.size) ? 'ksef' : '';
      const open = () => Bridge && Bridge.openRecent(it.id);
      list.append(h('div', { class: 'row', 'data-id': it.id },
        h('button', { class: 'open', onclick: open }, fileIcon(it.name, it.type, kind),
          h('span', { class: 't' }, h('div', { class: 'nm', text: it.name }), h('div', { class: 'meta', text: meta }))),
        h('button', { class: 'ibtn', 'aria-label': 'Więcej: ' + it.name, html: icon('more'), onclick: () => UI.openMenu([
          { icon: 'file', label: 'Otwórz', onClick: open },
          { icon: 'share', label: 'Udostępnij', onClick: () => Bridge && Bridge.shareRecent(it.id) },
          { icon: 'check', label: 'Zaznacz', onClick: () => { picker.start(); picker.toggle(it.id); } },
          { icon: 'zip', label: 'Spakuj do ZIP…', onClick: () => Bridge && Bridge.packStart(it.id) },
          ...(CONVERTIBLE.has(it.type) ? [{ icon: 'convert', label: 'Konwertuj…', onClick: () => Bridge && Bridge.convertFiles('', JSON.stringify([it.id])) }] : []),
          { icon: 'trash', label: 'Usuń z listy', onClick: () => { Bridge && Bridge.removeRecent(it.id); render(); } },
        ], { name: it.name, type: it.type, kind, meta }) })));
    }
  }

  function clearAll() {
    UI.dialog({
      title: 'Wyczyścić listę?',
      body: 'Lista ostatnio otwieranych plików zostanie wyczyszczona. Same pliki nie zostaną usunięte.',
      buttons: [{ label: 'Anuluj' }, { label: 'Wyczyść', primary: true, action: () => { Bridge && Bridge.clearRecents(); UI.store.set('ksef', []); render(); } }],
    });
  }

  function about() {
    UI.dialog({
      title: 'Czytnik plików',
      body: h('div', { html:
        'Przeglądarka dokumentów działająca bez internetu – pliki nie są nigdzie wysyłane.<br><br>' +
        '<b>Dokumenty:</b> PDF, Word (DOCX), RTF, OpenDocument (ODT), e-booki EPUB, Markdown, HTML.<br>' +
        '<b>Arkusze:</b> Excel (XLSX, XLSM, XLSB, XLS), ODS, CSV; kosztorysy ATH (Norma i zgodne programy).<br>' +
        '<b>Prezentacje:</b> PowerPoint (PPTX), ODP.<br>' +
        '<b>Inne:</b> XML i e-faktury KSeF, archiwa ZIP, e-maile EML, rysunki DXF, pliki tekstowe, zdjęcia (także HEIC).<br><b>Paczki ZIP:</b> pakowanie plików, udostępnianie i rozpakowywanie.<br><br>' +
        '<span style="color:var(--muted);font-size:13px">Wykorzystuje biblioteki open source: pdf.js (Mozilla), docx-preview, SheetJS, JSZip, DOMPurify, marked, dxf-parser.</span>' }),
      buttons: [{ label: 'Licencje', action: licenses }, { label: 'OK', primary: true }],
    });
  }

  /** Pełne teksty licencji bibliotek open source (wymagane przez Apache 2.0 i MIT). */
  async function licenses() {
    let text;
    try {
      const r = await fetch('lib/THIRD_PARTY_LICENSES.txt');
      if (!r.ok) throw new Error(String(r.status));
      text = await r.text();
    } catch (e) {
      UI.toast('Nie udało się wczytać licencji');
      return;
    }
    // okno „O aplikacji” zamyka się po kliknięciu przycisku – licencje otwieramy zaraz po nim
    setTimeout(() => UI.dialog({
      title: 'Licencje open source',
      body: h('pre', { class: 'lic', text }),
      buttons: [{ label: 'Zamknij', primary: true }],
    }), 0);
  }

  window.onRecentsChanged = render;
  window.showOpening = (name) => UI.loading(name ? `Otwieranie „${name}”…` : 'Otwieranie…');
  render();
  if (Q.get('opening') != null) window.showOpening(Q.get('opening'));
