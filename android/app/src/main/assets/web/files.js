/* Wspólne dla list plików (ekran główny i folder): filtry rodzaju oraz podpisy dat. */
'use strict';
const DOCS = ['docx', 'odt', 'rtf', 'epub', 'md', 'html', 'text'];
const SHEETS = ['sheet', 'csv', 'ath'];
const FILTERS = [
  ['Wszystkie', () => true],
  ['PDF', (t) => t === 'pdf'],
  ['Dokumenty', (t) => DOCS.includes(t)],
  ['Arkusze i kosztorysy', (t) => SHEETS.includes(t)],
  ['Faktury i XML', (t) => t === 'xml'],
  ['Inne', (t) => !['pdf', 'xml', ...SHEETS, ...DOCS].includes(t)],
];

/** Nagłówek grupy i podpis czasu, np. ['Dziś', '14:32'] albo ['Wcześniej', '3 gru'] */
function when(ts) {
  const d = new Date(ts), now = new Date();
  const hm = d.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86400000);
  if (diff === 0) return ['Dziś', hm];
  if (diff === 1) return ['Wczoraj', hm];
  const opt = { day: 'numeric', month: 'short' };
  if (d.getFullYear() !== now.getFullYear()) opt.year = 'numeric';
  return ['Wcześniej', d.toLocaleDateString('pl-PL', opt)];
}

/**
 * Zaznaczanie wielu plików: przytrzymanie zaczyna, przesunięcie palca bez odrywania zaznacza kolejne,
 * dotknięcie dodaje albo usuwa. Wiersze plików mają data-id; pasek zaznaczania zakrywa górny pasek.
 */
class FilePicker {
  /** all() – pliki widoczne przy obecnym filtrze, pack(ids) i convert(ids) – co zrobić z zaznaczonymi, changed(n) – zmiana liczby zaznaczonych */
  constructor(list, { all, pack, convert, changed = () => {} }) {
    Object.assign(this, { list, all, pack, convert, changed, on: false, chosen: new Set(), pop: null });
    this.title = h('div', { class: 'title', role: 'status' });
    this.go = h('button', { class: 'btn', html: icon('zip') + 'Spakuj', 'aria-label': 'Spakuj zaznaczone do ZIP', onclick: () => this.run() });
    this.bar = h('div', { class: 'selbar', hidden: true },
      h('button', { class: 'ibtn', 'aria-label': 'Zakończ zaznaczanie', html: icon('close'), onclick: () => this.stop() }), this.title,
      h('button', { class: 'ibtn', 'aria-label': 'Zaznacz wszystkie', html: icon('selectAll'), onclick: () => this.toggleAll() }),
      h('button', { class: 'ibtn', 'aria-label': 'Konwertuj zaznaczone', html: icon('convert'), onclick: () => this.run('convert') }), this.go);
    UI.barEl.append(this.bar);

    let timer = 0, x = 0, y = 0, anchor = null, before = null, swallow = false;
    const end = () => { clearTimeout(timer); anchor = null; };
    const rowOf = (el) => { const r = el && el.closest && el.closest('.row[data-id]'); return r && list.contains(r) ? r : null; };
    list.addEventListener('touchstart', (e) => {
      end();
      swallow = false;
      const row = rowOf(e.target);
      if (!row || e.touches.length > 1) return;
      ({ clientX: x, clientY: y } = e.touches[0]);
      timer = setTimeout(() => {
        anchor = row;
        swallow = true; // puszczenie palca nie może otworzyć pliku ani cofnąć zaznaczenia
        this.start();
        before = new Set(this.chosen);
        this.chosen.add(row.dataset.id);
        this.paint();
      }, 420);
    }, { passive: true });
    list.addEventListener('touchmove', (e) => {
      const t = e.touches[0];
      if (!anchor) {
        if (Math.hypot(t.clientX - x, t.clientY - y) > 10) end();
        return;
      }
      e.preventDefault(); // palec zaznacza, więc lista się nie przewija
      const row = rowOf(document.elementFromPoint(t.clientX, t.clientY));
      if (!row) return;
      const rows = [...list.querySelectorAll('.row[data-id]')], a = rows.indexOf(anchor), b = rows.indexOf(row);
      if (a < 0) return;
      this.chosen = new Set([...before, ...rows.slice(Math.min(a, b), Math.max(a, b) + 1).map((r) => r.dataset.id)]);
      this.paint();
    }, { passive: false });
    list.addEventListener('touchend', end);
    list.addEventListener('touchcancel', end);
    list.addEventListener('contextmenu', (e) => { if (rowOf(e.target)) e.preventDefault(); });
    list.addEventListener('click', (e) => {
      const row = rowOf(e.target);
      if (!row || !(this.on || swallow)) return;
      e.stopPropagation();
      e.preventDefault();
      if (!swallow) this.toggle(row.dataset.id);
      swallow = false;
    }, true);
  }

  start() {
    if (this.on) return;
    this.on = true;
    this.pop = UI.pushOverlay(() => this.stop());
    if (document.activeElement) document.activeElement.blur();
    this.paint();
  }

  stop() {
    if (!this.on) return;
    this.on = false;
    this.chosen.clear();
    this.pop();
    this.paint();
  }

  toggle(id) {
    if (!this.chosen.delete(id)) this.chosen.add(id);
    if (this.chosen.size) this.paint();
    else this.stop();
  }

  toggleAll() {
    const ids = this.all().map((it) => it.id), full = ids.every((id) => this.chosen.has(id));
    for (const id of ids) full ? this.chosen.delete(id) : this.chosen.add(id);
    this.paint();
  }

  run(action = 'pack') {
    const ids = [...this.chosen];
    if (!ids.length) return;
    this.stop();
    this[action](ids);
  }

  /** Wołane też po każdym przerysowaniu listy. */
  paint() {
    const n = this.chosen.size;
    this.bar.hidden = !this.on;
    this.title.textContent = n ? `${n} ${plPlural(n, 'zaznaczony', 'zaznaczone', 'zaznaczonych')}` : 'Wybierz pliki';
    this.go.disabled = !n;
    this.list.classList.toggle('picking', this.on);
    this.list.querySelectorAll('.row[data-id]').forEach((r) => {
      const on = this.chosen.has(r.dataset.id), b = r.querySelector('.open');
      r.classList.toggle('sel', on);
      if (this.on) b.setAttribute('aria-pressed', String(on));
      else b.removeAttribute('aria-pressed');
    });
    this.changed(n);
  }
}
