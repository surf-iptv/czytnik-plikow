/* Skrypt strony ath.html (wydzielony z HTML – Content-Security-Policy blokuje skrypty inline). */
'use strict';
const main = document.getElementById('main');
const box = document.getElementById('box');
const tabs = document.querySelector('#tabs2 .seg');
new ZoomPane(main, box, { min: 0.5, max: 4, fit: () => 1 });
const search = new DomSearch(box, main);
let raw = null, enc = null, doc = null, view = 'items', finder = null;
const scroll = {};

function setView(v) {
  if (finder) finder.close();
  scroll[view] = main.scrollTop;
  view = v;
  for (const b of tabs.children) b.classList.toggle('on', b.dataset.v === v);
  if (v === 'res') Ath.renderResources(doc, box);
  else Ath.renderItems(doc, box);
  main.scrollTop = scroll[v] || 0;
}
tabs.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b && doc && b.dataset.v !== view) setView(b.dataset.v); });

/** Nakłady pozycji powstają przy rozwinięciu – szukanie i druk potrzebują wszystkich naraz. */
const fillAll = () => box.querySelectorAll('.ath-p').forEach((d) => d.fill && d.fill());
const openAll = (on) => { if (on) fillAll(); box.querySelectorAll('.ath-p').forEach((d) => { d.open = on; }); };

function load(forced) {
  const r = decodeText(raw, forced);
  enc = r.enc;
  doc = Ath.parse(r.text.replace(/^\uFEFF/, ''));
  const n = doc.items;
  UI.setSub(`Kosztorys ATH · ${n.toLocaleString('pl-PL')} ${plPlural(n, 'pozycja', 'pozycje', 'pozycji')}`);
  // sam przedmiar nie ma nakładów – zestawienie byłoby puste
  const res = [...doc.resources.values()].some((r) => r.sum || r.total);
  document.getElementById('tabs2').hidden = !res;
  main.classList.toggle('solo', !res);
  setView(res ? view : 'items');
}

function openFind() {
  fillAll();
  finder = UI.find({
    placeholder: view === 'res' ? 'Szukaj w zestawieniu' : 'Szukaj w kosztorysie',
    onSearch: (q) => { const n = search.run(q); finder.count(n ? 1 : 0, n); },
    onNext: () => { search.next(); finder.count(search.cur + 1, search.hits.length); },
    onPrev: () => { search.prev(); finder.count(search.cur + 1, search.hits.length); },
    onClose: () => { search.clear(); finder = null; },
  });
}

UI.bar({
  actions: [{ icon: 'search', label: 'Szukaj', onClick: openFind }],
  menu: () => [
    ...(view === 'items' ? [
      { icon: 'down', label: 'Rozwiń wszystkie pozycje', onClick: () => openAll(true) },
      { icon: 'up', label: 'Zwiń wszystkie pozycje', onClick: () => openAll(false) },
    ] : []),
    { icon: 'wrap', label: 'Kodowanie znaków…', onClick: () => chooseEncoding(enc, (e) => load(e)) },
  ],
});
UI.extraInfo = () => (doc && doc.info.program ? [['Program', doc.info.program]] : []);

(async () => {
  UI.loading('Otwieranie kosztorysu…');
  try {
    raw = await UI.fetchFile();
    load();
    // drukujemy to, co widać: pozycje zwinięte zostają zwinięte
    UI.printer = () => ({ margins: [12, 12, 12, 12] });
    UI.done();
  } catch (e) {
    console.error(e);
    UI.fail('Nie udało się otworzyć pliku', String(e && e.message || e));
  }
})();
