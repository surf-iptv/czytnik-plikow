/* Części podzielonej paczki: wysyłanie po kolei (jedna część = jedna wiadomość) i zapis w telefonie. */
'use strict';
let data = { cut: false, parts: [] };
try { data = JSON.parse(Bridge.partsList()); } catch (e) { /* pusta lista */ }
const n = data.parts.length, sent = new Set();
let busy = false;

UI.bar({ menu: () => [] });
UI.setSub(`Podzielona na ${n} ${plPlural(n, 'część', 'części', 'części')}`);
document.getElementById('intro').textContent = 'Wyślij każdą część w osobnej wiadomości. ' + (data.cut
  ? 'Odbiorca musi mieć wszystkie części: zapisuje je w jednym folderze i otwiera plik .001 w programie 7-Zip albo łączy w Czytniku plików.'
  : 'Każda część to osobna paczka ZIP z całymi plikami, którą odbiorca otwiera bez łączenia.');

function render() {
  document.getElementById('files').replaceChildren(...data.parts.map((p, i) => h('div', { class: 'f' }, fileIcon(p.name, 'zip'),
    h('div', { class: 't' }, h('div', { class: 'nm', text: p.name }), h('div', { class: 'meta', text: UI.formatSize(p.size) + (sent.has(i) ? ' · przekazana' : '') })),
    h('button', { class: sent.has(i) ? 'btn ghost' : 'btn', text: sent.has(i) ? 'Ponów' : 'Wyślij', 'aria-label': `Wyślij część ${i + 1}`, onclick: () => {
      if (busy) return;
      sent.add(i);
      Bridge.partSend(i);
      render();
    } }))));
}
document.getElementById('acts').append(h('button', { class: 'btn ghost', html: icon('save') + 'Zapisz wszystkie w telefonie', onclick: () => { if (!busy) Bridge.partsSave(); } }));
window.onPartsBusy = (on) => { busy = on; if (on) UI.loading('Zapisuję części…'); else UI.done(); };
window.onBackExtra = () => busy;
UI.goBack = () => { if (!window.handleBack()) Bridge.back(); };
render();
