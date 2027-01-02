package pl.zooolw.czytnik;

import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.IOException;

/**
 * Foldery przeglądane z ekranu głównego. „Pobrane” czytamy wprost z dysku (od Androida 11 systemowe okno
 * nie pozwala wskazać tego folderu, potrzebny jest dostęp do wszystkich plików), pozostałe – przez folder
 * wskazany przez użytkownika w oknie systemowym.
 */
final class Folders {

    static final String DOWNLOADS = "downloads";

    private final Context ctx;
    private final SharedPreferences prefs;

    Folders(Context c) {
        ctx = c.getApplicationContext();
        prefs = ctx.getSharedPreferences("folders", Context.MODE_PRIVATE);
    }

    /** Czy „Pobrane” czytamy wprost z dysku – na starszych Androidach folder wskazuje użytkownik. */
    static boolean direct() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.R;
    }

    static boolean allFilesAllowed() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && Environment.isExternalStorageManager();
    }

    @SuppressWarnings("deprecation") // przy dostępie do wszystkich plików ścieżka działa
    private static File downloads() {
        return Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
    }

    /** Plik z pamięci wspólnej telefonu; null dla wszystkiego poza nią, np. prywatnych danych aplikacji. */
    @SuppressWarnings("deprecation")
    static File shared(String path) {
        if (path == null || !allFilesAllowed()) return null;
        try {
            File f = new File(path).getCanonicalFile();
            String root = Environment.getExternalStorageDirectory().getCanonicalPath() + "/";
            return f.getPath().startsWith(root) ? f : null;
        } catch (IOException e) {
            return null;
        }
    }

    /* ---------- zapamiętane foldery ---------- */

    synchronized JSONArray saved() {
        try {
            return new JSONArray(prefs.getString("items", "[]"));
        } catch (JSONException e) {
            return new JSONArray();
        }
    }

    private JSONObject find(String id) {
        JSONArray a = saved();
        for (int i = 0; i < a.length(); i++) {
            JSONObject o = a.optJSONObject(i);
            if (o != null && o.optString("id").equals(id)) return o;
        }
        return null;
    }

    boolean has(String id) {
        return DOWNLOADS.equals(id) && direct() ? allFilesAllowed() : find(id) != null;
    }

    /** Zapamiętuje folder wskazany w oknie systemowym i zwraca jego identyfikator. */
    synchronized String add(Uri tree) throws JSONException {
        String doc = DocumentsContract.getTreeDocumentId(tree);
        JSONArray a = saved();
        for (int i = 0; i < a.length(); i++) {
            if (a.getJSONObject(i).optString("uri").equals(tree.toString())) return a.getJSONObject(i).getString("id");
        }
        boolean down = !direct() && (doc.equals("primary:Download") || doc.equals("downloads"));
        String name = null;
        try (Cursor c = ctx.getContentResolver().query(DocumentsContract.buildDocumentUriUsingTree(tree, doc),
                new String[]{Document.COLUMN_DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst()) name = c.getString(0);
        } catch (Exception ignored) {
        }
        if (name == null || name.isEmpty()) name = doc.substring(Math.max(doc.lastIndexOf('/'), doc.lastIndexOf(':')) + 1);
        String id = down ? DOWNLOADS : Recents.newId();
        a.put(new JSONObject().put("id", id).put("name", down ? "Pobrane" : name.isEmpty() ? "Folder" : name).put("uri", tree.toString()));
        prefs.edit().putString("items", a.toString()).apply();
        return id;
    }

    /** Usuwa folder z listy; stały dostęp zostaje, gdy korzystają z niego pliki na liście ostatnich. */
    synchronized void remove(String id, Recents recents) {
        JSONArray a = saved(), left = new JSONArray();
        for (int i = 0; i < a.length(); i++) {
            JSONObject o = a.optJSONObject(i);
            if (o == null) continue;
            if (!o.optString("id").equals(id)) {
                left.put(o);
            } else if (!recents.usesTree(o.optString("uri"))) {
                try {
                    ctx.getContentResolver().releasePersistableUriPermission(Uri.parse(o.optString("uri")), Intent.FLAG_GRANT_READ_URI_PERMISSION);
                } catch (Exception ignored) {
                }
            }
        }
        prefs.edit().putString("items", left.toString()).apply();
    }

    /* ---------- zawartość ---------- */

    /** Zawartość folderu; doc – identyfikator podfolderu, pusty = folder główny. */
    JSONArray list(String id, String doc) throws IOException, JSONException {
        JSONArray out = new JSONArray();
        if (DOWNLOADS.equals(id) && direct()) {
            File root = downloads().getCanonicalFile();
            File dir = doc.isEmpty() ? root : new File(doc).getCanonicalFile();
            if (!dir.equals(root) && !dir.getPath().startsWith(root.getPath() + "/")) throw new IOException("Spoza folderu");
            File[] files = dir.listFiles();
            if (files == null) throw new IOException("Brak dostępu");
            for (File f : files) add(out, f.getPath(), f.getName(), f.isDirectory(), f.length(), f.lastModified(), null);
            return out;
        }
        Uri tree = tree(id);
        Uri kids = DocumentsContract.buildChildDocumentsUriUsingTree(tree, doc.isEmpty() ? DocumentsContract.getTreeDocumentId(tree) : doc);
        ContentResolver cr = ctx.getContentResolver();
        try (Cursor c = cr.query(kids, new String[]{Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE,
                Document.COLUMN_SIZE, Document.COLUMN_LAST_MODIFIED}, null, null, null)) {
            if (c == null) throw new IOException("Brak dostępu");
            while (c.moveToNext()) {
                String mime = c.getString(2);
                add(out, c.getString(0), c.getString(1), Document.MIME_TYPE_DIR.equals(mime), c.isNull(3) ? -1 : c.getLong(3), c.getLong(4), mime);
            }
        } catch (RuntimeException e) { // cofnięty dostęp albo usunięty folder
            throw new IOException(e);
        }
        return out;
    }

    private static void add(JSONArray out, String doc, String name, boolean dir, long size, long time, String mime) throws JSONException {
        if (name == null || name.startsWith(".")) return;
        String type = dir ? "dir" : FileTypes.byName(name, mime);
        out.put(new JSONObject().put("id", doc).put("name", name).put("type", type == null ? "" : type).put("size", size).put("time", time));
    }

    private Uri tree(String id) throws IOException {
        JSONObject o = find(id);
        if (o == null) throw new IOException("Brak folderu");
        return Uri.parse(o.optString("uri"));
    }

    /** Adres pliku z listy; null, gdy nie ma do niego dostępu. */
    Uri fileUri(String id, String doc) {
        if (DOWNLOADS.equals(id) && direct()) {
            File f = shared(doc);
            return f == null ? null : Uri.fromFile(f);
        }
        try {
            return DocumentsContract.buildDocumentUriUsingTree(tree(id), doc);
        } catch (IOException e) {
            return null;
        }
    }
}
