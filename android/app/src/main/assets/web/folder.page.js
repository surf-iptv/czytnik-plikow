/* Podgląd folderu z telefonu: podfoldery i pliki, które aplikacja otwiera. Listę daje część Android (Folders.java). */
'use strict';
const PAGE = 200;
const listEl = document.getElementById('list'), chips = document.getElementById('chips'), main = document.getElementById('main');

/** Miejsce w folderze: { root, name, path: [{ id, name }], sort, filter, scroll } – przetrwa otwarcie pliku. */
let place = {};
try { place = JSON.parse(Bridge.folderPlace()) || {}; } catch (e) { place = {}; }
place = { path: [], sort: 'new', filter: 0, scroll: 0, shown: PAGE, ...place };
let visible = [], items = null, loaded = false, query = '', waiting = place.scroll;

const here = () => (place.path.length ? place.path[place.path.length - 1] : { id: '', name: place.name });
const keep = () => { place.scroll = main.scrollTop; Bridge.folderKeep(JSON.stringify(place)); };

UI.bar({
  actions: [{ icon: 'search', label: 'Szukaj', onClick: () => UI.find({
    placeholder: 'Szukaj pliku po nazwie…', plain: true,
    onSearch: (q) => { query = foldText(q); render(); },
    onNext: () => {}, onPrev: () => {},
    onClose: () => { query = ''; render(); },
  }) }],
  menu: () => [
    ...(visible.length ? [{ icon: 'check', label: 'Zaznacz pliki', onClick: () => picker.start() }] : []),
    { icon: 'sort', label: place.sort === 'new' ? 'Ułóż według nazwy' : 'Ułóż od najnowszych', onClick: () => { place.sort = place.sort === 'new' ? 'name' : 'new'; restart(); render(); } },
    { icon: 'refresh', label: 'Odśwież', onClick: load },
    ...(place.root === 'downloads' ? [] : [{ icon: 'trash', label: 'Usuń folder z aplikacji', onClick: forget }]),
  ],
});

function showTitle() {
  document.getElementById('barName').textContent = here().name;
  Bridge.setTitle(here().name);
}
showTitle();

/** Zaznaczenie zostaje przy przechodzeniu między podfolderami, więc jedna paczka może zebrać pliki z kilku. */
const picker = new FilePicker(listEl, {
  all: () => visible,
  pack: (ids) => { keep(); Bridge.packFiles(place.root, JSON.stringify(ids)); },
  convert: (ids) => { keep(); Bridge.convertFiles(place.root, JSON.stringify(ids)); },
});

chips.append(...FILTERS.map(([text], i) => h('button', { text, onclick: () => { place.filter = i; restart(); render(); } })));

function restart() { place.shown = PAGE; waiting = 0; }

function load() {
  if (items === null) UI.loading('Czytam folder…');
  Bridge.folderList(place.root, here().id);
}

function enter(path) {
  place.path = path;
  place.filter = 0;
  items = null;
  loaded = false;
  restart();
  showTitle();
  UI.setSub('');
  keep();
  listEl.replaceChildren();
  chips.hidden = true;
  document.getElementById('hid').textContent = '';
  load();
}

window.onFolderList = (root, doc, list) => {
  if (root !== place.root || doc !== here().id) return; // odpowiedź dla folderu, z którego już wyszliśmy
  UI.done();
  items = list;
  loaded = true;
  render();
};

function render() {
  if (!loaded) return;
  draw();
  picker.paint();
}

function draw() {
  visible = [];
  if (items === null) {
    chips.hidden = true;
    listEl.replaceChildren(h('div', { class: 'empty', text: 'Nie można odczytać tego folderu. Mógł zostać usunięty albo aplikacja nie ma już do niego dostępu.' }));
    return;
  }
  const match = (it) => !query || foldText(it.name).includes(query);
  const files = items.filter((it) => it.type && it.type !== 'dir');
  const hidden = items.filter((it) => !it.type).length;
  const dirs = place.filter ? [] : items.filter((it) => it.type === 'dir' && match(it)).sort(byName);
  const shown = files.filter((it) => FILTERS[place.filter][1](it.type) && match(it))
    .sort(place.sort === 'new' ? (a, b) => b.time - a.time || byName(a, b) : byName);
  visible = shown;
  chips.hidden = !files.length;
  [...chips.children].forEach((b, i) => { b.classList.toggle('on', i === place.filter); b.setAttribute('aria-pressed', String(i === place.filter)); });

  UI.setSub(files.length ? `${files.length} ${plPlural(files.length, 'plik', 'pliki', 'plików')}` : '');
  const out = dirs.map((d) => h('div', { class: 'row' }, h('button', { class: 'open', onclick: () => enter([...place.path, { id: d.id, name: d.name }]) },
    h('span', { class: 'dir', html: icon('folder') }), h('span', { class: 't' }, h('div', { class: 'nm', text: d.name })), h('span', { class: 'go', text: '›' }))));
  let group = null;
  for (const it of shown.slice(0, place.shown)) {
    const [day, time] = it.time ? when(it.time) : ['Wcześniej', ''];
    if (place.sort === 'new' && day !== group) { group = day; out.push(h('h3', { class: 'day', text: day })); }
    out.push(fileRow(it, [it.size >= 0 ? UI.formatSize(it.size) : '', place.sort === 'name' && day !== 'Wcześniej' ? day + ' ' + time : time].filter(Boolean).join(' · ')));
  }
  if (shown.length > place.shown) {
    out.push(h('button', { class: 'btn ghost more', text: `Pokaż więcej (${shown.length - place.shown})`, onclick: () => { place.shown += PAGE; render(); } }));
  }
  if (!dirs.length && !shown.length) {
    out.push(h('div', { class: 'empty', text: query ? 'Żaden plik w tym folderze nie ma takiej nazwy.'
      : files.length ? 'W tym folderze nie ma plików tego rodzaju.' : 'W tym folderze nie ma plików, które aplikacja otwiera.' }));
  }
  const top = waiting || main.scrollTop;
  listEl.replaceChildren(...out);
  main.scrollTop = top;
  waiting = 0;
  document.getElementById('hid').textContent = hidden
    ? `Pominięto ${hidden} ${plPlural(hidden, 'plik', 'pliki', 'plików')}, których aplikacja nie otwiera.` : '';
}
const byName = (a, b) => a.name.localeCompare(b.name, 'pl', { numeric: true, sensitivity: 'base' });

function fileRow(it, meta) {
  const act = (action) => { keep(); Bridge.folderFile(place.root, it.id, action, it.name); };
  return h('div', { class: 'row', 'data-id': it.id },
    h('button', { class: 'open', onclick: () => act('open') }, fileIcon(it.name, it.type),
      h('span', { class: 't' }, h('div', { class: 'nm', text: it.name }), h('div', { class: 'meta', text: meta }))),
    h('button', { class: 'ibtn', 'aria-label': 'Więcej: ' + it.name, html: icon('more'), onclick: () => UI.openMenu([
      { icon: 'file', label: 'Otwórz', onClick: () => act('open') },
      { icon: 'share', label: 'Udostępnij', onClick: () => act('share') },
      { icon: 'check', label: 'Zaznacz', onClick: () => { picker.start(); picker.toggle(it.id); } },
      { icon: 'zip', label: 'Spakuj do ZIP…', onClick: () => act('pack') },
      ...(CONVERTIBLE.has(it.type) ? [{ icon: 'convert', label: 'Konwertuj…', onClick: () => { keep(); Bridge.convertFiles(place.root, JSON.stringify([it.id])); } }] : []),
    ], { name: it.name, type: it.type, meta }) }));
}

function forget() {
  UI.dialog({
    title: 'Usunąć folder z aplikacji?', body: 'Folder zniknie z ekranu głównego. Pliki w telefonie zostaną bez zmian.',
    buttons: [{ label: 'Anuluj' }, { label: 'Usuń', primary: true, action: () => { Bridge.folderRemove(place.root); Bridge.back(); } }],
  });
}

window.showOpening = (name) => UI.loading(`Otwieranie „${name}”…`);
/** Powrót do aplikacji – w folderze mogły pojawić się nowe pliki. */
window.onFolderResume = () => { if (items !== null) load(); };
window.onBackExtra = () => {
  if (!place.path.length) return false;
  enter(place.path.slice(0, -1));
  return true;
};
UI.goBack = () => { if (!window.handleBack()) Bridge.back(); };

load();
