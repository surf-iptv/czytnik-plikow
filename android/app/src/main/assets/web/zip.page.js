/* Skrypt strony zip.html (wydzielony z HTML – Content-Security-Policy blokuje skrypty inline). */
  'use strict';
  const stateKey = 'zipdir:' + FILE.src;
  let entries = [], charset = 'UTF-8', dir = '', finder = null, query = '';
  const listEl = document.getElementById('list');

  UI.bar({
    actions: [{ icon: 'search', label: 'Szukaj', onClick: () => {
      finder = UI.find({
        placeholder: 'Szukaj nazwy pliku', plain: true,
        onSearch: (q) => { query = q; render(); },
        onNext: () => {}, onPrev: () => {},
        onClose: () => { query = ''; finder = null; render(); },
      });
    } }],
  });

  // ukryte śmieci z macOS
  const junk = (p) => /(^|\/)__MACOSX\//.test(p) || /(^|\/)\._/.test(p) || /(^|\/)\.DS_Store$/.test(p);

  /** Buduje listę folderów na podstawie pełnych ścieżek (archiwa nie zawsze mają wpisy katalogów). */
  function folderContents(prefix) {
    const folders = new Map(), files = [];
    for (const e of entries) {
      if (!e.p.startsWith(prefix) || e.p === prefix) continue;
      const rest = e.p.slice(prefix.length);
      const slash = rest.indexOf('/');
      if (slash >= 0) {
        const name = rest.slice(0, slash);
        const f = folders.get(name) || { name, count: 0, size: 0 };
        if (!e.d) { f.count++; f.size += e.s; }
        folders.set(name, f);
      } else if (!e.d) files.push(e);
    }
    return { folders: [...folders.values()].sort((a, b) => a.name.localeCompare(b.name, 'pl')), files: files.sort((a, b) => a.p.localeCompare(b.p, 'pl')) };
  }

  const base = (p) => p.replace(/\/$/, '').split('/').pop();
  const when = (t) => (t > 0 ? new Date(t).toLocaleDateString('pl-PL', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

  function fileRow(e, showPath) {
    return h('div', { class: 'it', onclick: () => openEntry(e) },
      fileIcon(base(e.p)),
      h('div', { class: 't' }, h('div', { class: 'nm', text: base(e.p) }),
        h('div', { class: 'meta', text: [showPath ? e.p.slice(0, -base(e.p).length) : null, UI.formatSize(e.s), when(e.t)].filter(Boolean).join(' · ') })));
  }

  function render() {
    listEl.innerHTML = '';
    const crumbs = document.getElementById('crumbs');
    crumbs.innerHTML = '';
    if (query) {
      crumbs.append(h('span', { text: 'Wyniki szukania' }));
      const q = foldText(query);
      const res = entries.filter((e) => !e.d && foldText(base(e.p)).includes(q));
      if (finder) finder.count(res.length ? res.length : 0, res.length);
      if (!res.length) listEl.append(h('div', { class: 'empty', text: 'Brak plików o takiej nazwie.' }));
      for (const e of res.slice(0, 500)) listEl.append(fileRow(e, true));
      return;
    }
    const parts = dir ? dir.replace(/\/$/, '').split('/') : [];
    crumbs.append(h('button', { text: FILE.name.length > 28 ? FILE.name.slice(0, 26) + '…' : FILE.name, onclick: () => go('') }));
    parts.forEach((p, i) => {
      crumbs.append(h('span', { text: '›' }), h('button', { text: p, onclick: () => go(parts.slice(0, i + 1).join('/') + '/') }));
    });
    const { folders, files } = folderContents(dir);
    if (!folders.length && !files.length) listEl.append(h('div', { class: 'empty', text: 'Ten folder jest pusty.' }));
    for (const f of folders) {
      listEl.append(h('div', { class: 'it', onclick: () => go(dir + f.name + '/') },
        h('div', { class: 'ico', style: 'background:#e9b949', html: icon('folder') }),
        h('div', { class: 't' }, h('div', { class: 'nm', text: f.name }),
          h('div', { class: 'meta', text: `${f.count} ${plPlural(f.count, 'plik', 'pliki', 'plików')} · ${UI.formatSize(f.size)}` })),
        h('span', { class: 'chev', text: '›' })));
    }
    for (const e of files) listEl.append(fileRow(e, false));
    crumbs.lastChild.scrollIntoView({ inline: 'end', block: 'nearest' });
  }

  function go(d) {
    dir = d;
    try { sessionStorage.setItem(stateKey, d); } catch (e) { /* bez pamiętania folderu */ }
    document.getElementById('main').scrollTop = 0;
    render();
  }

  function openEntry(e) {
    if (!Bridge) { UI.toast('Otwieranie plików z archiwum działa w aplikacji'); return; }
    UI.loading(`Rozpakowuję „${base(e.p)}”…`);
    Bridge.zipOpen(e.p, charset);
  }
  window.onChildFailed = () => UI.done();

  /* ---------- cała paczka: udostępnienie, zapis, rozpakowanie ---------- */
  const dock = document.getElementById('dock');
  let working = false, unpacking = false;
  const tool = (ico, text, onclick) => h('button', { html: icon(ico), onclick: () => { if (!working) onclick(); } }, h('span', { text }));
  dock.append(
    tool('share', 'Udostępnij', () => UI.share()),
    tool('save', 'Zapisz', () => Bridge.zipSave()),
    tool('folder', 'Rozpakuj', () => UI.dialog({
      title: 'Rozpakować wszystko?', body: 'Wybierz miejsce w telefonie. Powstanie tam nowy folder o nazwie archiwum.',
      buttons: [{ label: 'Anuluj' }, { label: 'Wybierz miejsce', primary: true, action: () => { Bridge.zipUnpack(charset); } }],
    })),
    tool('split', 'Podziel', chooseSplit));

  /* Poczta powiększa załącznik o ok. 37%, więc limit 25 MB (Gmail, Outlook.com) to ok. 18 MB pliku. */
  function chooseSplit() {
    const go = (mb) => { UI.store.set('splitMb', mb); Bridge.zipSplit(mb * 1e6, charset, false); };
    const last = UI.store.get('splitMb', 18), sizes = [[18, 'Gmail, Outlook.com i podobne'], [10, 'skrzynki firmowe'], [5, 'małe skrzynki']];
    UI.openMenu([
      ...sizes.map(([mb, text]) => ({ icon: 'mail', label: `Do ${mb} MB – ${text}`, checked: last === mb, onClick: () => go(mb) })),
      { icon: 'more', label: 'Inny rozmiar…', checked: !sizes.some(([mb]) => mb === last), onClick: () => {
        const input = h('input', { type: 'text', inputmode: 'decimal', value: String(last).replace('.', ','), 'aria-label': 'Największy rozmiar części w MB' });
        UI.dialog({ title: 'Największy rozmiar części (MB)', body: input, buttons: [{ label: 'Anuluj' }, { label: 'Podziel', primary: true, action: () => {
          const mb = parseFloat(input.value.replace(',', '.'));
          if (!(mb >= 0.5 && mb <= 2000)) { UI.toast('Podaj liczbę od 0,5 do 2000'); return false; }
          go(mb);
        } }] });
      } },
    ], { name: FILE.name, type: 'zip', meta: 'Jaki rozmiar może mieć jedna część?' });
  }
  window.onSplitProgress = (part) => UI.progress(part);
  window.onSplitTooBig = (limit, names, pieces) => {
    window.onZipDone();
    const list = names.slice(0, 3).map((n) => `„${n}”`).join(', ') + (names.length > 3 ? ` i ${names.length - 3} więcej` : '');
    UI.dialog({
      title: 'Za duży plik na jedną część',
      body: `${names.length === 1 ? 'Plik' : 'Pliki'} ${list} ${names.length === 1 ? 'przekracza' : 'przekraczają'} wybrany rozmiar. Mogę pociąć całą paczkę na ${pieces} ${plPlural(pieces, 'kawałek', 'kawałki', 'kawałków')}, ale odbiorca musi je najpierw połączyć w programie 7-Zip albo w Czytniku plików.`,
      buttons: [{ label: 'Anuluj' }, { label: 'Potnij', primary: true, action: () => { Bridge.zipSplit(limit, charset, true); } }],
    });
  };
  const leave = UI.goBack;
  UI.goBack = () => { if (!working) leave(); else if (unpacking) Bridge.zipCancel(); };
  window.onZipBusy = (msg) => {
    working = true;
    unpacking = !msg.startsWith('Zapis'); // rozpakowanie i dzielenie można przerwać
    UI.loading(unpacking ? msg + ' Wstecz przerywa.' : msg);
  };
  window.onZipProgress = (n) => { const all = entries.filter((e) => !e.d).length; if (all) UI.progress(n / all); };
  window.onZipDone = () => { working = unpacking = false; UI.done(); };
  window.onUnpacked = (n, folder) => {
    window.onZipDone();
    UI.dialog({ title: 'Rozpakowano', body: `${n} ${plPlural(n, 'plik', 'pliki', 'plików')} w folderze „${folder}”.`, buttons: [{ label: 'OK', primary: true }] });
  };

  // Wstecz najpierw wychodzi z podfolderu
  window.onBackExtra = () => {
    if (working) { if (unpacking) Bridge.zipCancel(); return true; }
    if (!dir) return false;
    const parts = dir.replace(/\/$/, '').split('/');
    parts.pop();
    go(parts.length ? parts.join('/') + '/' : '');
    return true;
  };

  async function listInBrowser() {
    const zip = await JSZip.loadAsync(await UI.fetchFile());
    const out = [];
    zip.forEach((p, f) => out.push({ p, d: f.dir, s: f._data && f._data.uncompressedSize || 0, t: f.date ? f.date.getTime() : 0 }));
    return { entries: out, charset: 'UTF-8' };
  }

  (async () => {
    UI.loading('Czytam zawartość archiwum…');
    await new Promise((r) => setTimeout(r, 30));
    try {
      const res = Bridge ? JSON.parse(Bridge.zipList()) : await listInBrowser();
      entries = (res.entries || []).filter((e) => !junk(e.p));
      charset = res.charset || 'UTF-8';
      if (res.error) document.getElementById('warn').append(h('div', { class: 'warn', text: 'Archiwum może być uszkodzone: ' + res.error + (entries.length ? ' (pokazano pliki odczytane przed błędem)' : '') }));
      const files = entries.filter((e) => !e.d);
      const total = files.reduce((a, e) => a + e.s, 0);
      UI.setSub(`Archiwum ZIP · ${files.length} ${plPlural(files.length, 'plik', 'pliki', 'plików')} · ${UI.formatSize(total)} po rozpakowaniu`);
      UI.extraInfo = () => [['Pliki w archiwum', String(files.length)], ['Po rozpakowaniu', UI.formatSize(total)], ['Kodowanie nazw', charset]];
      let saved = '';
      try { saved = sessionStorage.getItem(stateKey) || ''; } catch (e) { /* nic */ }
      // jeśli archiwum ma jeden folder główny, od razu do niego wchodzimy
      if (!saved) {
        const top = folderContents('');
        if (top.folders.length === 1 && !top.files.length) saved = top.folders[0].name + '/';
      }
      dir = saved;
      render();
      dock.hidden = !Bridge || !entries.length;
      UI.done();
      if (res.error && !entries.length) UI.fail('Nie udało się otworzyć archiwum', res.error);
    } catch (e) {
      console.error(e);
      UI.fail('Nie udało się otworzyć archiwum', String(e && e.message || e));
    }
  })();
