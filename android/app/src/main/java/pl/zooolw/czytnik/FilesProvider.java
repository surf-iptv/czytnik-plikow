package pl.zooolw.czytnik;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;

import java.io.File;
import java.io.FileNotFoundException;
import java.util.List;

/**
 * Udostępnia innym aplikacjom (tylko do odczytu, poza miejscem na zdjęcie z aparatu) kopie plików przechowywane przez czytnik,
 * np. przy „Udostępnij” albo „Otwórz w innej aplikacji”.
 * Adres: content://pl.zooolw.czytnik.pliki/&lt;plik kopii&gt;/&lt;nazwa wyświetlana&gt;
 */
public class FilesProvider extends ContentProvider {

    static String authority(Context c) {
        return c.getPackageName() + ".pliki";
    }

    /**
     * Adresy: /k/&lt;kopia&gt;/&lt;nazwa&gt; – kopie z listy ostatnich,
     *         /t/&lt;okno&gt;/&lt;plik&gt;/&lt;nazwa&gt; – pliki wyjęte z archiwów i załączników,
     *         /f/&lt;ścieżka&gt;/&lt;nazwa&gt; – pliki z pamięci telefonu otwarte z folderu Pobrane,
     *         /s/&lt;skan&gt;/&lt;foto-….jpg&gt; – puste miejsce na zdjęcie z aparatu; jedyny adres do zapisu.
     */
    static Uri uriFor(Context c, File f, String displayName) {
        Uri.Builder b = new Uri.Builder().scheme("content").authority(authority(c));
        File parent = f.getParentFile();
        if (parent != null && parent.equals(Recents.copiesDir(c))) {
            b.appendPath("k").appendPath(f.getName());
        } else {
            b.appendPath("t").appendPath(parent == null ? "" : parent.getName()).appendPath(f.getName());
        }
        return b.appendPath(displayName == null ? f.getName() : displayName).build();
    }

    static Uri sharedUri(Context c, File f) {
        return new Uri.Builder().scheme("content").authority(authority(c))
                .appendPath("f").appendPath(f.getPath()).appendPath(f.getName()).build();
    }

    static Uri photoUri(Context c, String scan, File f) {
        return new Uri.Builder().scheme("content").authority(authority(c))
                .appendPath("s").appendPath(scan).appendPath(f.getName()).build();
    }

    private File photoFor(Uri uri) {
        List<String> seg = uri.getPathSegments();
        if (seg.size() != 3 || !"s".equals(seg.get(0))) return null;
        Scans s = Scans.restore(getContext(), seg.get(1));
        File f = s == null ? null : s.photo(seg.get(2));
        return f != null && f.isFile() ? f : null;
    }

    private static boolean safe(String s) {
        return s != null && !s.isEmpty() && !s.contains("/") && !s.contains("..");
    }

    private File fileFor(Uri uri) {
        List<String> seg = uri.getPathSegments();
        File f = null;
        if (seg.size() >= 3 && "k".equals(seg.get(0)) && safe(seg.get(1))) {
            f = new File(Recents.copiesDir(getContext()), seg.get(1));
        } else if (seg.size() >= 4 && "t".equals(seg.get(0)) && safe(seg.get(1)) && safe(seg.get(2))) {
            f = new File(new File(new File(getContext().getCacheDir(), "otwarte"), seg.get(1)), seg.get(2));
        } else if (seg.size() == 3 && "f".equals(seg.get(0))) {
            f = Folders.shared(seg.get(1));
        }
        return f != null && f.isFile() ? f : photoFor(uri);
    }

    private static String displayName(Uri uri) {
        List<String> seg = uri.getPathSegments();
        return seg.isEmpty() ? "plik" : seg.get(seg.size() - 1);
    }

    @Override
    public boolean onCreate() {
        return true;
    }

    @Override
    public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        File photo = photoFor(uri);
        if (photo != null && mode != null) return ParcelFileDescriptor.open(photo, ParcelFileDescriptor.parseMode(mode));
        if (mode == null || !mode.startsWith("r") || mode.contains("w")) throw new SecurityException("Tylko odczyt");
        File f = fileFor(uri);
        if (f == null) throw new FileNotFoundException(uri.toString());
        return ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY);
    }

    @Override
    public Cursor query(Uri uri, String[] projection, String selection, String[] selectionArgs, String sortOrder) {
        File f = fileFor(uri);
        if (f == null) return null;
        String[] cols = projection != null ? projection : new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE};
        MatrixCursor c = new MatrixCursor(cols, 1);
        Object[] row = new Object[cols.length];
        for (int i = 0; i < cols.length; i++) {
            if (OpenableColumns.DISPLAY_NAME.equals(cols[i])) row[i] = displayName(uri);
            else if (OpenableColumns.SIZE.equals(cols[i])) row[i] = f.length();
        }
        c.addRow(row);
        return c;
    }

    @Override
    public String getType(Uri uri) {
        return FileTypes.mimeFor(displayName(uri), null, null);
    }

    @Override
    public Uri insert(Uri uri, ContentValues values) {
        return null;
    }

    @Override
    public int delete(Uri uri, String selection, String[] selectionArgs) {
        return 0;
    }

    @Override
    public int update(Uri uri, ContentValues values, String selection, String[] selectionArgs) {
        return 0;
    }
}
