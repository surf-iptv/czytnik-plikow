/*
 * Aparat z podglądem na żywo: ramka pokazuje, którą kartkę złapie zdjęcie. Obraz z aparatu jest
 * tylko na tym ekranie – do części Android idzie wyłącznie zrobione zdjęcie.
 */
'use strict';

class ScanCam {
  /**
   * shoot(blob, hint) zapisuje zdjęcie; hint = { quad, ratio } – ramka z podglądu w chwili zdjęcia.
   * onClose() – ekran zamknięty, onApp() – użytkownik woli systemową aplikację Aparat.
   */
  constructor({ shoot, onClose, onApp }) {
    Object.assign(this, { shoot, onClose, onApp });
    this.count = 0;
    this.taking = false;
    this.quad = null;
    this.run = 0;
    const NS = 'http://www.w3.org/2000/svg';
    this.video = h('video', { muted: true, playsinline: true });
    this.video.muted = true;
    this.poly = document.createElementNS(NS, 'polygon');
    this.svg = document.createElementNS(NS, 'svg');
    this.svg.append(this.poly);
    this.hint = h('div', { class: 'hint', role: 'status' });
    this.msg = h('div', { class: 'msg', hidden: true });
    this.torch = h('button', { class: 'ibtn', 'aria-label': 'Lampa', 'aria-pressed': 'false', hidden: true, html: icon('flash'), onclick: () => this.setTorch(!this.lit) });
    this.shutter = h('button', { class: 'shutter', 'aria-label': 'Zrób zdjęcie', disabled: true, onclick: () => this.take() });
    this.ready = h('button', { class: 'ready', onclick: () => this.close() });
    this.el = h('div', { class: 'cam' },
      h('div', { class: 'top' }, h('button', { class: 'ibtn', 'aria-label': 'Wstecz', html: icon('back'), onclick: () => this.close() }), this.hint, this.torch),
      h('div', { class: 'view' }, this.video, this.svg, this.msg),
      h('div', { class: 'low' }, h('span'), this.shutter, this.ready));
    this.small = document.createElement('canvas');
    this.video.addEventListener('playing', () => { this.video.classList.add('on'); this.shutter.disabled = this.taking; });
    document.body.append(this.el);
    // „wstecz” zdejmuje nakładkę, zanim ją zamknie – gdy zamknięcie musi poczekać, zakładamy ją znowu
    const back = () => { if (this.taking) this.pop = UI.pushOverlay(back); this.close(); };
    this.pop = UI.pushOverlay(back);
    // w tle aparat musi być zwolniony dla innych aplikacji
    this.onVisible = () => {
      if (document.hidden) this.stop();
      else if (!this.stream && (!this.failed || (this.failed === 'NotAllowedError' && Bridge.scanCamera() === 'yes'))) this.start();
    };
    document.addEventListener('visibilitychange', this.onVisible);
    this.setCount(0);
    this.start();
  }

  setCount(n) {
    this.count = n;
    this.ready.textContent = n ? `Gotowe (${n})` : 'Zamknij';
  }

  async start() {
    const mine = ++this.run;
    this.failed = null;
    this.msg.hidden = true;
    this.hint.textContent = '';
    let stream;
    try {
      if (!navigator.mediaDevices) throw new DOMException('Brak obsługi', 'NotSupportedError');
      stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 2560 }, height: { ideal: 1920 } } });
      if (mine !== this.run) { stream.getTracks().forEach((t) => t.stop()); return; }
      this.stream = stream;
      this.track = stream.getVideoTracks()[0];
      this.track.addEventListener('ended', () => { if (this.stream === stream) { this.stop(); this.fail({ name: 'NotReadableError' }); } });
      this.video.srcObject = stream;
      await this.video.play();
    } catch (e) {
      if (mine !== this.run) return;
      console.warn('aparat', e);
      this.stop();
      this.fail(e);
      return;
    }
    if (mine !== this.run) return;
    const caps = this.track.getCapabilities ? this.track.getCapabilities() : {};
    this.torch.hidden = !caps.torch;
    this.lit = false;
    this.torch.setAttribute('aria-pressed', 'false');
    this.watch(mine);
  }

  stop() {
    this.run++;
    if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
    this.stream = this.track = null;
    this.video.srcObject = null;
    this.video.classList.remove('on');
    this.shutter.disabled = true;
    this.torch.hidden = true;
    this.show(null);
  }

  /** Aparat niedostępny: co się stało i co można zrobić zamiast tego. */
  fail(e) {
    this.failed = e.name;
    const denied = e.name === 'NotAllowedError', blocked = denied && Bridge.scanCamera() === 'blocked';
    this.hint.textContent = '';
    this.msg.replaceChildren(...[
      h('p', { text: denied ? 'Podgląd na żywo wymaga zgody na aparat. Obraz nie opuszcza telefonu.' : 'Nie udało się uruchomić podglądu z aparatu. Być może używa go inna aplikacja.' }),
      blocked ? h('button', { class: 'btn', text: 'Otwórz ustawienia', onclick: () => Bridge.scanSettings() })
        : h('button', { class: 'btn', text: denied ? 'Zezwól na aparat' : 'Spróbuj ponownie', onclick: () => this.start() }),
      denied ? null : h('button', { class: 'btn ghost', text: 'Użyj aplikacji Aparat', onclick: () => { this.close(); this.onApp(); } }),
      h('button', { class: 'btn ghost', text: 'Dodaj zdjęcia z telefonu', onclick: () => { this.close(); Bridge.scanGallery(); } })].filter(Boolean));
    this.msg.hidden = false;
  }

  async setTorch(on) {
    try {
      await this.track.applyConstraints({ advanced: [{ torch: on }] });
      this.lit = on;
      this.torch.setAttribute('aria-pressed', String(on));
    } catch (e) { UI.toast('Lampa jest niedostępna'); }
  }

  /** Szuka kartki kilka razy na sekundę; przerwa zależy od szybkości telefonu, żeby ekran reagował. */
  async watch(mine) {
    const v = this.video, c = this.small, g = c.getContext('2d', { willReadFrequently: true });
    let miss = 0;
    while (mine === this.run) {
      const t = performance.now();
      if (!this.taking && v.videoWidth) {
        const k = 320 / Math.max(v.videoWidth, v.videoHeight);
        const w = Math.round(v.videoWidth * k), hh = Math.round(v.videoHeight * k);
        if (c.width !== w || c.height !== hh) { c.width = w; c.height = hh; this.quad = null; }
        g.drawImage(v, 0, 0, w, hh);
        const q = ScanDoc.detect(g.getImageData(0, 0, w, hh));
        if (q) { miss = 0; this.show(this.smooth(q)); }
        else if (++miss > 3) this.show(null); // pojedyncze zgubienie nie miga ramką
        this.hint.textContent = this.quad ? 'Kartka znaleziona – zrób zdjęcie' : 'Skieruj aparat na całą kartkę';
      }
      const took = performance.now() - t;
      await new Promise((r) => setTimeout(r, Math.max(50, took)));
    }
  }

  /** Małe drgania wygładzamy, duży ruch pokazujemy od razu. */
  smooth(q) {
    const p = this.quad;
    if (!p) return q;
    const move = Math.max(...q.map((c, i) => Math.hypot(c[0] - p[i][0], c[1] - p[i][1])));
    const k = move > 0.06 ? 1 : 0.45;
    return q.map((c, i) => [p[i][0] + (c[0] - p[i][0]) * k, p[i][1] + (c[1] - p[i][1]) * k]);
  }

  show(q) {
    this.quad = q;
    this.el.classList.toggle('found', !!q);
    const v = this.video, W = v.clientWidth, H = v.clientHeight;
    if (!q || !v.videoWidth) { this.poly.setAttribute('points', ''); return; }
    // obraz mieści się w całości (object-fit: contain), więc wokół niego może być margines
    const k = Math.min(W / v.videoWidth, H / v.videoHeight), w = v.videoWidth * k, hh = v.videoHeight * k;
    this.poly.setAttribute('points', q.map(([x, y]) => `${(W - w) / 2 + x * w},${(H - hh) / 2 + y * hh}`).join(' '));
  }

  /** Zdjęcie w pełnej rozdzielczości aparatu; gdy telefon tego nie umie – klatka z podglądu. */
  async photo() {
    if (window.ImageCapture) {
      try {
        const ic = new ImageCapture(this.track);
        const limit = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('Aparat nie odpowiada')), ms))]);
        const caps = await limit(ic.getPhotoCapabilities(), 3000);
        const W = caps.imageWidth && caps.imageWidth.max, H = caps.imageHeight && caps.imageHeight.max;
        const opt = {};
        if (W && H) { // ok. 12 Mpix wystarcza na A4 w 300 dpi
          const k = Math.min(1, 4000 / Math.max(W, H));
          opt.imageWidth = Math.round(W * k);
          opt.imageHeight = Math.round(H * k);
        }
        const blob = await limit(ic.takePhoto(opt), 8000);
        if (blob && blob.size) return blob;
      } catch (e) { console.warn('takePhoto', e); }
    }
    const v = this.video, c = document.createElement('canvas');
    if (!v.videoWidth) throw new Error('Brak obrazu');
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    c.getContext('2d').drawImage(v, 0, 0);
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.95));
    c.width = c.height = 0;
    if (!blob) throw new Error('Brak pamięci');
    return blob;
  }

  async take() {
    if (this.taking || !this.stream) return;
    this.taking = true;
    this.shutter.disabled = true;
    this.el.classList.add('taking');
    this.hint.textContent = 'Trzymaj telefon nieruchomo…';
    const v = this.video, hint = this.quad && { quad: this.quad, ratio: v.videoWidth / v.videoHeight };
    try {
      const blob = await this.photo();
      this.hint.textContent = this.closing ? 'Kończę zapisywać zdjęcie…' : 'Zapisuję zdjęcie…';
      await this.shoot(blob, hint);
      this.setCount(this.count + 1);
    } catch (e) {
      console.warn(e);
      UI.toast('Nie udało się zrobić zdjęcia – spróbuj jeszcze raz');
    }
    this.taking = false;
    this.el.classList.remove('taking');
    this.shutter.disabled = !this.stream;
    if (this.closing) this.close();
  }

  close() {
    if (!this.el.isConnected) return;
    // zdjęcie w toku najpierw dokończymy: strona nie przepadnie i nie pomiesza się z zapisem skanu
    if (this.taking) {
      this.closing = true;
      this.ready.disabled = true;
      this.hint.textContent = 'Kończę zapisywać zdjęcie…';
      return;
    }
    this.stop();
    document.removeEventListener('visibilitychange', this.onVisible);
    this.el.remove();
    this.pop();
    this.onClose();
  }
}
