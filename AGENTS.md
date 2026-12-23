# Czytnik plików – zasady dla agentów i przeglądu kodu

Aplikacja na Androida (Java, bez bibliotek) z przeglądarkami formatów w WebView (`android/app/src/main/assets/web`).
Interfejs, komentarze i opisy zmian są po polsku.

## Czego pilnować

- **Bez internetu:** nie dodawać uprawnienia `INTERNET` ani zasobów z sieci. Pliki użytkownika nie opuszczają telefonu.
- **Obca treść jest niezaufana:** żadnych skryptów inline (blokuje je CSP), `innerHTML` tylko z tekstem po ucieczce
  znaków lub po `SafeHtml`. Mostu `window.App` nie wystawiać treści dokumentów.
- **Android 8.0 (API 26)** to minimum – nowsze API tylko za sprawdzeniem `SDK_INT`; cel: API 36.
- **Pamięć:** duże pliki czytać strumieniowo, nie na wątku głównym.
- **Klucz podpisu i `applicationId`** bez zmian – inaczej aktualizacja się nie zainstaluje.
- **Drukowanie:** nowa przeglądarka formatu ustawia `UI.printer` i ma style `@media print`.

## Praca

- Zmiany przez pull request; GitHub Actions buduje APK. Po scaleniu do `main` wersja trafia do Releases.
- Uwagi w przeglądzie: błędy, bezpieczeństwo, utrata danych, zgodność z API 26. Bez uwag o stylu.
