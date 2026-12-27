/* Pakowanie plików do ZIP: lista wybranych plików, nazwa i postęp. Pakuje część Android (Zips.java). */
'use strict';
const byId = (id) => document.getElementById(id);
const nameEl = byId('name');
let files = [], busy = false, packing = false;

const z2 = (n) => String(n).padStart(2, '0');
const now = new Date();
nameEl.value = `Paczka ${now.getFullYear()}-${z2(now.getMonth() + 1)}-${z2(now.getDate())} ${z2(now.getHours())}.${z2(now.getMinutes())}`;

UI.bar({ menu: () => [] });
const button = (ico, text, cls, onclick) => h('button', { class: 'btn ' + cls, html: icon(ico) + text, onclick });
const add = button('plus', 'Dodaj pliki', 'ghost', () => Bridge.packAdd());
const share = button('share', 'Spakuj i udostępnij', '', () => make(true));
const only = button('zip', 'Tylko spakuj', 'ghost', () => make(false));
const join = button('zip', 'Połącz części', '', () => {
  if (busy) return;
  busy = packing = true;
  UI.loading('Łączę części… Wstecz przerywa.');
  Bridge.packJoin();
});
const info = h('div', { class: 'join' });
byId('acts').append(info, add, join, share, only);

/** Suma rozmiarów; null, gdy któryś plik nie podaje rozmiaru (tak bywa z plikami z chmury). */
const total = () => (files.every((f) => f.size >= 0) ? files.reduce((a, f) => a + f.size, 0) : null);

function render() {
  const t = total();
  byId('sum').textContent = files.length ? `${files.length} ${plPlural(files.length, 'plik', 'pliki', 'plików')}${t == null ? '' : ' · ' + UI.formatSize(t)}` : '';
  byId('files').replaceChildren(...files.map((f) => h('div', { class: 'f' }, fileIcon(f.name),
    h('div', { class: 't' }, h('div', { class: 'nm', text: f.name }), f.size >= 0 ? h('div', { class: 'meta', text: UI.formatSize(f.size) }) : null),
    h('button', { class: 'ibtn', 'aria-label': 'Usuń z paczki: ' + f.name, html: icon('close'), onclick: () => { if (busy) return; Bridge.packRemove(f.id); refresh(); } }))));
  if (!files.length) byId('sum').replaceChildren(h('div', { class: 'none', text: 'Wybierz pliki, które mają trafić do paczki. Oryginały zostaną na swoim miejscu.' }));
  share.disabled = only.disabled = !files.length;
  showJoin();
}
/** Same kawałki „nazwa.zip.001”, „.002”… – zamiast pakowania proponujemy ich połączenie. */
function showJoin() {
  const p = files.map((f) => /^(.+\.zip)\.(\d{3})$/i.exec(f.name));
  const joinable = files.length > 0 && p.every((m) => m && m[1].toLowerCase() === p[0][1].toLowerCase());
  for (const el of [share, only, document.querySelector('label.name')]) el.style.display = joinable ? 'none' : '';
  join.hidden = info.hidden = !joinable;
  if (!joinable) return;
  const nums = new Set(p.map((m) => Number(m[2]))), max = Math.max(...nums), missing = [];
  for (let i = 1; i <= max; i++) if (!nums.has(i)) missing.push(i);
  const twice = nums.size < files.length;
  join.disabled = missing.length > 0 || twice || files.length < 2;
  info.textContent = twice ? 'Ta sama część jest na liście dwa razy – usuń powtórzoną.'
    : missing.length ? `To kawałki paczki „${p[0][1]}”. Brakuje części: ${missing.slice(0, 10).join(', ')}. Dodaj je, żeby połączyć paczkę.`
      : files.length < 2 ? `To pierwszy kawałek paczki „${p[0][1]}”. Dodaj pozostałe części, żeby ją połączyć.`
        : `To kawałki paczki „${p[0][1]}”. Połącz je, gdy na liście są wszystkie części.`;
}

function refresh() {
  try { files = JSON.parse(Bridge.packList()); } catch (e) { files = []; }
  render();
}

function make(andShare) {
  if (busy || !files.length) return;
  const name = nameEl.value.trim().replace(/\.zip$/i, '').trim();
  if (!name.replace(/[.\s]/g, '')) { UI.toast('Wpisz nazwę paczki'); nameEl.focus(); return; }
  nameEl.blur();
  busy = packing = true;
  UI.loading('Pakuję pliki… Wstecz przerywa.');
  Bridge.packMake(name, andShare);
}
const idle = () => { busy = packing = false; UI.done(); };

/* ---------- wołane z części Android ---------- */
window.onPackBusy = () => { busy = true; UI.loading('Dodaję pliki…'); };
window.onPackChanged = () => { idle(); refresh(); };
window.onPackProgress = (bytes) => { const t = total(); if (packing && t) UI.progress(bytes / t); };
window.onPackFailed = (msg) => {
  idle();
  UI.dialog({ title: 'Paczka nie powstała', body: msg, buttons: [{ label: 'OK', primary: true }] });
};
window.onBackExtra = () => {
  if (packing) { Bridge.zipCancel(); return true; }
  if (busy) return true;
  if (!files.length) return false;
  UI.dialog({
    title: 'Porzucić paczkę?', body: 'Lista wybranych plików zostanie wyczyszczona. Same pliki nie zostaną usunięte.',
    buttons: [{ label: 'Zostań' }, { label: 'Porzuć', primary: true, action: () => Bridge.back() }],
  });
  return true;
};

UI.goBack = () => { if (!window.handleBack()) Bridge.back(); };

refresh();
if (Q.get('start') != null && !files.length) {
  history.replaceState(null, '', location.pathname + '?name=' + encodeURIComponent(FILE.name)); // odświeżenie nie otwiera wyboru
  Bridge.packAdd();
}
