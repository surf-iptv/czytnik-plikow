package pl.zooolw.czytnik;

import java.io.BufferedOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.nio.charset.Charset;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.concurrent.CancellationException;

/**
 * Dzielenie archiwum ZIP na części pod załączniki e-mail. Zwykle każda część jest osobnym, pełnym archiwum:
 * spakowane dane plików są przepisywane bez ponownej kompresji, więc rozmiar części jest znany z góry.
 * Gdy pojedynczy plik nie mieści się w limicie, pozostaje pocięcie całej paczki na kawałki .001, .002…
 */
final class ZipSplit {

    static final int MAX_PARTS = 100;
    /** Spis treści trzymamy w pamięci; 16 MB wystarcza na 65 tysięcy plików z długimi nazwami. */
    private static final int MAX_LISTING = 16 << 20;
    private static final int LOCAL = 0x04034b50, CENTRAL = 0x02014b50, END = 0x06054b50, DESCRIPTOR = 0x08074b50;
    private static final int LOCATOR64 = 0x07064b50, END64 = 0x06064b50;
    private static final int END_SIZE = 22, END64_SIZE = 56;

    /** Wpis archiwum: gdzie leży i ile zajmie w części razem z nagłówkami. */
    private static final class Entry {
        int at, centralLen, nameLen; // miejsce wpisu w spisie treści
        long offset, packed, crc, size;
        int localLen;
        boolean descriptor;

        long cost() {
            return localLen + packed + (descriptor ? 16 : 0) + centralLen;
        }
    }

    private static final class Bin {
        final List<Entry> entries = new ArrayList<>();
        long size = END_SIZE;
    }

    private final File file;
    private final Charset names;
    private final byte[] listing;
    private final List<Entry> entries = new ArrayList<>();

    /** Czyta spis treści archiwum; IOException, gdy jest uszkodzone albo w odmianie ZIP64. */
    ZipSplit(File file, Charset names) throws IOException {
        this.file = file;
        this.names = names;
        try (RandomAccessFile r = new RandomAccessFile(file, "r")) {
            long len = r.length();
            int tail = (int) Math.min(len, END_SIZE + 65535);
            byte[] b = new byte[tail];
            r.seek(len - tail);
            r.readFully(b);
            int e = tail - END_SIZE;
            while (e >= 0 && !(i32(b, e) == END && e + END_SIZE + u16(b, e + 20) <= tail)) e--;
            if (e < 0) throw new IOException("Brak spisu treści archiwum");
            int count = u16(b, e + 10);
            long size = u32(b, e + 12), start = u32(b, e + 16), end = len - tail + e;
            if (count == 0xFFFF || size == 0xFFFFFFFFL || start == 0xFFFFFFFFL || u16(b, e + 4) != 0) throw new IOException("Nieobsługiwana odmiana ZIP");
            // przed archiwum mogą być obce dane (np. samorozpakowujące się) – wtedy adresy są przesunięte
            long shift = end - size - start;
            if (shift < 0) throw new IOException("Uszkodzony spis treści");
            if (size > MAX_LISTING) throw new IOException("Za duży spis treści");
            byte[] c = listing = new byte[(int) size];
            r.seek(end - size);
            r.readFully(c);
            byte[] h = new byte[30];
            for (int p = 0, i = 0; i < count; i++) {
                if (p + 46 > c.length || i32(c, p) != CENTRAL) throw new IOException("Uszkodzony spis treści");
                int nameLen = u16(c, p + 28), total = 46 + nameLen + u16(c, p + 30) + u16(c, p + 32);
                if (p + total > c.length) throw new IOException("Uszkodzony spis treści");
                Entry x = new Entry();
                x.at = p;
                x.centralLen = total;
                x.nameLen = nameLen;
                x.descriptor = (u16(c, p + 8) & 8) != 0;
                x.crc = u32(c, p + 16);
                x.packed = u32(c, p + 20);
                x.size = u32(c, p + 24);
                long at = u32(c, p + 42);
                if (x.packed == 0xFFFFFFFFL || x.size == 0xFFFFFFFFL || at == 0xFFFFFFFFL) throw new IOException("Nieobsługiwana odmiana ZIP");
                x.offset = at + shift;
                r.seek(x.offset);
                r.readFully(h);
                if (i32(h, 0) != LOCAL) throw new IOException("Uszkodzony nagłówek pliku");
                x.localLen = 30 + u16(h, 26) + u16(h, 28);
                if (x.offset + x.localLen + x.packed > end) throw new IOException("Archiwum jest ucięte");
                entries.add(x);
                p += total;
            }
        }
    }

    /**
     * Czy archiwum jest całe: spis treści jest na końcu i dokładnie tam, gdzie wskazuje zakończenie.
     * Działa też dla ZIP64 i bardzo długich spisów, których dzielenie nie obsługuje.
     */
    static boolean complete(File file) {
        try (RandomAccessFile r = new RandomAccessFile(file, "r")) {
            long len = r.length();
            int tail = (int) Math.min(len, END_SIZE + 65535);
            byte[] b = read(r, len - tail, tail);
            int e = tail - END_SIZE;
            while (e >= 0 && !(i32(b, e) == END && e + END_SIZE + u16(b, e + 20) <= tail)) e--;
            if (e < 0) return false;
            long size = u32(b, e + 12), start = u32(b, e + 16), end = len - tail + e;
            byte[] loc = end >= 20 ? read(r, end - 20, 20) : new byte[20];
            if (i32(loc, 0) == LOCATOR64) {
                long at = i64(loc, 8);
                if (at < 0 || at > end - 20 - END64_SIZE) return false;
                byte[] z = read(r, at, END64_SIZE);
                if (i32(z, 0) != END64) { // obce dane przed archiwum przesuwają adresy
                    at = end - 20 - END64_SIZE;
                    z = read(r, at, END64_SIZE);
                    if (i32(z, 0) != END64) return false;
                }
                size = i64(z, 40);
                start = i64(z, 48);
                end = at;
            }
            if (size < 0 || start < 0 || size > end || start > end - size) return false;
            return size == 0 || size >= 46 && i32(read(r, end - size, 4), 0) == CENTRAL;
        } catch (IOException e) {
            return false;
        }
    }

    private static byte[] read(RandomAccessFile r, long at, int n) throws IOException {
        byte[] b = new byte[n];
        r.seek(at);
        r.readFully(b);
        return b;
    }

    private static long i64(byte[] b, int p) {
        return u32(b, p) | u32(b, p + 4) << 32;
    }

    /** Pliki, które same przekraczają limit. */
    List<String> tooBig(long limit) {
        List<String> out = new ArrayList<>();
        for (Entry e : entries) {
            if (e.cost() + END_SIZE <= limit) continue;
            String name = new String(listing, e.at + 46, e.nameLen, names);
            out.add(name.substring(name.lastIndexOf('/') + 1));
        }
        return out;
    }

    /** Od największych do pierwszej części, w której jest miejsce – tak wychodzi najmniej wiadomości. */
    private List<Bin> plan(long limit) {
        List<Entry> order = new ArrayList<>(entries);
        order.sort((a, b) -> Long.compare(b.cost(), a.cost()));
        List<Bin> bins = new ArrayList<>();
        for (Entry e : order) {
            Bin to = null;
            for (Bin b : bins) {
                if (b.size + e.cost() <= limit && b.entries.size() < 0xFFFE) {
                    to = b;
                    break;
                }
            }
            if (to == null) bins.add(to = new Bin());
            to.entries.add(e);
            to.size += e.cost();
        }
        for (Bin b : bins) b.entries.sort((x, y) -> Long.compare(x.offset, y.offset));
        return bins;
    }

    int count(long limit) {
        return plan(limit).size();
    }

    /** Zapisuje części jako osobne archiwa: dir/prefix0, prefix1… Przy błędzie i przerwaniu usuwa zapisane. */
    List<File> split(long limit, File dir, String prefix, Zips.Progress progress) throws IOException {
        List<File> out = new ArrayList<>();
        boolean ok = false;
        long[] done = {0};
        try (RandomAccessFile r = new RandomAccessFile(file, "r")) {
            for (Bin b : plan(limit)) {
                File f = new File(dir, prefix + out.size());
                out.add(f);
                try (OutputStream os = new BufferedOutputStream(new FileOutputStream(f), 64 * 1024)) {
                    long at = 0, central = 0;
                    List<Long> starts = new ArrayList<>();
                    for (Entry e : b.entries) {
                        starts.add(at);
                        copy(r, e.offset, e.localLen + e.packed, os, done, progress);
                        if (e.descriptor) os.write(le(DESCRIPTOR, e.crc, e.packed, e.size));
                        at += e.localLen + e.packed + (e.descriptor ? 16 : 0);
                    }
                    for (int i = 0; i < b.entries.size(); i++) {
                        Entry e = b.entries.get(i);
                        byte[] c = Arrays.copyOfRange(listing, e.at, e.at + e.centralLen);
                        c[34] = c[35] = 0;
                        System.arraycopy(le(starts.get(i)), 0, c, 42, 4);
                        os.write(c);
                        central += c.length;
                    }
                    int n = b.entries.size();
                    os.write(le(END, 0, (long) n << 16 | n, central, at));
                    os.write(new byte[2]);
                }
            }
            ok = true;
        } finally {
            if (!ok) delete(out);
        }
        return out;
    }

    /** Tnie plik na kolejne kawałki, które trzeba potem połączyć w tej samej kolejności. */
    static List<File> cut(File file, long limit, File dir, String prefix, Zips.Progress progress) throws IOException {
        List<File> out = new ArrayList<>();
        boolean ok = false;
        long[] done = {0};
        try (RandomAccessFile r = new RandomAccessFile(file, "r")) {
            for (long at = 0; at < r.length(); at += limit) {
                File f = new File(dir, prefix + out.size());
                out.add(f);
                try (OutputStream os = new FileOutputStream(f)) {
                    copy(r, at, Math.min(limit, r.length() - at), os, done, progress);
                }
            }
            ok = true;
        } finally {
            if (!ok) delete(out);
        }
        return out;
    }

    /** Łączy kawałki .001, .002… podane we właściwej kolejności. */
    static void join(List<? extends Zips.Source> parts, File dst, Zips.Progress progress) throws IOException {
        boolean ok = false;
        long done = 0;
        byte[] buf = new byte[64 * 1024];
        try (OutputStream os = new FileOutputStream(dst)) {
            for (Zips.Source p : parts) {
                try (InputStream in = p.open()) {
                    if (in == null) throw new IOException("Brak danych");
                    int r;
                    while ((r = in.read(buf)) >= 0) {
                        os.write(buf, 0, r);
                        if (!progress.at(done += r)) throw new CancellationException();
                    }
                } catch (IOException | SecurityException e) {
                    throw new Zips.SourceException(p.name(), e);
                }
            }
            ok = true;
        } finally {
            //noinspection ResultOfMethodCallIgnored
            if (!ok) dst.delete();
        }
    }

    private static void copy(RandomAccessFile r, long from, long len, OutputStream os, long[] done, Zips.Progress progress) throws IOException {
        byte[] buf = new byte[64 * 1024];
        r.seek(from);
        while (len > 0) {
            int n = (int) Math.min(buf.length, len);
            r.readFully(buf, 0, n);
            os.write(buf, 0, n);
            len -= n;
            if (!progress.at(done[0] += n)) throw new CancellationException();
        }
    }

    private static void delete(List<File> files) {
        //noinspection ResultOfMethodCallIgnored
        for (File f : files) f.delete();
    }

    private static int u16(byte[] b, int i) {
        return (b[i] & 0xff) | (b[i + 1] & 0xff) << 8;
    }

    private static int i32(byte[] b, int i) {
        return u16(b, i) | u16(b, i + 2) << 16;
    }

    private static long u32(byte[] b, int i) {
        return i32(b, i) & 0xFFFFFFFFL;
    }

    private static byte[] le(long... values) {
        byte[] b = new byte[values.length * 4];
        for (int i = 0; i < b.length; i++) b[i] = (byte) (values[i / 4] >>> (i % 4 * 8));
        return b;
    }
}
