# Czytnik plików

Prosta aplikacja na Androida do **przeglądania** dokumentów – działa bez internetu,
pliki nie są nigdzie wysyłane.

**Pobierz APK:** https://github.com/surf-iptv/czytnik-plikow/releases/latest/download/czytnik-plikow.apk
(Android 8.0 lub nowszy; każda zmiana w gałęzi `main` buduje nową wersję automatycznie).

## Co otwiera

| Format | Jak wygląda |
|---|---|
| **PDF** | strony jak w oryginale, powiększanie dwoma palcami, szukanie w tekście, spis treści, przejście do strony, obrót w lewo i w prawo (pasek na dole ekranu), PDF z hasłem |
| **Word (DOCX), RTF** | widok strony (jak w Wordzie, z nagłówkiem i stopką) albo widok do czytania (tekst zawija się do ekranu) |
| **OpenDocument tekst (ODT)** | jak DOCX – własny konwerter: style, listy, tabele, obrazy, przypisy, podział na strony |
| **Excel (XLSX, XLSM, XLSB, XLS), ODS** | siatka z literami kolumn i numerami wierszy, zakładki arkuszy, scalone komórki, podgląd formuły po stuknięciu w komórkę, polski zapis liczb i dat |
| **CSV** | jak arkusz; samo rozpoznaje kodowanie (UTF-8 / Windows-1250) i separator (`;` `,` tab) |
| **PowerPoint (PPTX, PPT, PPS), ODP** | slajdy z motywem, układami, obrazami i tabelami, notatki prelegenta, pokaz slajdów na pełnym ekranie |
| **XML** | widok dokumentu: pola po polsku, powtarzające się rekordy jako tabele, zwijane sekcje, pliki base64 do otwarcia, dane podpisów XAdES; obok drzewo i kolorowany tekst |
| **E-faktury KSeF** | FA(2)/FA(3) pokazana jak faktura (pozycje, VAT, do zapłaty, numer konta z „Kopiuj”) |
| **E-sprawozdania finansowe** | jednostki inne: bilans, RZiS, zmiany w kapitale, przepływy z nazwami pozycji z ustawy o rachunkowości, najważniejsze liczby, informacja dodatkowa (PDF do otwarcia), podpisy |
| **Kosztorysy ATH** (Norma, SEKO Prix) | działy i pozycje z podstawą, opisem i ilością; krotność, po rozwinięciu obliczenie ilości z sumami częściowymi oraz robocizna, materiały i sprzęt; osobno zestawienie RMS. Ceny tylko takie, jakie są w pliku – narzutów czytnik nie przelicza |
| **ZIP** | lista plików z folderami; każdy plik z archiwum otwiera się w czytniku; udostępnienie i zapis paczki, rozpakowanie całości do wybranego folderu |
| **E-maile (EML, MSG z Outlooka, MHT)** | nadawca, odbiorcy, treść (bez skryptów i śledzących obrazków), załączniki otwierane w czytniku |
| **EPUB** | e-booki: rozdziały, spis treści, zapamiętane miejsce czytania, tryb nocny |
| **Markdown, HTML** | sformatowany tekst, strony bez skryptów |
| **Rysunki DWG, DXF** | rysunki z AutoCADa: warstwy z kolorami, bloki, wymiary, teksty; przesuwanie i powiększanie palcami. Bez kreskowań (HATCH) i odnośników (LEADER) |
| **Tekst** (TXT, JSON, LOG…) | zawijanie wierszy, czcionka stała, zmiana kodowania, formatowanie JSON |
| **Obrazy** (JPG, PNG, GIF, WEBP, HEIC) | dopasowanie do ekranu, powiększanie; HEIC na Androidzie 9+ |

Nieobsługiwane (z jasnym komunikatem i przyciskiem „Otwórz w innej aplikacji”): stary `.doc`, RAR/7z, pliki Office zaszyfrowane hasłem.

## Jak się z niej korzysta

- **Otwórz plik** – wybór pliku z telefonu, Dysku Google, Pobranych itd.
- **Otwórz za pomocą → Czytnik plików** – prosto z Gmaila, menedżera plików, WhatsAppa.
- **Skanuj** – aparat z podglądem na żywo: zielona ramka pokazuje kartkę jeszcze przed zrobieniem zdjęcia, można robić
  kolejne strony pod rząd. Czytnik prostuje kartkę i usuwa cienie (tryby: dokument, czarno-biały, oryginał), brzegi można poprawić
  palcem. Zdjęcia można też dodać z galerii albo zrobić aplikacją Aparat. Zmiana kolejności, obrót, zapis do PDF, JPG albo PNG.
  Wszystko dzieje się w telefonie. O zgodę na aparat aplikacja pyta przy pierwszym skanie; bez niej działa dodawanie zdjęć z telefonu.
- **Tekst ze zdjęcia** – zdjęcie kartki (albo otwarty obraz i przycisk „Odczytaj tekst”, albo skan zapisywany jako TXT) zamienia na tekst
  w telefonie, bez internetu. Kartka jest najpierw wycinana z tła, prostowana i oczyszczana z cieni, a leżąca bokiem albo do góry nogami – sama obracana. Tekst można poprawić, skopiować, wysłać albo zapisać do TXT.
  Działa dla druku po polsku; pismo odręczne i tabele wychodzą słabiej. Wymaga Android System WebView 91 lub nowszego.
- **Konwertuj** – zdjęcia (JPG, PNG, WEBP, HEIC, BMP, SVG…) na jeden PDF albo na JPG/PNG, strony PDF na JPG/PNG (200 dpi), arkusze na CSV, XLSX
  albo ODS, CSV na XLSX albo ODS, kosztorys ATH na arkusz. Wejście z ekranu głównego, z menu ⋮ otwartego pliku albo po zaznaczeniu kilku plików.
  Arkusze zachowują wartości i formuły, a tracą kolory i czcionki. Gotowe pliki można zapisać, udostępnić albo otworzyć.
- **Foldery** – „Pobrane” i foldery dodane przyciskiem „Dodaj folder”: podfoldery i wszystkie pliki, które aplikacja otwiera (od najnowszych
  albo według nazwy), z filtrami i szukaniem. Wstecz z pliku wraca w to samo miejsce listy. Od Androida 11 folder Pobrane wymaga włączenia
  w ustawieniach dostępu do wszystkich plików (`MANAGE_EXTERNAL_STORAGE`); pozostałe foldery wskazuje się w oknie systemowym, bez tej zgody.
- **Spakuj do ZIP** – wybór plików (z telefonu, z listy ostatnich albo „Udostępnij → Czytnik plików” kilku plików naraz), nazwa i paczka gotowa
  do udostępnienia lub zapisania w telefonie. Kilka plików naraz: przytrzymanie pliku na liście ostatnich albo w folderze zaczyna zaznaczanie
  (przesuwanie palca zaznacza kolejne, dotknięcie dodaje lub usuwa), a **Spakuj** u góry po prawej tworzy z nich paczkę. Paczka do 150 MB zostaje na liście ostatnich, więc można ją udostępnić później.
  Na dole otwartej paczki są przyciski **Udostępnij**, **Zapisz** i **Rozpakuj** (do nowego folderu w wybranym miejscu),
  a **Podziel** robi z niej części pod załączniki e-mail (18, 10, 5 MB albo własny rozmiar). Każda część to osobny ZIP z całymi plikami, więc otwiera się
  bez łączenia. Gdy pojedynczy plik przekracza limit, paczkę można pociąć na `nazwa.zip.001`, `.002`… – łączy je 7-Zip albo „Połącz części” w czytniku. Archiwów z hasłem nie obsługuje.
- **Ostatnio otwierane** – lista na ekranie startowym podzielona na dni, z filtrami rodzaju plików i szukaniem po nazwie, każdy rodzaj pliku ma własną ikonę z rozszerzeniem (e-faktura KSeF też). Pliki otwarte z innych aplikacji są zapamiętywane jako kopia (dostęp do oryginału wygasa), większe niż 150 MB – nie.
- **Drukowanie** – ikona drukarki na górnym pasku albo menu **⋮ → Drukuj…**: drukarka albo „Zapisz jako PDF”. PDF drukuje się jako oryginał
  (obrócony w czytniku – tak, jak widać na ekranie),
  dokumenty z podziałem na kartki, arkusz dopasowany do szerokości strony (bieżąca zakładka), slajdy po jednym
  na kartce, rysunek DXF w całości na jednej stronie (bez zachowania skali). ZIP – po otwarciu pliku z archiwum.
- Menu **⋮**: udostępnij, otwórz w innej aplikacji (np. do edycji), informacje o pliku.

## Budowa

- `android/app/src/main/java/pl/zooolw/czytnik/` – część Android (Java, bez bibliotek):
  ekran z WebView, rozpoznawanie typu pliku po zawartości, lista ostatnich, udostępnianie.
- `android/app/src/main/assets/web/` – przeglądarki (HTML/JS), po jednej na rodzaj pliku.
  Plik podawany jest stronie pod adresem `https://appassets.androidplatform.net/file/…`
  bezpośrednio z telefonu; dokumenty nie mogą niczego pobierać z internetu.
- `.github/workflows/android.yml` – budowanie na GitHubie: APK do instalacji (Releases)
  i AAB dla Google Play (artefakt `czytnik-plikow-aab` w zakładce Actions).
- Cel: Android 16 (targetSdk 36) – wymóg Google Play od 31.08.2026. Wstecz działa przez
  `OnBackInvokedCallback` (predictive back), a ekran odsuwa się od pasków systemowych
  (edge-to-edge od Androida 15).
- Bezpieczeństwo stron: każda strona ma Content-Security-Policy (tylko skrypty z aplikacji,
  bez skryptów inline), a otwierany plik jest podawany z nagłówkiem `sandbox`.

### Biblioteki (open source, w `assets/web/lib`)

- [pdf.js](https://github.com/mozilla/pdf.js) 6.5 (Mozilla, Apache 2.0) – PDF
- [docx-preview](https://github.com/VolodymyrBaydalka/docxjs) 0.4 (Apache 2.0) – DOCX
- [SheetJS CE](https://sheetjs.com) 0.20.3 (Apache 2.0) – arkusze
- [JSZip](https://stuk.github.io/jszip/) 3.10 (MIT) – archiwa ZIP (DOCX/ODT/EPUB/PPTX)
- [DOMPurify](https://github.com/cure53/DOMPurify) 3.5 (Apache 2.0 / MPL 2.0) – usuwanie skryptów z HTML i e-maili
- [marked](https://marked.js.org) 18 (MIT) – Markdown
- [dxf-parser](https://github.com/gdsestimating/dxf-parser) 1.1 (MIT) – odczyt plików DXF
- [Tesseract.js](https://github.com/naptha/tesseract.js) 7 z polskim modelem (Apache 2.0) – tekst ze zdjęć
- [@file-viewer/ppt](https://www.npmjs.com/package/@file-viewer/ppt) 1.0 (Apache 2.0) – stare prezentacje PPT
- [acadrust](https://crates.io/crates/acadrust) 0.7 (MPL 2.0) – odczyt DWG; moduł WebAssembly `lib/dwg/dwg2dxf.wasm` powstaje z `tools/dwg`:
  `cargo build --release --target wasm32-unknown-unknown`

Pełne teksty licencji: `assets/web/lib/THIRD_PARTY_LICENSES.txt` (w aplikacji: ⋮ → O aplikacji → Licencje).

Własne konwertery: kosztorysy ATH, ODT/ODP, RTF, PPTX, MIME i MSG (e-maile), KSeF, e-sprawozdania, XML jako dokument, EPUB, rysowanie DXF.
