/* Skrypt strony unsupported.html (wydzielony z HTML – Content-Security-Policy blokuje skrypty inline). */
  'use strict';
  const MSG = {
    doc: ['Stary format Word (.doc)', 'Ten czytnik pokazuje dokumenty Word w nowym formacie DOCX. Stary format .doc otwórz w innej aplikacji albo zapisz go w Wordzie jako DOCX.'],
    encrypted: ['Plik chroniony hasłem', 'Ten dokument Office jest zaszyfrowany hasłem. Czytnik nie otwiera zaszyfrowanych plików Word/Excel.'],
    archive: ['Archiwum RAR / 7z', 'Czytnik otwiera archiwa ZIP. Archiwa RAR i 7z rozpakuj w menedżerze plików.'],
    heic: ['Zdjęcie HEIC', 'Zdjęcia HEIC/HEIF (np. z iPhone’a) czytnik pokazuje na Androidzie 9 lub nowszym. Na tym urządzeniu otwórz je w galerii.'],
    odf: ['Plik OpenDocument', 'Ten rodzaj pliku OpenDocument (np. rysunek ODG lub formuła) nie jest obsługiwany. Czytnik otwiera dokumenty ODT, arkusze ODS i prezentacje ODP.'],
    unknown: ['Nieznany typ pliku', 'Czytnik nie rozpoznał tego pliku. Obsługiwane są m.in.: PDF, DOCX, ODT, RTF, XLSX, XLS, ODS, CSV, PPTX, PPT, ODP, XML (e-faktury KSeF), kosztorysy ATH, ZIP, EML, MSG, EPUB, Markdown, HTML, DXF, DWG, pliki tekstowe i zdjęcia (także HEIC).'],
  };
  const [title, msg] = MSG[Q.get('reason')] || MSG.unknown;
  UI.bar({});
  UI.fail(title, msg, { icon: Q.get('reason') === 'encrypted' ? 'lock' : 'file' });
