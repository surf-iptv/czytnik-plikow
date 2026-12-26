package pl.zooolw.czytnik;

import java.io.BufferedOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.Charset;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.CancellationException;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;

/** Pakowanie plików do ZIP i rozpakowywanie całych archiwów – strumieniowo, bez wczytywania do pamięci. */
final class Zips {

    private Zips() {}

    /** Plik do spakowania. */
    interface Source {
        String name();
        /** Czas ostatniej zmiany albo 0, gdy nieznany. */
        long modified();
        InputStream open() throws IOException;
    }

    /** Miejsce, do którego trafia rozpakowane archiwum. */
    interface Target {
        /** Ścieżka względna z „/”, już bezpieczna. */
        OutputStream create(String path) throws IOException;
        void folder(String path) throws IOException;
    }

    /** Postęp w bajtach (pakowanie) albo w plikach (rozpakowanie); false = użytkownik przerwał. */
    interface Progress {
        boolean at(long done);
    }

    /** Nie udało się odczytać jednego z pakowanych plików. */
    static final class SourceException extends IOException {
        final String file;

        SourceException(String file, Throwable cause) {
            super(cause);
            this.file = file;
        }
    }

    /** Pakuje pliki do dst; przy błędzie lub przerwaniu niedokończony plik jest usuwany. */
    static void pack(List<? extends Source> files, File dst, Progress progress) throws IOException {
        boolean ok = false;
        Set<String> used = new HashSet<>();
        byte[] buf = new byte[64 * 1024];
        long total = 0;
        try (ZipOutputStream z = new ZipOutputStream(new BufferedOutputStream(new FileOutputStream(dst), 64 * 1024))) {
            for (Source f : files) {
                ZipEntry e = new ZipEntry(unique(fileName(f.name(), "plik"), used));
                if (f.modified() > 0) e.setTime(f.modified());
                InputStream in;
                try {
                    in = f.open();
                    if (in == null) throw new IOException("Brak danych");
                } catch (IOException | RuntimeException ex) {
                    throw new SourceException(f.name(), ex);
                }
                try (InputStream src = in) {
                    z.putNextEntry(e);
                    while (true) {
                        int r;
                        try {
                            r = src.read(buf);
                        } catch (IOException | RuntimeException ex) {
                            throw new SourceException(f.name(), ex);
                        }
                        if (r < 0) break;
                        z.write(buf, 0, r);
                        total += r;
                        if (!progress.at(total)) throw new CancellationException();
                    }
                    z.closeEntry();
                }
            }
            z.finish();
            ok = true;
        } finally {
            //noinspection ResultOfMethodCallIgnored
            if (!ok) dst.delete();
        }
    }

    /** Rozpakowuje wszystkie pliki; zwraca ich liczbę. Wpisy wychodzące poza folder są pomijane. */
    static int unpack(InputStream in, Charset cs, Target target, Progress progress) throws IOException {
        int count = 0;
        byte[] buf = new byte[64 * 1024];
        try (ZipInputStream z = new ZipInputStream(in, cs)) {
            ZipEntry e;
            while ((e = z.getNextEntry()) != null) {
                String path = safePath(e.getName());
                if (path == null || junk(path)) continue;
                if (e.isDirectory()) {
                    target.folder(path);
                    continue;
                }
                try (OutputStream os = target.create(path)) {
                    int r;
                    while ((r = z.read(buf)) >= 0) {
                        os.write(buf, 0, r);
                        if (!progress.at(count)) throw new CancellationException();
                    }
                }
                if (!progress.at(++count)) throw new CancellationException();
            }
        }
        return count;
    }

    /** Ścieżka z archiwum bez „..”, dysków i pustych członów; null, gdy wychodzi poza folder. */
    static String safePath(String name) {
        StringBuilder b = new StringBuilder();
        for (String s : name.replace('\\', '/').split("/")) {
            if (s.isEmpty() || s.equals(".")) continue;
            if (s.equals("..")) return null;
            if (b.length() > 0) b.append('/');
            b.append(fileName(s, "_"));
        }
        return b.length() == 0 ? null : b.toString();
    }

    /** Śmieci dopisywane przez macOS – ukryte też na liście plików archiwum. */
    private static boolean junk(String path) {
        String base = path.substring(path.lastIndexOf('/') + 1);
        return path.startsWith("__MACOSX/") || path.contains("/__MACOSX/") || path.equals("__MACOSX")
                || base.startsWith("._") || base.equals(".DS_Store");
    }

    /** Nazwa bez znaków niedozwolonych na Androidzie i w Windows. */
    static String fileName(String name, String fallback) {
        String n = name == null ? "" : name.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "-").trim();
        return n.isEmpty() || n.equals(".") || n.equals("..") ? fallback : n;
    }

    /** Dwa pliki o tej samej nazwie: „umowa.pdf” i „umowa (2).pdf” (Windows nie rozróżnia wielkości liter). */
    private static String unique(String name, Set<String> used) {
        int dot = name.lastIndexOf('.');
        String base = dot > 0 ? name.substring(0, dot) : name, ext = dot > 0 ? name.substring(dot) : "";
        String n = name;
        for (int i = 2; !used.add(n.toLowerCase(Locale.ROOT)); i++) n = base + " (" + i + ")" + ext;
        return n;
    }
}
