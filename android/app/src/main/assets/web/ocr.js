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
    const sideways = this.sideways(canvas);
    if (!sideways) { // zwykle strona leży prosto i jeden odczyt wystarcza
      this.onProgress = progress;
      const w = await this.words(canvas);
      if (w.sure) return { text: this.tidy(w.text), turn: 0 };
    }
    const turn = await this.findTurn(canvas, sideways), page = turn ? this.turned(canvas, turn) : canvas;
    this.onProgress = progress;
    const words = await this.words(page);
    if (page !== canvas) page.width = page.height = 0;
    return { text: this.tidy(words.text), turn };
  },

  /** Kopia obrócona o ćwierćobroty w prawo i zmniejszona do max pikseli. */
  turned(c, turn, max = Infinity) {
    const k = Math.min(1, max / Math.max(c.width, c.height)), w = Math.round(c.width * k), ht = Math.round(c.height * k);
    const o = document.createElement('canvas'), g = o.getContext('2d');
    o.width = turn % 2 ? ht : w;
    o.height = turn % 2 ? w : ht;
    g.imageSmoothingQuality = 'high';
    g.translate(o.width / 2, o.height / 2);
    g.rotate(turn * Math.PI / 2);
    g.drawImage(c, -w / 2, -ht / 2, w, ht);
    return o;
  },

  /**
   * Czy wiersze biegną w pionie: w poprzek wierszy jasność skacze (wiersz – odstęp), wzdłuż nich się uśrednia.
   * Liczone w kaflach, żeby margines, kolumny i lekkie przekrzywienie nie przeszkadzały.
   */
  sideways(c) {
    const s = this.turned(c, 0, 1200), { width: w, height: ht } = s, d = s.getContext('2d').getImageData(0, 0, w, ht).data, T = 100;
    let rows = 0, cols = 0;
    for (let ty = 0; ty + T <= ht; ty += T) {
      for (let tx = 0; tx + T <= w; tx += T) {
        const r = new Float32Array(T), q = new Float32Array(T);
        for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) { const v = d[((ty + y) * w + tx + x) * 4 + 1] / T; r[y] += v; q[x] += v; }
        const jump = (a) => { let m = 0; for (let i = 2; i < T; i++) m += Math.abs(a[i] - a[i - 2]); return m; };
        const a = jump(r), b = jump(q);
        if (a + b > 150) { if (a > b) rows++; else cols++; }
      }
    }
    s.width = s.height = 0;
    return cols > rows;
  },

  /** O ile ćwierćobrotów w prawo obrócić stronę, żeby tekst był prosto. Porównuje szybkie odczyty zmniejszonej strony. */
  async findTurn(canvas, sideways) {
    this.onProgress = null;
    const order = sideways ? [1, 3, 0, 2] : [0, 2, 1, 3], got = [];
    for (const turn of order) {
      const c = this.turned(canvas, turn, 1800), { score, sure } = await this.words(c);
      c.width = c.height = 0;
      got.push([score, turn]);
      if (sure) break; // prawie same pewne słowa – dalej nie trzeba szukać
      if (got.length === 2 && Math.max(got[0][0], got[1][0]) > 60) break; // kierunek wierszy dobry, wybór z dwóch
    }
    return got.sort((a, b) => b[0] - a[0])[0][1];
  },

  /** Odczyt bez wierszy, które są śmieciami (wzór obrusa, plamy), z oceną: liczba liter w pewnych słowach. */
  async words(canvas) {
    const { data } = await this.worker.recognize(canvas, {}, { text: false, blocks: true });
    const out = [];
    let score = 0, all = 0;
    for (const b of data.blocks || []) {
      for (const p of b.paragraphs) {
        const lines = [];
        for (const l of p.lines) {
          let good = 0, size = 0, sum = 0;
          for (const w of l.words) {
            const n = (w.text.match(/[\p{L}\p{N}]/gu) || []).length;
            size += w.text.length;
            sum += w.confidence * w.text.length;
            if (n > 2 && n >= w.text.length * 0.7 && w.confidence > 70) good += n;
          }
          score += good;
          all += size;
          if (good ? sum / size > 40 : sum / size > 75) lines.push(l.text.trimEnd());
        }
        if (lines.length) out.push(lines.join('\n'));
      }
    }
    return { text: out.join('\n\n'), score, sure: score > 80 && score > all * 0.6 };
  },

  async stop() {
    const w = this.worker;
    this.worker = null;
    if (w) await w.terminate();
  },

  tidy: (t) => (t || '').replace(/^[|¦]\s+/gm, '').replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim(),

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
