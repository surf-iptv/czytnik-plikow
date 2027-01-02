/*
 * Odczytywanie tekstu ze zdjęć: Tesseract (lib/tesseract, Apache 2.0) z polskim modelem, w całości w telefonie.
 * Obraz trzeba wcześniej wyprostować i oczyścić (ScanDoc) – bez tego wynik na zdjęciach z cieniem jest dużo gorszy.
 */
'use strict';

const Ocr = {
  worker: null,
  onProgress: null,

  /** Wersja modułu jest jedna, z instrukcjami SIMD (WebView 91+). */
  supported: () => typeof WebAssembly === 'object' && WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11])),

  async start() {
    if (this.worker) return;
    if (!this.supported()) throw new Error('OLD_WEBVIEW');
    if (!window.Tesseract) await UI.script('lib/tesseract/tesseract.min.js');
    const at = new URL('lib/tesseract/', location.href).href;
    this.worker = await Tesseract.createWorker('pol', 1, {
      workerPath: at + 'worker.min.js', corePath: at + 'tesseract-core-simd-lstm.js', langPath: at.replace(/\/$/, ''),
      gzip: false, cacheMethod: 'none', workerBlobURL: false,
      logger: (m) => { if (m.status === 'recognizing text' && this.onProgress) this.onProgress(m.progress); },
      errorHandler: (e) => console.error(e),
    });
  },

  async read(canvas, progress) {
    await this.start();
    this.onProgress = progress;
    const { data } = await this.worker.recognize(canvas);
    return this.tidy(data.text);
  },

  async stop() {
    const w = this.worker;
    this.worker = null;
    if (w) await w.terminate();
  },

  tidy: (t) => (t || '').replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim(),

  message: (e) => (String(e && e.message) === 'OLD_WEBVIEW'
    ? 'Odczyt tekstu wymaga nowszego składnika „Android System WebView”. Zaktualizuj go w Sklepie Play i spróbuj ponownie.'
    : 'Nie udało się odczytać tekstu. Spróbuj jeszcze raz albo zamknij inne aplikacje, jeśli telefonowi brakuje pamięci.'),
};

/** Ekran z odczytanym tekstem: poprawianie, kopiowanie, zapis do TXT, udostępnianie. */
function showText(text, name) {
  const area = h('textarea', { class: 'text', spellcheck: 'false', 'aria-label': 'Odczytany tekst' });
  area.value = text;
  const title = h('input', { type: 'text', value: name, maxlength: 100, autocomplete: 'off', enterkeyhint: 'done', 'aria-label': 'Nazwa pliku' });
  let pop, saved = '', preparing = false;
  const prepare = async (then) => {
    if (Made.busy || preparing) return;
    if (!area.value.trim()) { UI.toast('Nie ma tekstu do zapisania'); return; }
    preparing = true;
    try {
      Made.clear();
      // znacznik UTF-8 i końce wierszy Windows – polskie litery będą dobre także w starych edytorach
      await Made.add(Made.base(title.value.trim().replace(/\.txt$/i, '') + '.txt') + '.txt', new Blob(['\uFEFF' + area.value.replace(/\r?\n/g, '\r\n')], { type: 'text/plain' }));
      const now = area.value;
      Made.onSaved = () => { saved = now; };
      then();
    } catch (e) {
      console.error(e);
      UI.toast('Nie udało się przygotować pliku – sprawdź wolne miejsce w telefonie');
    } finally {
      preparing = false;
    }
  };
  const close = () => { el.remove(); pop(); };
  const leave = () => {
    if (area.value === saved || !area.value.trim()) { close(); return; }
    pop(); // Wstecz zdejmuje ten ekran z listy nakładek, a użytkownik może jeszcze zostać
    pop = UI.pushOverlay(leave);
    UI.dialog({
      title: 'Zamknąć bez zapisania?', body: 'Odczytany tekst zniknie. Możesz go też skopiować.',
      buttons: [{ label: 'Zostań' }, { label: 'Zamknij', primary: true, action: close }],
    });
  };
  const btn = (ico, label, onclick, cls = 'btn ghost') => h('button', { class: cls, 'data-made': true, html: icon(ico) + label, onclick });
  const el = h('div', { class: 'textpage' },
    h('header', { class: 'bar' },
      h('button', { class: 'ibtn', 'aria-label': 'Wstecz', html: icon('back'), onclick: leave }),
      h('div', { class: 'title' }, h('div', { class: 'name', text: 'Odczytany tekst' }), h('div', { class: 'sub', text: 'Sprawdź i popraw przed zapisaniem' }))),
    area,
    h('div', { class: 'low' },
      h('label', { class: 'fname' }, title, '.txt'),
      h('div', { class: 'row3' },
        btn('copy', 'Kopiuj', () => {
          if (Bridge) Bridge.copy(area.value); else navigator.clipboard.writeText(area.value);
          saved = area.value;
          UI.toast('Skopiowano tekst');
        }),
        btn('share', 'Wyślij', () => prepare(() => Made.share())),
        btn('save', 'Zapisz', () => prepare(() => Made.save()), 'btn'))));
  document.body.append(el);
  pop = UI.pushOverlay(leave);
}
