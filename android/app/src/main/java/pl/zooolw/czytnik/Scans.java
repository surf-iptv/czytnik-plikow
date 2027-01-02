package pl.zooolw.czytnik;

import android.annotation.TargetApi;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.ImageDecoder;
import android.graphics.Matrix;
import android.media.ExifInterface;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.DocumentsContract;
import android.provider.MediaStore;

import org.json.JSONArray;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;

/**
 * Pliki jednego skanowania: zdjęcia stron (p-….jpg), zdjęcie robione właśnie aparatem (foto-….jpg)
 * i gotowe pliki do zapisania (wynik/). Leżą w pamięci aplikacji, więc przetrwają zamknięcie
 * czytnika przez system, gdy na wierzchu jest aparat; po zapisie lub odrzuceniu są usuwane.
 */
final class Scans {

    /** A4 w 300 dpi ma 3508 pikseli – większe zdjęcie tylko zajmowałoby pamięć. */
    private static final int MAX_SIDE = 3200;
    private static final long KEEP_MS = 24L * 3600 * 1000;

    final String id;
    private final File dir;

    private Scans(File dir) {
        this.dir = dir;
        this.id = dir.getName();
    }

    static File root(Context c) {
        return new File(c.getFilesDir(), "skany");
    }

    static Scans create(Context c) throws IOException {
        File[] old = root(c).listFiles();
        long now = System.currentTimeMillis();
        if (old != null) for (File f : old) if (now - f.lastModified() > KEEP_MS) Recents.deleteTree(f);
        File d = new File(root(c), Recents.newId());
        if (!d.mkdirs()) throw new IOException("Brak miejsca");
        return new Scans(d);
    }

    /** Skanowanie sprzed zamknięcia aplikacji przez system; null, gdy już go nie ma. */
    static Scans restore(Context c, String id) {
        if (id == null || !id.matches("[0-9a-f]+")) return null;
        File d = new File(root(c), id);
        return d.isDirectory() ? new Scans(d) : null;
    }

    void delete() {
        Recents.deleteTree(dir);
    }

    /** Pusty plik, do którego zapisze zdjęcie aplikacja aparatu. */
    File newPhoto() throws IOException {
        File f = new File(dir, "foto-" + Recents.newId() + ".jpg");
        if (!f.createNewFile()) throw new IOException("Brak miejsca");
        return f;
    }

    File photo(String name) {
        return name != null && name.matches("foto-[0-9a-f]+\\.jpg") ? new File(dir, name) : null;
    }

    File page(String name) {
        return name != null && name.matches("p-[0-9]+-[0-9]+\\.jpg") ? new File(dir, name) : null;
    }

    private List<File> files(File d, String prefix) {
        List<File> out = new ArrayList<>();
        File[] all = d.listFiles();
        if (all == null) return out;
        Arrays.sort(all);
        for (File f : all) if (f.isFile() && f.getName().startsWith(prefix)) out.add(f);
        return out;
    }

    String pagesJson() {
        JSONArray a = new JSONArray();
        for (File f : files(dir, "p-")) if (f.getName().endsWith(".jpg")) a.put(f.getName());
        return a.toString();
    }

    /** Dodaje stronę: zdjęcie obrócone zgodnie z EXIF, zmniejszone i zapisane jako JPG. */
    void addPage(ContentResolver cr, Uri uri, File file, int index) throws IOException {
        Bitmap bmp = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                ? decode(file != null ? ImageDecoder.createSource(file) : ImageDecoder.createSource(cr, uri))
                : decodeOld(cr, uri, file);
        File dst = new File(dir, String.format(Locale.ROOT, "p-%d-%03d.jpg", System.currentTimeMillis(), index));
        File tmp = new File(dir, "tmp-" + dst.getName());
        try (OutputStream os = new FileOutputStream(tmp)) {
            if (!bmp.compress(Bitmap.CompressFormat.JPEG, 95, os)) throw new IOException("Błąd zapisu");
        } finally {
            bmp.recycle();
        }
        if (!tmp.renameTo(dst)) throw new IOException("Błąd zapisu");
    }

    @TargetApi(Build.VERSION_CODES.P)
    private static Bitmap decode(ImageDecoder.Source src) throws IOException {
        return ImageDecoder.decodeBitmap(src, (decoder, info, source) -> {
            decoder.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
            int w = info.getSize().getWidth(), h = info.getSize().getHeight();
            float k = (float) MAX_SIDE / Math.max(w, h);
            if (k < 1) decoder.setTargetSize(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)));
        });
    }

    /** Android 8.0–8.1: bez ImageDecoder obrót z EXIF trzeba zastosować samemu. */
    private static Bitmap decodeOld(ContentResolver cr, Uri uri, File file) throws IOException {
        BitmapFactory.Options o = new BitmapFactory.Options();
        o.inJustDecodeBounds = true;
        try (InputStream in = open(cr, uri, file)) {
            BitmapFactory.decodeStream(in, null, o);
        }
        int max = Math.max(o.outWidth, o.outHeight);
        if (max <= 0) throw new IOException("To nie jest zdjęcie");
        o.inJustDecodeBounds = false;
        o.inSampleSize = 1;
        while (max / o.inSampleSize > MAX_SIDE * 5 / 4) o.inSampleSize *= 2;
        Bitmap bmp;
        try (InputStream in = open(cr, uri, file)) {
            bmp = BitmapFactory.decodeStream(in, null, o);
        }
        if (bmp == null) throw new IOException("To nie jest zdjęcie");
        int turn = 0;
        boolean mirror = false; // odbicie w poziomie, po obrocie
        try (InputStream in = open(cr, uri, file)) {
            switch (new ExifInterface(in).getAttributeInt(ExifInterface.TAG_ORIENTATION, 1)) {
                case ExifInterface.ORIENTATION_FLIP_HORIZONTAL: mirror = true; break;
                case ExifInterface.ORIENTATION_ROTATE_180: turn = 180; break;
                case ExifInterface.ORIENTATION_FLIP_VERTICAL: turn = 180; mirror = true; break;
                case ExifInterface.ORIENTATION_TRANSPOSE: turn = 90; mirror = true; break;
                case ExifInterface.ORIENTATION_ROTATE_90: turn = 90; break;
                case ExifInterface.ORIENTATION_TRANSVERSE: turn = 270; mirror = true; break;
                case ExifInterface.ORIENTATION_ROTATE_270: turn = 270; break;
                default:
            }
        } catch (IOException ignored) {
            // PNG i podobne nie mają EXIF
        }
        if (turn == 0 && !mirror) return bmp;
        Matrix m = new Matrix();
        m.postRotate(turn);
        if (mirror) m.postScale(-1, 1);
        Bitmap r = Bitmap.createBitmap(bmp, 0, 0, bmp.getWidth(), bmp.getHeight(), m, true);
        if (r != bmp) bmp.recycle();
        return r;
    }

    private static InputStream open(ContentResolver cr, Uri uri, File file) throws IOException {
        InputStream in = file != null ? new FileInputStream(file) : cr.openInputStream(uri);
        if (in == null) throw new IOException("Brak danych");
        return in;
    }

    /* ---------- gotowe pliki ---------- */

    private File outDir() {
        return new File(dir, "wynik");
    }

    void clearResults() {
        Recents.deleteTree(outDir());
    }

    File newResult(String name) throws IOException {
        String n = name.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "-").trim();
        while (n.startsWith(".")) n = n.substring(1);
        if (n.isEmpty()) throw new IOException("Pusta nazwa");
        File d = outDir();
        if (!d.isDirectory() && !d.mkdirs()) throw new IOException("Brak miejsca");
        return new File(d, n);
    }

    List<File> results() {
        return files(outDir(), "");
    }

    static void write(ContentResolver cr, File src, Uri dst) throws IOException {
        write(cr, new FileInputStream(src), dst);
    }

    /** Przepisuje i zamyka src. */
    static void write(ContentResolver cr, InputStream src, Uri dst) throws IOException {
        try (InputStream in = src; OutputStream out = output(cr, dst)) {
            byte[] buf = new byte[64 * 1024];
            int r;
            while ((r = in.read(buf)) > 0) out.write(buf, 0, r);
        }
    }

    private static OutputStream output(ContentResolver cr, Uri dst) throws IOException {
        // „wt” obcina plik wybrany do zastąpienia; nie każdy dostawca zna ten tryb
        OutputStream os;
        try {
            os = cr.openOutputStream(dst, "wt");
        } catch (IllegalArgumentException | UnsupportedOperationException | IOException e) {
            os = cr.openOutputStream(dst);
        }
        if (os == null) throw new IOException("Brak dostępu");
        return os;
    }

    /** Android 10+: kilka obrazów trafia do galerii, do albumu „Skany” – bez żadnych uprawnień. */
    @TargetApi(Build.VERSION_CODES.Q)
    static void toGallery(ContentResolver cr, List<File> files, String mime) throws IOException {
        List<Uri> done = new ArrayList<>();
        try {
            for (File f : files) {
                ContentValues v = new ContentValues();
                v.put(MediaStore.MediaColumns.DISPLAY_NAME, f.getName());
                v.put(MediaStore.MediaColumns.MIME_TYPE, mime);
                v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/Skany");
                v.put(MediaStore.MediaColumns.IS_PENDING, 1);
                Uri u = cr.insert(MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), v);
                if (u == null) throw new IOException("Brak dostępu");
                done.add(u);
                write(cr, f, u);
            }
            for (Uri u : done) {
                ContentValues v = new ContentValues();
                v.put(MediaStore.MediaColumns.IS_PENDING, 0);
                cr.update(u, v, null, null);
            }
        } catch (IOException | RuntimeException e) {
            for (Uri u : done) {
                try {
                    cr.delete(u, null, null);
                } catch (RuntimeException ignored) {
                }
            }
            throw e instanceof IOException ? (IOException) e : new IOException(e);
        }
    }

    /** Android 8–9: kilka obrazów trafia do folderu wskazanego w systemowym oknie. */
    static void toFolder(ContentResolver cr, List<File> files, String mime, Uri tree) throws IOException {
        Uri parent = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
        for (File f : files) {
            Uri u = DocumentsContract.createDocument(cr, parent, mime, f.getName());
            if (u == null) throw new IOException("Brak dostępu");
            write(cr, f, u);
        }
    }
}
