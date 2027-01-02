/* Gotowe pliki tworzone na stronie (konwersja, tekst ze zdjęcia): przekazanie części Android, zapis i udostępnianie. */
'use strict';

const Made = {
  /** Poza aplikacją (podgląd w przeglądarce) pliki zostają tutaj. */
  local: [],
  busy: false,
  /** Wywoływane po udanym zapisie w telefonie (rezygnacja w oknie zapisu się nie liczy). */
  onSaved: null,

  clear() { this.local = []; if (Bridge) Bridge.madeClear(); },

  async chunk(blob) {
    if (!Bridge) { this.local[this.local.length - 1].parts.push(blob); return; }
    const CH = 768 * 1024; // wielokrotność 3 – każdy kawałek base64 dekoduje się osobno
    for (let i = 0; i < blob.size; i += CH) {
      const url = await new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result);
        r.onerror = () => reject(r.error);
        r.readAsDataURL(blob.slice(i, i + CH));
      });
      if (!Bridge.madeChunk(url.slice(url.indexOf(',') + 1))) throw new Error('NO_SPACE');
    }
  },

  /** content: Blob albo funkcja async (write) zapisująca plik po kawałku. */
  async add(name, content) {
    if (Bridge ? !Bridge.madeBegin(name) : !this.local.push({ name, parts: [] })) throw new Error('NO_SPACE');
    if (typeof content === 'function') await content((b) => this.chunk(b));
    else await this.chunk(content);
    if (Bridge && !Bridge.madeEnd()) throw new Error('NO_SPACE');
  },

  save() {
    if (this.busy) return;
    if (Bridge) Bridge.madeSave(); else UI.toast('Zapis działa w aplikacji');
  },
  share() {
    if (this.busy) return;
    if (Bridge) Bridge.madeShare(); else UI.toast('Udostępnianie działa w aplikacji');
  },

  /** Nazwa bez rozszerzenia i znaków niedozwolonych w nazwach plików. */
  base: (name) => name.replace(/\.[^.\s]{1,8}$/, '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').trim() || 'plik',
};
/** Trwa zapis w części Android. */
window.onMadeBusy = (on, ok) => { Made.busy = on; if (!on && ok && Made.onSaved) Made.onSaved(); document.querySelectorAll('[data-made]').forEach((b) => { b.disabled = on; }); };
