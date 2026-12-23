package pl.zooolw.czytnik;

import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.ParcelFileDescriptor;
import android.print.PageRange;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintDocumentInfo;

import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;

/** Dokumenty przekazywane do systemowego drukowania. */
final class Printing {

    private Printing() {
    }

    interface Source {
        InputStream open() throws IOException;
    }

    /** Gotowy plik PDF – drukowany bez zmian, w pełnej jakości. */
    static final class PdfFile extends PrintDocumentAdapter {
        private final String name;
        private final int pages;
        private final Source source;
        private final Runnable finished;

        PdfFile(String name, int pages, Source source, Runnable finished) {
            this.name = name;
            this.pages = pages;
            this.source = source;
            this.finished = finished;
        }

        @Override
        public void onLayout(PrintAttributes oldAttributes, PrintAttributes newAttributes,
                             CancellationSignal cancel, LayoutResultCallback callback, Bundle extras) {
            if (cancel.isCanceled()) {
                callback.onLayoutCancelled();
                return;
            }
            PrintDocumentInfo info = new PrintDocumentInfo.Builder(name)
                    .setContentType(PrintDocumentInfo.CONTENT_TYPE_DOCUMENT)
                    .setPageCount(pages > 0 ? pages : PrintDocumentInfo.PAGE_COUNT_UNKNOWN)
                    .build();
            // treść PDF nie zależy od ustawień papieru
            callback.onLayoutFinished(info, !newAttributes.equals(oldAttributes));
        }

        @Override
        public void onWrite(PageRange[] ranges, ParcelFileDescriptor destination,
                            CancellationSignal cancel, WriteResultCallback callback) {
            new Thread(() -> {
                try (InputStream in = source.open();
                     OutputStream out = new FileOutputStream(destination.getFileDescriptor())) {
                    byte[] buf = new byte[64 * 1024];
                    int r;
                    while ((r = in.read(buf)) > 0) {
                        if (cancel.isCanceled()) {
                            callback.onWriteCancelled();
                            return;
                        }
                        out.write(buf, 0, r);
                    }
                } catch (Exception e) {
                    callback.onWriteFailed("Nie udało się odczytać pliku");
                    return;
                }
                // zapisujemy cały plik; wybrane strony wycina z niego system
                callback.onWriteFinished(new PageRange[]{PageRange.ALL_PAGES});
            }, "druk-pdf").start();
        }

        @Override
        public void onFinish() {
            finished.run();
        }
    }

    /**
     * Strona z WebView z marginesami dobranymi do dokumentu – sam WebView użyłby najmniejszych
     * marginesów drukarki, więc tekst zaczynałby się przy krawędzi kartki.
     */
    static final class WebPage extends PrintDocumentAdapter {
        private final PrintDocumentAdapter web;
        private final PrintAttributes.Margins margins;
        private final Runnable finished;

        WebPage(PrintDocumentAdapter web, PrintAttributes.Margins margins, Runnable finished) {
            this.web = web;
            this.margins = margins;
            this.finished = finished;
        }

        private PrintAttributes withMargins(PrintAttributes a) {
            if (a == null || a.getMediaSize() == null || a.getResolution() == null) return a;
            PrintAttributes.Builder b = new PrintAttributes.Builder()
                    .setMediaSize(a.getMediaSize())
                    .setResolution(a.getResolution())
                    .setMinMargins(margins);
            if (a.getColorMode() != 0) b.setColorMode(a.getColorMode());
            if (a.getDuplexMode() != 0) b.setDuplexMode(a.getDuplexMode());
            return b.build();
        }

        @Override
        public void onStart() {
            web.onStart();
        }

        @Override
        public void onLayout(PrintAttributes oldAttributes, PrintAttributes newAttributes,
                             CancellationSignal cancel, LayoutResultCallback callback, Bundle extras) {
            web.onLayout(withMargins(oldAttributes), withMargins(newAttributes), cancel, callback, extras);
        }

        @Override
        public void onWrite(PageRange[] ranges, ParcelFileDescriptor destination,
                            CancellationSignal cancel, WriteResultCallback callback) {
            web.onWrite(ranges, destination, cancel, callback);
        }

        @Override
        public void onFinish() {
            web.onFinish();
            finished.run();
        }
    }
}
