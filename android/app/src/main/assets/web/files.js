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
