/*
 * Ikony rodzajów plików (projekt ze Stitcha): jasna kartka, znak rodzaju i pasek z rozszerzeniem.
 * Rozszerzenie na pasku pochodzi z nazwy pliku, więc np. .xlsm i .xls mają wspólny znak, a własny podpis.
 */
'use strict';

/** rodzaj: [kolor, tło kartki, znak] */
const FILE_ICONS = {
  pdf: ['#DC2626', '#FEE2E2', '<path d="M36 34 H60 V62 L48 54 L36 62 Z" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linejoin="round"/><path d="M42 42 H54" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/>'],
  docx: ['#2563EB', '#DBEAFE', '<line x1="32" y1="36" x2="64" y2="36" stroke="currentColor" stroke-width="3" stroke-linecap="round"/><line x1="32" y1="45" x2="64" y2="45" stroke="currentColor" stroke-width="3" stroke-linecap="round"/><line x1="32" y1="54" x2="52" y2="54" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>'],
  rtf: ['#4F46E5', '#E0E7FF', '<path d="M32 54 L38 36 L44 54 M34 49 H42" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/><line x1="50" y1="38" x2="64" y2="38" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/><line x1="50" y1="46" x2="64" y2="46" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/><line x1="50" y1="54" x2="60" y2="54" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/>'],
  odt: ['#0284C7', '#E0F2FE', '<rect x="32" y="34" width="14" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="2.6"/><line x1="51" y1="36" x2="64" y2="36" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/><line x1="51" y1="44" x2="64" y2="44" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/><line x1="32" y1="54" x2="64" y2="54" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/>'],
  txt: ['#64748B', '#F1F5F9', '<line x1="32" y1="35" x2="64" y2="35" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/><line x1="32" y1="43" x2="58" y2="43" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/><line x1="32" y1="51" x2="64" y2="51" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/><line x1="32" y1="59" x2="48" y2="59" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/>'],
  xlsx: ['#16A34A', '#DCFCE7', '<rect x="32" y="34" width="32" height="24" rx="2" fill="none" stroke="currentColor" stroke-width="2.6"/><line x1="32" y1="42" x2="64" y2="42" stroke="currentColor" stroke-width="2.4"/><line x1="32" y1="50" x2="64" y2="50" stroke="currentColor" stroke-width="2.4"/><line x1="43" y1="34" x2="43" y2="58" stroke="currentColor" stroke-width="2.4"/><line x1="53" y1="34" x2="53" y2="58" stroke="currentColor" stroke-width="2.4"/>'],
  ods: ['#059669', '#D1FAE5', '<rect x="32" y="34" width="32" height="24" rx="2" fill="none" stroke="currentColor" stroke-width="2.6"/><line x1="38" y1="52" x2="38" y2="46" stroke="currentColor" stroke-width="3" stroke-linecap="round"/><line x1="48" y1="52" x2="48" y2="40" stroke="currentColor" stroke-width="3" stroke-linecap="round"/><line x1="58" y1="52" x2="58" y2="43" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>'],
  csv: ['#0D9488', '#CCFBF1', '<line x1="31" y1="38" x2="42" y2="38" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/><line x1="52" y1="38" x2="65" y2="38" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/><path d="M47 38 L45 42" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/><line x1="31" y1="50" x2="42" y2="50" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/><line x1="52" y1="50" x2="65" y2="50" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/><path d="M47 50 L45 54" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>'],
  pptx: ['#EA580C', '#FFEDD5', '<rect x="31" y="34" width="34" height="24" rx="2.5" fill="none" stroke="currentColor" stroke-width="2.6"/><circle cx="48" cy="46" r="7.5" fill="none" stroke="currentColor" stroke-width="2.4"/><path d="M48 38.5 V46 H55.5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>'],
  odp: ['#F97316', '#FEF3C7', '<rect x="31" y="34" width="34" height="24" rx="2.5" fill="none" stroke="currentColor" stroke-width="2.6"/><line x1="40" y1="52" x2="40" y2="45" stroke="currentColor" stroke-width="3" stroke-linecap="round"/><line x1="48" y1="52" x2="48" y2="40" stroke="currentColor" stroke-width="3" stroke-linecap="round"/><line x1="56" y1="52" x2="56" y2="43" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>'],
  xml: ['#D97706', '#FEF3C7', '<path d="M39 38 L31 46 L39 54" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M57 38 L65 46 L57 54" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/><line x1="51" y1="36" x2="45" y2="56" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/>'],
  ksef: ['#1E3A8A', '#E0E7FF', '<rect x="31" y="34" width="34" height="24" rx="2" fill="none" stroke="currentColor" stroke-width="2.5"/><text x="48" y="51" font-family="sans-serif" font-weight="800" font-size="14" fill="currentColor" text-anchor="middle">zł</text>'],
  ath: ['#BE185D', '#FCE7F3', '<rect x="35" y="32" width="26" height="29" rx="3" fill="none" stroke="currentColor" stroke-width="2.6"/><path d="M40 38 H56" stroke="currentColor" stroke-width="3.4" stroke-linecap="round"/><path d="M41 46 h.1 M48 46 h.1 M55 46 h.1 M41 54 h.1 M48 54 h.1 M55 54 h.1" stroke="currentColor" stroke-width="3.8" stroke-linecap="round"/>'],
  html: ['#EA580C', '#FFEDD5', '<circle cx="48" cy="46" r="13" fill="none" stroke="currentColor" stroke-width="2.6"/><ellipse cx="48" cy="46" rx="6" ry="13" fill="none" stroke="currentColor" stroke-width="2.2"/><line x1="35" y1="46" x2="61" y2="46" stroke="currentColor" stroke-width="2.2"/>'],
  md: ['#475569', '#F1F5F9', '<line x1="42" y1="35" x2="39" y2="57" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/><line x1="57" y1="35" x2="54" y2="57" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/><line x1="34" y1="42" x2="62" y2="42" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/><line x1="33" y1="50" x2="61" y2="50" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/>'],
  eml: ['#3B82F6', '#E0F2FE', '<rect x="31" y="36" width="34" height="22" rx="2.5" fill="none" stroke="currentColor" stroke-width="2.6"/><path d="M32 37 L48 48 L64 37" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>'],
  epub: ['#0891B2', '#CFFAFE', '<path d="M48 39 C44 36 36 36 32 38 V56 C36 54 44 54 48 57 C52 54 60 54 64 56 V38 C60 36 52 36 48 39 Z" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linejoin="round"/><line x1="48" y1="39" x2="48" y2="57" stroke="currentColor" stroke-width="2.4"/>'],
  zip: ['#92400E', '#FEF3C7', '<line x1="45" y1="34" x2="51" y2="34" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/><line x1="45" y1="40" x2="51" y2="40" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/><line x1="45" y1="46" x2="51" y2="46" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/><rect x="43" y="50" width="10" height="9" rx="2" fill="none" stroke="currentColor" stroke-width="2.6"/>'],
  dxf: ['#B45309', '#FEF3C7', '<path d="M48 33 L38 57 M48 33 L58 57" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/><circle cx="48" cy="34" r="2.5" fill="currentColor"/><line x1="34" y1="51" x2="62" y2="51" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>'],
  jpg: ['#7C3AED', '#EDE9FE', '<rect x="32" y="34" width="32" height="24" rx="2.5" fill="none" stroke="currentColor" stroke-width="2.6"/><circle cx="40" cy="41" r="2.5" fill="currentColor"/><path d="M33 56 L43 46 L50 53 L55 48 L63 56" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>'],
  heic: ['#9333EA', '#F3E8FF', '<circle cx="48" cy="46" r="12" fill="none" stroke="currentColor" stroke-width="2.6"/><circle cx="48" cy="46" r="5" fill="none" stroke="currentColor" stroke-width="2.6"/><circle cx="54" cy="40" r="1.5" fill="currentColor"/>'],
  other: ['#64748B', '#F1F5F9', ''],
};

const EXT_ICON = {
  pdf: 'pdf', docx: 'docx', docm: 'docx', dotx: 'docx', doc: 'docx', dot: 'docx', rtf: 'rtf', odt: 'odt', ott: 'odt',
  xlsx: 'xlsx', xlsm: 'xlsx', xlsb: 'xlsx', xltx: 'xlsx', xls: 'xlsx', ods: 'ods', csv: 'csv', tsv: 'csv',
  pptx: 'pptx', ppsx: 'pptx', ppt: 'pptx', odp: 'odp', xml: 'xml', ath: 'ath', html: 'html', htm: 'html', xhtml: 'html',
  md: 'md', markdown: 'md', eml: 'eml', mht: 'eml', mhtml: 'eml', msg: 'eml', epub: 'epub',
  zip: 'zip', rar: 'zip', '7z': 'zip', dxf: 'dxf', dwg: 'dxf', heic: 'heic', heif: 'heic',
  jpg: 'jpg', jpeg: 'jpg', png: 'jpg', gif: 'jpg', webp: 'jpg', bmp: 'jpg', svg: 'jpg', avif: 'jpg',
  txt: 'txt', log: 'txt', json: 'txt', ini: 'txt', yaml: 'txt', yml: 'txt',
};
/** Rodzaj rozpoznany po zawartości (część Android) – gdy samo rozszerzenie nic nie mówi. */
const TYPE_ICON = { sheet: 'xlsx', image: 'jpg', text: 'txt' };

/** Ikona pliku na podstawie nazwy i (opcjonalnie) rozpoznanego rodzaju; kind wymusza znak, np. 'ksef'. */
function fileIcon(name, type = '', kind = '') {
  const ext = name.includes('.') ? name.split('.').pop().toLowerCase() : '';
  const own = (o, k) => (Object.prototype.hasOwnProperty.call(o, k) ? o[k] : null);
  const k = kind || own(EXT_ICON, ext) || own(TYPE_ICON, type) || (own(FILE_ICONS, type) ? type : 'other');
  const [color, tint, glyph] = FILE_ICONS[k];
  // nazwa pliku jest obca – do SVG trafiają tylko litery i cyfry
  const known = own(EXT_ICON, ext) || /^[a-z0-9]{1,4}$/.test(ext);
  const label = kind === 'ksef' ? 'KSeF' : (known ? ext : k === 'other' ? '' : k).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
  return h('span', { class: 'ficon', 'aria-hidden': 'true', html:
    `<svg viewBox="18 8 60 82" style="color:${color}">`
    + `<path d="M26 10H58L76 28V82A6 6 0 0 1 70 88H26A6 6 0 0 1 20 82V16A6 6 0 0 1 26 10Z" fill="${tint}"/>`
    + '<path d="M58 10V22A6 6 0 0 0 64 28H76ZM20 68H76V82A6 6 0 0 1 70 88H26A6 6 0 0 1 20 82Z" fill="currentColor"/>'
    + `<text x="48" y="82" font-family="sans-serif" font-weight="700" font-size="${label.length > 4 ? 12 : 14}" fill="#fff" text-anchor="middle">${label}</text>`
    + `${glyph}</svg>` });
}

/** E-faktury KSeF to zwykłe pliki XML – zapamiętujemy rozpoznane, żeby miały własną ikonę na liście. */
const KsefSeen = {
  key: (name, size) => name + '|' + (Number(size) || 0),
  add(name, size) {
    const k = this.key(name, size);
    UI.store.set('ksef', [k, ...UI.store.get('ksef', []).filter((x) => x !== k)].slice(0, 200));
  },
  has(name, size) { return UI.store.get('ksef', []).includes(this.key(name, size)); },
};
