package pl.zooolw.czytnik;

import android.Manifest;
import android.content.pm.PackageManager;
import android.provider.Settings;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.annotation.TargetApi;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ComponentName;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.content.UriPermission;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.ImageDecoder;
import android.graphics.Insets;
import android.graphics.drawable.ColorDrawable;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.os.Parcelable;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.provider.DocumentsContract;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.BufferedOutputStream;
import java.io.ByteArrayInputStream;
import java.io.EOFException;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.UnsupportedEncodingException;
import java.net.URLEncoder;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.HashMap;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.CancellationException;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.zip.ZipEntry;
import java.util.zip.ZipException;
import java.util.zip.ZipInputStream;

/**
 * Jedyny ekran aplikacji. Interfejs (ekran startowy i przeglądarki formatów) to strony
 * z assets/web wyświetlane w WebView pod adresem https://appassets.androidplatform.net/.
 * Otwarty plik jest podawany stronie pod adresem /file/&lt;token&gt; – czytany prosto
 * z oryginału (content://) albo z kopii, bez wysyłania gdziekolwiek.
 */
public class MainActivity extends Activity {

    static final String HOST = "appassets.androidplatform.net";
    static final String BASE = "https://" + HOST + "/";
    private static final int REQ_PICK = 1, REQ_PHOTO = 2, REQ_GALLERY = 3, REQ_SAVE = 4, REQ_FOLDER = 5;
    /** Zgoda na aparat: dla podglądu na żywo na stronie skanu albo dla systemowej aplikacji Aparat. */
    private static final int REQ_CAMERA_LIVE = 6, REQ_CAMERA_APP = 7;
    private static final int REQ_PACK_ADD = 8, REQ_ZIP_SAVE = 9, REQ_UNZIP = 10;
    private static final int REQ_FOLDER_ADD = 11, REQ_ALL_FILES = 12, REQ_PARTS_SAVE = 13;
    private static final int REQ_CONV_ADD = 14, REQ_MADE_SAVE = 15, REQ_MADE_FOLDER = 16;
    private static final int MAX_CONV_FILES = 100;
    private static final int MAX_PACK_FILES = 500;
    private static final int MAX_SCAN_PAGES = 100;
    private FrameLayout contentRoot;
    private boolean darkBars;
    /** Większych plików nie kopiujemy do listy ostatnich. */
    private static final long MAX_COPY = 150L * 1024 * 1024;

    /** Aktualnie wyświetlany plik. */
    static final class Opened {
        Uri uri;
        File local;
        /** Wersja do wyświetlenia (np. zdjęcie HEIC zamienione na JPG); udostępniany jest oryginał. */
        File display;
        String viewType;
        String name, mime, type, token, recentId, source;
        long size, modified;
    }

    private WebView web;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private Recents recents;
    private volatile Opened current;
    /** Pliki „nadrzędne” – np. archiwum ZIP, z którego otwarto plik; Wstecz wraca do nich. */
    private final Deque<Opened> parents = new ArrayDeque<>();
    private boolean externalLaunch;
    private boolean inViewer;
    /** Strona ma otwarte okno lub menu, które Wstecz powinien najpierw zamknąć. */
    private boolean overlayOpen;
    /** Android 13+: Wstecz trafia do aplikacji tylko gdy jest co zamknąć (predictive back). */
    private OnBackInvokedCallback backCallback;
    private boolean backCallbackRegistered;
    private File childDir;
    private FileOutputStream childOut;
    private File childFile;
    private String childName, childSource;
    /** Tymczasowy PDF do druku (obrazy stron) – zapisywany przez stronę, usuwany po druku. */
    private volatile File printFile;
    private OutputStream printOut;
    /** Trwające skanowanie (strona scan.html); null, gdy nie skanujemy. */
    private volatile Scans scan;
    /** Zdjęcie, na które czekamy z aplikacji aparatu. */
    private String scanPhoto;
    private String scanMime = "application/pdf";
    private OutputStream scanOut;
    /** Pliki wybrane do spakowania (strona pack.html); null, gdy nie pakujemy. */
    private volatile List<PackItem> pack;
    /** Użytkownik przerwał pakowanie albo rozpakowywanie. */
    private volatile boolean zipCancelled;
    private String unzipCharset;
    /** Pliki do przekonwertowania (strona convert.html); null, gdy nie konwertujemy. */
    private volatile Conversion conv;
    /** Gotowe pliki zapisane przez stronę (wynik konwersji, tekst ze zdjęcia) – czekają na zapis albo udostępnienie. */
    private final List<Made> made = new CopyOnWriteArrayList<>();
    private OutputStream madeOut;
    /** Części podzielonej paczki pokazane na stronie parts.html. */
    private volatile Parts parts;
    private Folders folders;
    /** Miejsce przeglądania folderu (JSON strony folder.html); null, gdy nie przeglądamy. Wstecz z pliku wraca właśnie tam. */
    private volatile String folderPlace;
    /** Na wierzchu jest lista plików folderu, a nie plik z niej otwarty. */
    private boolean onFolder;
    /** Zdjęcie z podglądu na żywo, właśnie przekazywane przez stronę. */
    private File scanShot;
    /** Prośba strony skanu o aparat, czekająca na odpowiedź użytkownika. */
    private PermissionRequest cameraRequest;
    /** Android nie pokaże już pytania o aparat – zgodę można dać tylko w ustawieniach. */
    private volatile boolean cameraBlocked;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        recents = new Recents(this);
        folders = new Folders(this);
        childDir = Recents.childrenDir(this, Recents.newId());

        web = new WebView(this);
        web.setBackgroundColor(getResources().getColor(R.color.bg, getTheme()));
        setContentWithInsets(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setTextZoom(100);
        s.setSupportMultipleWindows(false);
        s.setMediaPlaybackRequiresUserGesture(true);

        web.addJavascriptInterface(new Bridge(), "App");
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new Chrome());

        // system mógł zamknąć aplikację, gdy na wierzchu był aparat – wracamy do tego samego skanu
        Scans s0 = savedInstanceState == null ? null : Scans.restore(this, savedInstanceState.getString("scan"));
        if (s0 != null) {
            scan = s0;
            scanPhoto = savedInstanceState.getString("scanPhoto");
            scanMime = savedInstanceState.getString("scanMime", scanMime);
            showScan(false, "");
        } else if (savedInstanceState != null && savedInstanceState.getParcelableArrayList("pack") != null) {
            startPack(savedInstanceState.<Uri>getParcelableArrayList("pack"));
        } else if (savedInstanceState != null && savedInstanceState.getString("folder") != null) {
            showFolder(savedInstanceState.getString("folder"));
        } else {
            handleIntent(getIntent());
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        if (folderPlace != null) out.putString("folder", folderPlace);
        List<PackItem> chosen = pack;
        if (chosen != null) {
            ArrayList<Uri> uris = new ArrayList<>();
            for (PackItem p : chosen) uris.add(p.file.uri);
            out.putParcelableArrayList("pack", uris);
        }
        Scans s = scan;
        if (s == null) return;
        out.putString("scan", s.id);
        out.putString("scanPhoto", scanPhoto);
        out.putString("scanMime", scanMime);
    }

    /**
     * Od Androida 15 (targetSdk 35+) aplikacja rysuje się pod paskiem stanu i nawigacji.
     * Odsuwamy WebView o paski systemowe, wycięcie aparatu i klawiaturę; tło kontenera ma
     * kolor górnego paska aplikacji, więc wygląd zostaje taki jak dotąd.
     */
    private void setContentWithInsets(WebView view) {
        FrameLayout root = new FrameLayout(this);
        contentRoot = root;
        root.setBackgroundColor(getResources().getColor(R.color.bar, getTheme()));
        root.addView(view, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        setContentView(root);
        darkBars = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM) {
            root.setOnApplyWindowInsetsListener((v, insets) -> {
                Insets i = insets.getInsets(WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                v.setPadding(i.left, i.top, i.right, i.bottom);
                return WindowInsets.CONSUMED;
            });
        }
    }

    /**
     * Przełączenie motywu jasny/ciemny przy otwartej aplikacji nie tworzy aktywności od nowa
     * (configChanges="uiMode"), więc kolory pasków systemowych trzeba zmienić samemu – tak jak w themes.xml.
     */
    @Override
    public void onConfigurationChanged(Configuration config) {
        super.onConfigurationChanged(config);
        boolean dark = (config.uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        if (dark == darkBars) return;
        applyBars(dark);
    }

    @SuppressWarnings("deprecation") // zamienniki są dopiero od Androida 11
    private void applyBars(boolean dark) {
        darkBars = dark;
        int bar = getColor(R.color.bar);
        boolean lightNav = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1;
        getWindow().setBackgroundDrawable(new ColorDrawable(getColor(R.color.bg)));
        getWindow().setStatusBarColor(bar);
        getWindow().setNavigationBarColor(lightNav ? bar : getColor(R.color.nav));
        int light = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | (lightNav ? View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR : 0);
        View decor = getWindow().getDecorView();
        int flags = decor.getSystemUiVisibility();
        decor.setSystemUiVisibility(dark ? flags & ~light : flags | light);
        if (contentRoot != null) contentRoot.setBackgroundColor(bar);
        if (web != null) web.setBackgroundColor(getColor(R.color.bg));
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (onFolder) js("window.onFolderResume && onFolderResume()");
    }

    @Override
    protected void onDestroy() {
        if (backCallbackRegistered && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback(backCallback);
            backCallbackRegistered = false;
        }
        io.shutdownNow();
        if (isFinishing()) endScan();
        Recents.deleteTree(childDir);
        if (web != null) {
            web.removeJavascriptInterface("App");
            web.destroy();
        }
        super.onDestroy();
    }

    /* ------------------------------------------------------------------ */
    /* Otwieranie plików                                                   */
    /* ------------------------------------------------------------------ */

    private void handleIntent(Intent intent) {
        folderPlace = null;
        Uri uri = null;
        String action = intent == null ? null : intent.getAction();
        if (Intent.ACTION_VIEW.equals(action)) {
            uri = intent.getData();
        } else if (Intent.ACTION_SEND.equals(action)) {
            Parcelable p = intent.getParcelableExtra(Intent.EXTRA_STREAM);
            if (p instanceof Uri) uri = (Uri) p;
            else if (intent.getClipData() != null && intent.getClipData().getItemCount() > 0) {
                uri = intent.getClipData().getItemAt(0).getUri();
            }
        } else if (Intent.ACTION_SEND_MULTIPLE.equals(action)) {
            List<Uri> uris = new ArrayList<>();
            List<Parcelable> all = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
            if (all != null) for (Parcelable p : all) if (p instanceof Uri) uris.add((Uri) p);
            if (uris.isEmpty()) uris = urisOf(intent);
            if (!uris.isEmpty()) {
                externalLaunch = true;
                startPack(uris);
                return;
            }
        }
        if (uri != null) {
            externalLaunch = true;
            showOpening();
            openUri(uri, intent.getType(), false);
        } else {
            loadHome();
        }
    }

    private void showOpening() {
        setInViewer(false);
        web.loadUrl(BASE + "web/index.html?opening=");
    }

    private void loadHome() {
        setInViewer(false);
        folderPlace = null;
        web.getSettings().setMediaPlaybackRequiresUserGesture(true);
        current = null;
        parents.clear();
        endScan();
        web.loadUrl(BASE + "web/index.html");
    }

    /** Każde przejście do innej strony zeruje też nakładki – nowa strona zaczyna bez okien. */
    private void setInViewer(boolean viewer) {
        zipCancelled = true; // przejście do innej strony przerywa pakowanie i rozpakowywanie
        pack = null;
        conv = null;
        onFolder = false;
        inViewer = viewer;
        overlayOpen = false;
        updateBackInterception();
    }

    private void pickFile() {
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.setType("*/*");
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        try {
            startActivityForResult(i, REQ_PICK);
        } catch (ActivityNotFoundException e) {
            toast("Brak aplikacji do wyboru plików");
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_PACK_ADD || requestCode == REQ_ZIP_SAVE || requestCode == REQ_UNZIP
                || requestCode == REQ_PARTS_SAVE) {
            zipResult(requestCode, resultCode == RESULT_OK, data);
            return;
        }
        if (requestCode == REQ_CONV_ADD || requestCode == REQ_MADE_SAVE || requestCode == REQ_MADE_FOLDER) {
            if (resultCode == RESULT_OK && data != null) convertResult(requestCode, data);
            return;
        }
        if (requestCode == REQ_FOLDER_ADD || requestCode == REQ_ALL_FILES) {
            folderResult(requestCode, resultCode == RESULT_OK, data);
            return;
        }
        if (requestCode != REQ_PICK) {
            scanResult(requestCode, resultCode == RESULT_OK, data);
            return;
        }
        if (requestCode != REQ_PICK || resultCode != RESULT_OK || data == null || data.getData() == null) return;
        Uri uri = data.getData();
        boolean persisted = false;
        try {
            getContentResolver().takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
            persisted = true;
        } catch (SecurityException ignored) {
            // dostawca nie pozwala na stały dostęp – zrobimy kopię
        }
        externalLaunch = false;
        web.evaluateJavascript("window.showOpening && showOpening('')", null);
        openUri(uri, data.getType(), persisted);
    }

    private void openUri(Uri uri, String mimeHint, boolean persisted) {
        io.execute(() -> {
            Opened o = new Opened();
            o.uri = uri;
            o.source = sourceName(uri);
            queryMeta(o);
            if (FileTypes.isZipPart(o.name)) { // kawałka paczki nie da się obejrzeć – prowadzimy do połączenia części
                Uri part = outside(uri);
                main.post(() -> startPack(Collections.singletonList(part == null ? uri : part)));
                return;
            }
            String mime = null;
            try {
                mime = getContentResolver().getType(uri);
            } catch (Exception ignored) {
            }
            if (mime == null || mime.isEmpty() || mime.equals("application/octet-stream")) {
                if (mimeHint != null && !mimeHint.contains("*")) mime = mimeHint;
            }
            o.mime = mime;
            try (InputStream in = getContentResolver().openInputStream(uri)) {
                if (in == null) throw new IOException("Brak danych");
                o.type = FileTypes.detect(in, o.name, mime);
            } catch (SecurityException | IOException e) {
                main.post(() -> {
                    toast("Nie można odczytać pliku – brak dostępu albo plik został usunięty.");
                    if (externalLaunch) finish(); else leaveFile();
                });
                return;
            }
            o.mime = FileTypes.mimeFor(o.name, o.type, o.mime);
            o.token = Recents.newId();
            prepareDisplay(o);
            current = o;
            main.post(() -> showViewer(o));
            remember(o, persisted);
        });
    }

    private void openRecent(String id) {
        Recents.Item it = recents.get(id);
        if (it == null) return;
        externalLaunch = false;
        if (it.local != null) {
            File f = new File(Recents.copiesDir(this), it.local);
            if (!f.isFile()) {
                recents.remove(id);
                toast("Kopia pliku nie jest już dostępna. Otwórz plik ponownie.");
                refreshHome();
                return;
            }
            Opened o = new Opened();
            o.local = f;
            o.name = it.name;
            o.size = f.length();
            o.type = it.type;
            o.mime = FileTypes.mimeFor(it.name, it.type, it.mime);
            o.token = Recents.newId();
            o.recentId = it.id;
            o.source = "Kopia zapisana w aplikacji";
            o.modified = f.lastModified();
            it.time = System.currentTimeMillis();
            recents.put(it);
            io.execute(() -> {
                prepareDisplay(o);
                current = o;
                main.post(() -> showViewer(o));
            });
            return;
        }
        if (it.uri != null) {
            Uri u = Uri.parse(it.uri);
            io.execute(() -> {
                boolean ok;
                try (InputStream in = getContentResolver().openInputStream(u)) {
                    ok = in != null;
                } catch (Exception e) {
                    ok = false;
                }
                if (!ok) {
                    recents.remove(id);
                    main.post(() -> {
                        toast("Plik jest niedostępny – mógł zostać przeniesiony lub usunięty.");
                        refreshHome();
                    });
                    return;
                }
                main.post(() -> web.evaluateJavascript("window.showOpening && showOpening(" + JSONObject.quote(it.name) + ")", null));
                openUri(u, it.mime, true);
            });
        }
    }

    /** Zapis na liście ostatnich (w tle). Pliki bez stałego dostępu są kopiowane. */
    private void remember(Opened o, boolean persisted) {
        try {
            Recents.Item it = null;
            if (persisted || hasPersisted(o.uri)) {
                it = recents.findByUri(o.uri.toString());
                if (it == null) {
                    it = new Recents.Item();
                    it.id = Recents.newId();
                }
                if (it.local != null) {
                    //noinspection ResultOfMethodCallIgnored
                    new File(Recents.copiesDir(this), it.local).delete();
                    it.local = null;
                }
                it.uri = o.uri.toString();
            } else {
                it = recents.findCopy(o.name, o.size);
                File copy = it != null ? new File(Recents.copiesDir(this), it.local) : null;
                if (it == null || !copy.isFile()) {
                    if (o.size > MAX_COPY) return;
                    if (it == null) {
                        it = new Recents.Item();
                        it.id = Recents.newId();
                    }
                    copy = new File(Recents.copiesDir(this), it.id + ".bin");
                    if (!copyTo(o.uri, copy)) return;
                    it.local = copy.getName();
                    if (o.size <= 0) o.size = copy.length();
                }
                it.uri = null;
                o.local = copy;
            }
            it.name = o.name;
            it.size = o.size;
            it.type = o.type;
            it.mime = o.mime;
            it.time = System.currentTimeMillis();
            recents.put(it);
            o.recentId = it.id;
        } catch (Exception ignored) {
            // lista ostatnich to tylko wygoda – błąd nie przeszkadza w oglądaniu
        }
    }

    private boolean hasPersisted(Uri uri) {
        if ("file".equals(uri.getScheme())) return Folders.shared(uri.getPath()) != null;
        if (DocumentsContract.isTreeUri(uri)) { // plik z folderu wskazanego przez użytkownika
            uri = DocumentsContract.buildTreeDocumentUri(uri.getAuthority(), DocumentsContract.getTreeDocumentId(uri));
        }
        for (UriPermission p : getContentResolver().getPersistedUriPermissions()) {
            if (p.getUri().equals(uri) && p.isReadPermission()) return true;
        }
        return false;
    }

    private boolean copyTo(Uri uri, File dst) {
        File tmp = new File(dst.getPath() + ".tmp");
        try (InputStream in = getContentResolver().openInputStream(uri);
             OutputStream out = new FileOutputStream(tmp)) {
            if (in == null) return false;
            byte[] buf = new byte[64 * 1024];
            long total = 0;
            int r;
            while ((r = in.read(buf)) > 0) {
                out.write(buf, 0, r);
                total += r;
                if (total > MAX_COPY) throw new IOException("za duży");
            }
        } catch (Exception e) {
            //noinspection ResultOfMethodCallIgnored
            tmp.delete();
            return false;
        }
        return tmp.renameTo(dst);
    }

    private void queryMeta(Opened o) {
        o.name = null;
        o.size = -1;
        File shared = "file".equals(o.uri.getScheme()) ? Folders.shared(o.uri.getPath()) : null;
        if (shared != null) {
            o.name = shared.getName();
            o.size = shared.length();
            o.modified = shared.lastModified();
            return;
        }
        try (Cursor c = getContentResolver().query(o.uri, null, null, null, null)) {
            if (c != null && c.moveToFirst()) {
                int n = c.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                int s = c.getColumnIndex(OpenableColumns.SIZE);
                int m = c.getColumnIndex(DocumentsContract.Document.COLUMN_LAST_MODIFIED);
                if (n >= 0 && !c.isNull(n)) o.name = c.getString(n);
                if (s >= 0 && !c.isNull(s)) o.size = c.getLong(s);
                if (m >= 0 && !c.isNull(m)) o.modified = c.getLong(m);
            }
        } catch (Exception ignored) {
        }
        if (o.name == null || o.name.trim().isEmpty()) {
            String last = o.uri.getLastPathSegment();
            o.name = last == null ? "plik" : last.substring(last.lastIndexOf('/') + 1);
        }
    }

    private static String sourceName(Uri uri) {
        if ("file".equals(uri.getScheme())) return "Pamięć urządzenia";
        String a = uri.getAuthority();
        if (a == null) return null;
        if (a.equals("com.android.externalstorage.documents")) return "Pamięć urządzenia";
        if (a.equals("com.android.providers.downloads.documents") || a.equals("downloads")) return "Pobrane";
        if (a.startsWith("com.google.android.apps.docs")) return "Dysk Google";
        if (a.startsWith("com.google.android.gm") || a.startsWith("gmail")) return "Gmail";
        if (a.equals("media") || a.startsWith("com.android.providers.media")) return "Multimedia";
        if (a.contains("whatsapp")) return "WhatsApp";
        if (a.contains("onedrive") || a.contains("skydrive")) return "OneDrive";
        return a;
    }

    /** Przygotowanie pliku do pokazania (w tle): zdjęcia HEIC/HEIF zamieniane na JPG. */
    private void prepareDisplay(Opened o) {
        if (!"heic".equals(o.type)) return;
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) {
            o.viewType = "heic";
            return;
        }
        try {
            ImageDecoder.Source src = o.local != null && o.local.isFile()
                    ? ImageDecoder.createSource(o.local)
                    : ImageDecoder.createSource(getContentResolver(), o.uri);
            Bitmap bmp = ImageDecoder.decodeBitmap(src, (decoder, info, source) -> {
                decoder.setAllocator(ImageDecoder.ALLOCATOR_SOFTWARE);
                int max = Math.max(info.getSize().getWidth(), info.getSize().getHeight());
                if (max > 4096) decoder.setTargetSampleSize((int) Math.ceil(max / 4096.0));
            });
            File out = new File(childDir, Recents.newId() + ".jpg");
            try (OutputStream os = new FileOutputStream(out)) {
                bmp.compress(Bitmap.CompressFormat.JPEG, 90, os);
            }
            bmp.recycle();
            o.display = out;
            o.viewType = "image";
        } catch (Exception | OutOfMemoryError e) {
            o.viewType = "heic";
        }
    }

    private void showViewer(Opened o) {
        String page;
        String extra = "";
        String t = o.viewType != null ? o.viewType : o.type;
        switch (t) {
            case "pdf": page = "pdf.html"; break;
            case "docx": page = "docx.html"; break;
            case "odt": page = "odt.html"; break;
            case "sheet": case "csv": page = "sheet.html"; break;
            case "text": page = "text.html"; break;
            case "xml": page = "xml.html"; break;
            case "ath": page = "ath.html"; break;
            case "zip": page = "zip.html"; break;
            case "eml": case "msg": page = "eml.html"; break;
            case "md": case "html": page = "md.html"; break;
            case "epub": page = "epub.html"; break;
            case "rtf": page = "rtf.html"; break;
            case "pptx": case "odp": case "ppt": page = "slides.html"; break;
            case "image": page = "image.html"; break;
            case "dxf": case "dwg": page = "dxf.html"; break;
            default:
                page = "unsupported.html";
                extra = "&reason=" + enc(o.type);
        }
        String url = BASE + "web/" + page
                + "?src=" + enc("/file/" + o.token)
                + "&name=" + enc(o.name)
                + "&type=" + enc(t)
                + "&size=" + Math.max(0, o.size)
                + extra;
        setInViewer(true);
        web.loadUrl(url);
    }

    private void refreshHome() {
        if (!inViewer) web.evaluateJavascript("window.onRecentsChanged && onRecentsChanged()", null);
    }

    /* ------------------------------------------------------------------ */
    /* Skanowanie dokumentów (scan.html)                                   */
    /* ------------------------------------------------------------------ */

    /**
     * text – od razu z odczytaniem tekstu; from – otwarty obraz jako pierwsza strona (Wstecz wraca do niego).
     */
    private void startScan(boolean text, Opened from) {
        try {
            endScan();
            scan = Scans.create(this);
        } catch (IOException e) {
            toast("Nie udało się rozpocząć skanowania – brak miejsca w pamięci");
            return;
        }
        if (from == null) {
            externalLaunch = false;
            parents.clear();
            showScan(!text, text ? "&text=1" : "");
            return;
        }
        parents.push(from);
        showScan(false, "&text=2");
        Scans s = scan;
        io.execute(() -> {
            try {
                File shown = from.display != null ? from.display : from.local;
                s.addPage(getContentResolver(), from.uri, shown != null && shown.isFile() ? shown : null, 0);
            } catch (Exception | OutOfMemoryError e) {
                toast("Nie udało się wczytać zdjęcia");
            }
            js("window.onScanReady && onScanReady()");
        });
    }

    private void showScan(boolean camera, String extra) {
        current = null;
        setInViewer(true);
        web.getSettings().setMediaPlaybackRequiresUserGesture(false); // podgląd z aparatu rusza sam
        web.loadUrl(BASE + "web/scan.html?name=" + enc("Skan") + (camera ? "&start=1" : "") + extra);
    }

    private void endScan() {
        Scans s = scan;
        scan = null;
        scanPhoto = null;
        if (s != null) s.delete();
    }

    private boolean cameraAllowed() {
        return checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED;
    }

    /** Aparat dostaje tylko nasza strona skanu, tylko obraz i tylko w trakcie skanowania. */
    private final class Chrome extends WebChromeClient {
        @Override
        public void onPermissionRequest(PermissionRequest request) {
            String[] what = request.getResources();
            boolean ours = scan != null && HOST.equals(request.getOrigin().getHost())
                    && what.length == 1 && PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(what[0]);
            if (!ours) {
                request.deny();
            } else if (cameraAllowed()) {
                request.grant(what);
            } else {
                if (cameraRequest != null) cameraRequest.deny();
                cameraRequest = request;
                requestPermissions(new String[]{Manifest.permission.CAMERA}, REQ_CAMERA_LIVE);
            }
        }

        @Override
        public void onPermissionRequestCanceled(PermissionRequest request) {
            if (request == cameraRequest) cameraRequest = null;
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(requestCode, permissions, results);
        if (requestCode != REQ_CAMERA_LIVE && requestCode != REQ_CAMERA_APP) return;
        boolean ok = cameraAllowed();
        cameraBlocked = !ok && results.length > 0 && !shouldShowRequestPermissionRationale(Manifest.permission.CAMERA);
        if (requestCode == REQ_CAMERA_LIVE) {
            PermissionRequest r = cameraRequest;
            cameraRequest = null;
            if (r == null) return;
            if (ok && scan != null) r.grant(r.getResources());
            else r.deny();
        } else if (ok) {
            takePhoto();
        } else {
            toast("Bez zgody na aparat możesz dodać zdjęcia z telefonu");
        }
    }

    private void openAppSettings() {
        try {
            startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", getPackageName(), null)));
        } catch (ActivityNotFoundException e) {
            toast("Zgodę na aparat włączysz w ustawieniach telefonu, w sekcji Aplikacje");
        }
    }

    /**
     * Zdjęcie systemową aplikacją Aparat. Skoro CAMERA jest w manifeście, Android wymaga tej zgody
     * także tutaj – bez niej uruchomienie Aparatu kończy się SecurityException.
     */
    private void takePhoto() {
        Scans s = scan;
        if (s == null) return;
        if (!cameraAllowed()) {
            requestPermissions(new String[]{Manifest.permission.CAMERA}, REQ_CAMERA_APP);
            return;
        }
        try {
            deleteQuietly(s.photo(scanPhoto));
            File f = s.newPhoto();
            scanPhoto = f.getName();
            Uri u = FilesProvider.photoUri(this, s.id, f);
            Intent i = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
            i.putExtra(MediaStore.EXTRA_OUTPUT, u);
            i.setClipData(ClipData.newRawUri("", u));
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            startActivityForResult(i, REQ_PHOTO);
        } catch (ActivityNotFoundException e) {
            toast("Brak aplikacji aparatu – możesz dodać zdjęcia z telefonu");
        } catch (IOException | SecurityException e) {
            toast("Nie udało się uruchomić aparatu");
        }
    }

    private void pickPhotos() {
        Intent i = new Intent(Intent.ACTION_GET_CONTENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.setType("image/*");
        i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        startScanActivity(i, REQ_GALLERY);
    }

    private void startScanActivity(Intent i, int request) {
        try {
            startActivityForResult(i, request);
        } catch (ActivityNotFoundException e) {
            toast("Brak aplikacji do wyboru plików");
        }
    }

    private void scanResult(int request, boolean ok, Intent data) {
        Scans s = scan;
        if (s == null) return;
        if (request == REQ_PHOTO) {
            File f = s.photo(scanPhoto);
            scanPhoto = null;
            if (f == null) return;
            // niektóre aparaty zwracają „anulowano” mimo zapisanego zdjęcia i odwrotnie – liczy się plik
            if (f.length() == 0) deleteQuietly(f);
            else addScanPages(s, null, f);
        } else if (request == REQ_GALLERY && ok && data != null) {
            List<Uri> uris = urisOf(data);
            if (!uris.isEmpty()) addScanPages(s, uris, null);
        } else if (request == REQ_SAVE && ok && data != null && data.getData() != null) {
            saveScanFile(s, data.getData());
        } else if (request == REQ_FOLDER && ok && data != null && data.getData() != null) {
            saveScanImages(s, data.getData());
        }
    }

    private void addScanPages(Scans s, List<Uri> uris, File photo) {
        js("window.onScanBusy && onScanBusy()");
        io.execute(() -> {
            int failed = 0, n = photo != null ? 1 : Math.min(uris.size(), MAX_SCAN_PAGES);
            for (int i = 0; i < n; i++) {
                try {
                    s.addPage(getContentResolver(), photo != null ? null : uris.get(i), photo, i);
                } catch (Exception | OutOfMemoryError e) {
                    failed++;
                }
            }
            deleteQuietly(photo);
            if (failed > 0) toast(failed == 1 ? "Nie udało się wczytać zdjęcia" : "Nie udało się wczytać zdjęć: " + failed);
            js("window.onScanChanged && onScanChanged(" + (photo != null) + ")");
        });
    }

    /** Pliki przygotowała strona; jeden zapisujemy tam, gdzie wskaże użytkownik, kilka obrazów – razem. */
    private void saveScan(String mime) {
        Scans s = scan;
        if (s == null) return;
        List<File> files = s.results();
        if (files.isEmpty()) return;
        scanMime = mime;
        if (files.size() == 1) {
            Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
            i.addCategory(Intent.CATEGORY_OPENABLE);
            i.setType(mime);
            i.putExtra(Intent.EXTRA_TITLE, files.get(0).getName());
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                    | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
            startScanActivity(i, REQ_SAVE);
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            saveScanImages(s, null);
        } else {
            startScanActivity(new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE), REQ_FOLDER);
        }
    }

    private void saveScanFile(Scans s, Uri uri) {
        String mime = scanMime;
        js("window.onScanBusy && onScanBusy()");
        io.execute(() -> {
            try {
                Scans.write(getContentResolver(), s.results().get(0), uri);
            } catch (Exception e) {
                scanSaveFailed();
                return;
            }
            boolean persisted = false;
            try {
                getContentResolver().takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
                persisted = true;
            } catch (SecurityException ignored) {
                // dostawca nie daje stałego dostępu – lista ostatnich zapamięta kopię
            }
            boolean keep = persisted;
            main.post(() -> {
                endScan();
                openUri(uri, mime, keep);
            });
        });
    }

    private void saveScanImages(Scans s, Uri folder) {
        String mime = scanMime;
        js("window.onScanBusy && onScanBusy()");
        io.execute(() -> {
            try {
                List<File> files = s.results();
                if (folder == null) Scans.toGallery(getContentResolver(), files, mime);
                else Scans.toFolder(getContentResolver(), files, mime, folder);
                js("window.onScanSaved && onScanSaved(" + files.size() + ", " + (folder == null) + ")");
            } catch (Exception e) {
                scanSaveFailed();
            }
        });
    }

    private void scanSaveFailed() {
        toast("Nie udało się zapisać pliku. Sprawdź wolne miejsce albo wybierz inne miejsce zapisu.");
        js("window.onScanChanged && onScanChanged(false)");
    }

    private void js(String code) {
        main.post(() -> {
            if (!isDestroyed()) web.evaluateJavascript(code, null);
        });
    }

    /* ------------------------------------------------------------------ */
    /* Wstecz, udostępnianie, otwieranie w innej aplikacji                 */
    /* ------------------------------------------------------------------ */

    /**
     * Android 13+ (android:enableOnBackInvokedCallback="true", a od targetSdk 36 zawsze):
     * onBackPressed() nie jest wywoływane. Wstecz przejmujemy tylko wtedy, gdy jest co
     * zamknąć – podgląd pliku albo okno/menu na stronie. Na ekranie startowym Wstecz
     * obsługuje system (z animacją powrotu do ekranu głównego).
     */
    private void updateBackInterception() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return; // starsze: onBackPressed()
        boolean intercept = inViewer || overlayOpen;
        OnBackInvokedDispatcher dispatcher = getOnBackInvokedDispatcher();
        if (intercept && !backCallbackRegistered) {
            if (backCallback == null) backCallback = this::dispatchBack;
            dispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, backCallback);
            backCallbackRegistered = true;
        } else if (!intercept && backCallbackRegistered) {
            dispatcher.unregisterOnBackInvokedCallback(backCallback);
            backCallbackRegistered = false;
        }
    }

    /** Najpierw strona (zamyka okno, menu, wyszukiwanie), potem nawigacja między plikami. */
    private void dispatchBack() {
        web.evaluateJavascript("window.handleBack ? String(window.handleBack()) : 'false'", v -> {
            if (v != null && v.contains("true")) return;
            navigateBack();
        });
    }

    /** Android 8–12 (i 13+, gdyby callback nie był włączony). */
    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        dispatchBack();
    }

    private void navigateBack() {
        if (inViewer && !parents.isEmpty()) {
            current = parents.pop();
            showViewer(current);
            return;
        }
        if (inViewer && !externalLaunch) leaveFile();
        else finish();
    }

    /** Po zamknięciu pliku otwartego z folderu wracamy do folderu, w innym wypadku na ekran główny. */
    private void leaveFile() {
        if (folderPlace != null && !onFolder) showFolder(folderPlace);
        else loadHome();
    }

    /* ------------------------------------------------------------------ */
    /* Przeglądanie folderów (folder.html)                                 */
    /* ------------------------------------------------------------------ */

    private void showFolder(String place) {
        endScan();
        current = null;
        parents.clear();
        externalLaunch = false;
        setInViewer(true);
        folderPlace = place;
        onFolder = true;
        web.loadUrl(BASE + "web/folder.html");
    }

    private void openFolder(String id, String name) {
        try {
            showFolder(new JSONObject().put("root", id).put("name", name).toString());
        } catch (JSONException ignored) {
        }
    }

    private void pickFolder(boolean downloads) {
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        if (downloads) {
            i.putExtra(DocumentsContract.EXTRA_INITIAL_URI,
                    DocumentsContract.buildDocumentUri("com.android.externalstorage.documents", "primary:Download"));
        }
        startScanActivity(i, REQ_FOLDER_ADD);
    }

    /** Ekran ustawień Androida z przełącznikiem dostępu do wszystkich plików. */
    private void askAllFiles() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return;
        try {
            startActivityForResult(new Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION,
                    Uri.fromParts("package", getPackageName(), null)), REQ_ALL_FILES);
        } catch (ActivityNotFoundException e) {
            startScanActivity(new Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION), REQ_ALL_FILES);
        }
    }

    private void folderResult(int request, boolean ok, Intent data) {
        if (request == REQ_ALL_FILES) { // ten ekran nie zwraca wyniku – sprawdzamy sami
            if (Folders.allFilesAllowed()) openFolder(Folders.DOWNLOADS, "Pobrane");
            else toast("Bez tej zgody Android nie pokaże folderu Pobrane");
            return;
        }
        Uri tree = data == null ? null : data.getData();
        if (!ok || tree == null) return;
        try {
            getContentResolver().takePersistableUriPermission(tree, Intent.FLAG_GRANT_READ_URI_PERMISSION);
            String id = folders.add(tree);
            JSONArray a = folders.saved();
            for (int i = 0; i < a.length(); i++) {
                JSONObject o = a.getJSONObject(i);
                if (o.getString("id").equals(id)) openFolder(id, o.getString("name"));
            }
        } catch (SecurityException | JSONException e) {
            toast("Nie udało się dodać tego folderu");
        }
    }

    /** Adres do przekazania innym aplikacjom: ścieżek z dysku system nie pozwala wysyłać wprost. */
    private Uri outside(Uri u) {
        if (u == null || !"file".equals(u.getScheme())) return u;
        File f = Folders.shared(u.getPath());
        return f == null || !f.isFile() ? null : FilesProvider.sharedUri(this, f);
    }

    /* ------------------------------------------------------------------ */
    /* Pliki podrzędne: zawartość archiwów ZIP i załączniki e-maili         */
    /* ------------------------------------------------------------------ */

    /** Otwiera plik wyjęty z innego pliku; Wstecz wraca do pliku nadrzędnego. */
    private void openChild(File f, String name, String source) {
        io.execute(() -> {
            Opened o = new Opened();
            o.local = f;
            o.name = name;
            o.size = f.length();
            o.modified = f.lastModified();
            o.source = source;
            try (InputStream in = new FileInputStream(f)) {
                o.type = FileTypes.detect(in, name, null);
            } catch (IOException e) {
                toast("Nie udało się otworzyć pliku");
                return;
            }
            o.mime = FileTypes.mimeFor(name, o.type, null);
            o.token = Recents.newId();
            prepareDisplay(o);
            main.post(() -> {
                Opened parent = current;
                if (parent != null) parents.push(parent);
                current = o;
                showViewer(o);
            });
        });
    }

    /* ---------- pakowanie do ZIP (pack.html) i rozpakowanie całego archiwum ---------- */

    private final class PackItem implements Zips.Source {
        final String id = Recents.newId();
        final Opened file = new Opened();

        PackItem(Uri uri) {
            file.uri = uri;
            queryMeta(file);
        }

        @Override
        public String name() {
            return file.name;
        }

        @Override
        public long modified() {
            return file.modified;
        }

        @Override
        public InputStream open() throws IOException {
            return getContentResolver().openInputStream(file.uri);
        }
    }

    private static List<Uri> urisOf(Intent data) {
        List<Uri> uris = new ArrayList<>();
        ClipData c = data.getClipData();
        if (c != null) {
            for (int i = 0; i < c.getItemCount(); i++) if (c.getItemAt(i).getUri() != null) uris.add(c.getItemAt(i).getUri());
        } else if (data.getData() != null) {
            uris.add(data.getData());
        }
        return uris;
    }

    private void startPack(List<Uri> uris) {
        current = null;
        parents.clear();
        setInViewer(true);
        pack = new CopyOnWriteArrayList<>();
        web.loadUrl(BASE + "web/pack.html?name=" + enc("Nowa paczka ZIP") + (uris.isEmpty() ? "&start=1" : ""));
        addToPack(uris);
    }

    private void addToPack(List<Uri> uris) {
        List<PackItem> list = pack;
        if (list == null || uris.isEmpty()) return;
        js("window.onPackBusy && onPackBusy()");
        io.execute(() -> {
            for (Uri u : uris) {
                boolean known = !"content".equals(u.getScheme());
                for (PackItem p : list) known |= p.file.uri.equals(u);
                if (known) continue;
                if (list.size() >= MAX_PACK_FILES) {
                    toast("W jednej paczce może być najwyżej " + MAX_PACK_FILES + " plików");
                    break;
                }
                list.add(new PackItem(u));
            }
            js("window.onPackChanged && onPackChanged()");
        });
    }

    private void packAdd() {
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.setType("*/*");
        i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        startScanActivity(i, REQ_PACK_ADD);
    }

    private void zipResult(int request, boolean ok, Intent data) {
        if (!ok || data == null) return;
        if (request == REQ_PACK_ADD) {
            addToPack(urisOf(data));
            return;
        }
        Uri u = data.getData();
        Opened o = current;
        if (u == null) return;
        if (request == REQ_PARTS_SAVE) {
            saveParts(u);
            return;
        }
        if (o == null) {
            toast("Otwórz paczkę jeszcze raz i spróbuj ponownie");
        } else if (request == REQ_ZIP_SAVE) {
            saveCopy(o, u);
        } else {
            unpack(o, u);
        }
    }

    private interface PackWriter {
        void write(File dst, Zips.Progress progress) throws IOException;
    }

    private void makePack(String name, boolean share) {
        List<PackItem> list = pack;
        if (list == null || list.isEmpty()) return;
        writePack(list, Zips.fileName(name, "Paczka") + ".zip", share, (dst, progress) -> Zips.pack(list, dst, progress));
    }

    /** Łączy kawałki „nazwa.zip.001”, „.002”… – strona sprawdziła, że są wszystkie znane i bez luk. */
    private void joinPack() {
        List<PackItem> list = pack;
        if (list == null || list.isEmpty()) return;
        List<PackItem> sorted = new ArrayList<>(list);
        for (PackItem p : sorted) if (!FileTypes.isZipPart(p.name())) return;
        sorted.sort((a, b) -> FileTypes.ext(a.name()).compareTo(FileTypes.ext(b.name())));
        String first = sorted.get(0).name();
        writePack(list, Zips.fileName(first.substring(0, first.length() - 4), "Paczka.zip"), false, (dst, progress) -> {
            ZipSplit.join(sorted, dst, progress);
            try {
                new ZipSplit(dst, StandardCharsets.UTF_8); // bez ostatniej części nie ma spisu treści
            } catch (IOException e) {
                throw new JoinException();
            }
        });
    }

    private static final class JoinException extends IOException {
    }

    /** Tworzy paczkę w pamięci aplikacji, dopisuje ją do ostatnich i pokazuje jej zawartość. */
    private void writePack(List<PackItem> list, String title, boolean share, PackWriter writer) {
        zipCancelled = false;
        io.execute(() -> {
            String id = Recents.newId();
            File tmp = new File(childDir, id + ".tmp");
            long[] shown = {0};
            try {
                writer.write(tmp, done -> {
                    long now = System.currentTimeMillis();
                    if (now - shown[0] > 120) {
                        shown[0] = now;
                        js("window.onPackProgress && onPackProgress(" + done + ")");
                    }
                    return !zipCancelled;
                });
                // duża paczka zostaje w pamięci podręcznej – na liście ostatnich trzymamy tylko mniejsze kopie
                boolean keep = tmp.length() <= MAX_COPY;
                File f = new File(keep ? Recents.copiesDir(this) : childDir, id + ".bin");
                if (!tmp.renameTo(f)) throw new IOException("Błąd zapisu");
                Opened o = new Opened();
                o.local = f;
                o.name = title;
                o.size = f.length();
                o.modified = f.lastModified();
                o.type = "zip";
                o.mime = "application/zip";
                o.token = Recents.newId();
                o.source = "Paczka utworzona w aplikacji";
                if (keep) {
                    Recents.Item it = new Recents.Item();
                    it.id = o.recentId = id;
                    it.name = title;
                    it.size = o.size;
                    it.type = o.type;
                    it.mime = o.mime;
                    it.local = f.getName();
                    it.time = System.currentTimeMillis();
                    recents.put(it);
                } else {
                    toast("Paczka jest duża i nie trafi na listę ostatnich – zapisz ją w telefonie.");
                }
                main.post(() -> {
                    if (pack != list) return; // w międzyczasie otwarto coś innego
                    current = o;
                    showViewer(o);
                    if (share) share();
                });
            } catch (CancellationException e) {
                js("window.onPackChanged && onPackChanged()");
            } catch (JoinException e) {
                js("window.onPackFailed && onPackFailed(" + JSONObject.quote("Po połączeniu nie powstało poprawne archiwum. Sprawdź, czy są wszystkie części, także ostatnia.") + ")");
            } catch (Zips.SourceException e) {
                js("window.onPackFailed && onPackFailed(" + JSONObject.quote("Nie można odczytać pliku „" + e.file + "”. Usuń go z listy albo wybierz ponownie.") + ")");
            } catch (IOException | RuntimeException e) {
                js("window.onPackFailed && onPackFailed(" + JSONObject.quote("Nie udało się utworzyć paczki – sprawdź wolne miejsce w telefonie.") + ")");
            } finally {
                deleteQuietly(tmp);
            }
        });
    }

    /* ---------- konwertowanie (convert.html) i gotowe pliki ---------- */

    private static final class Conversion {
        final List<Opened> files = new CopyOnWriteArrayList<>();
        volatile boolean ready;
    }

    private static final class Made {
        final File file;
        final String name;

        Made(File file, String name) {
            this.file = file;
            this.name = name;
        }

        String mime() {
            return FileTypes.mimeFor(name, null, null);
        }
    }

    /** uris == null – plik otwarty w przeglądarce (Wstecz wraca do niego), w innym wypadku pliki z listy. */
    private void startConvert(List<Uri> uris) {
        Opened o = uris == null ? current : null;
        if (uris == null && o == null) return;
        if (o == null) {
            externalLaunch = false;
            parents.clear();
        } else {
            parents.push(o);
        }
        current = null;
        setInViewer(true);
        dropMade();
        Conversion c = new Conversion();
        conv = c;
        if (o != null) c.files.add(o);
        c.ready = uris == null || uris.isEmpty();
        web.loadUrl(BASE + "web/convert.html?name=" + enc("Konwertowanie") + (uris != null && uris.isEmpty() ? "&start=1" : ""));
        if (uris != null) addToConvert(uris);
    }

    private void addToConvert(List<Uri> uris) {
        Conversion c = conv;
        if (c == null || uris.isEmpty()) return;
        c.ready = false;
        js("window.onConvBusy && onConvBusy()");
        io.execute(() -> {
            int failed = 0;
            for (Uri u : uris) {
                if (!"content".equals(u.getScheme())) continue;
                if (c.files.size() >= MAX_CONV_FILES) {
                    toast("Naraz można przekonwertować najwyżej " + MAX_CONV_FILES + " plików");
                    break;
                }
                Opened o = new Opened();
                o.uri = u;
                try (InputStream in = getContentResolver().openInputStream(u)) {
                    if (in == null) throw new IOException("Brak danych");
                    queryMeta(o);
                    o.type = FileTypes.detect(in, o.name, getContentResolver().getType(u));
                } catch (IOException | RuntimeException e) {
                    failed++;
                    continue;
                }
                o.mime = FileTypes.mimeFor(o.name, o.type, null);
                c.files.add(o);
            }
            c.ready = true;
            if (failed > 0) toast("Nie udało się odczytać plików: " + failed);
            js("window.onConvChanged && onConvChanged()");
        });
    }

    private void pickToConvert() {
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.setType("*/*");
        i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        startScanActivity(i, REQ_CONV_ADD);
    }

    private void convertResult(int request, Intent data) {
        if (request == REQ_CONV_ADD) {
            addToConvert(urisOf(data));
            return;
        }
        Uri u = data.getData();
        if (u == null) return;
        List<Made> files = new ArrayList<>(made);
        if (files.isEmpty()) { // system zamknął w międzyczasie aplikację
            toast("Plik nie jest już dostępny – przygotuj go jeszcze raz");
            return;
        }
        saveMade(files, out -> {
            if (request == REQ_MADE_SAVE) {
                out.add(u);
                Scans.write(getContentResolver(), files.get(0).file, u);
                return "Zapisano w telefonie";
            }
            Uri dir = DocumentsContract.buildDocumentUriUsingTree(u, DocumentsContract.getTreeDocumentId(u));
            for (Made m : files) {
                Uri d = DocumentsContract.createDocument(getContentResolver(), dir, m.mime(), m.name);
                if (d == null) throw new IOException("Brak dostępu");
                out.add(d);
                Scans.write(getContentResolver(), m.file, d);
            }
            return "Zapisano pliki: " + files.size();
        });
    }

    private interface MadeWriter {
        /** Zapisuje pliki, dopisując do out utworzone miejsca; zwraca komunikat dla użytkownika. */
        String write(List<Uri> out) throws IOException;
    }

    private void saveMade(List<Made> files, MadeWriter writer) {
        js("window.onMadeBusy && onMadeBusy(true)");
        io.execute(() -> {
            List<Uri> out = new ArrayList<>();
            String done = null;
            try {
                done = writer.write(out);
                toast(done);
            } catch (IOException | RuntimeException e) {
                for (Uri u : out) {
                    if (DocumentsContract.isDocumentUri(this, u)) deleteDocument(u);
                    else getContentResolver().delete(u, null, null);
                }
                toast("Nie udało się zapisać. Sprawdź wolne miejsce albo wybierz inne miejsce zapisu.");
            }
            js("window.onMadeBusy && onMadeBusy(false, " + (done != null) + ")");
        });
    }

    /** Jeden plik trafia tam, gdzie wskaże użytkownik; kilka – do wspólnego folderu w Pobranych (Android 8–9: wskazanego). */
    private void askSaveMade() {
        List<Made> files = new ArrayList<>(made);
        if (files.isEmpty()) return;
        if (files.size() == 1) {
            Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
            i.addCategory(Intent.CATEGORY_OPENABLE);
            i.setType(files.get(0).mime());
            i.putExtra(Intent.EXTRA_TITLE, files.get(0).name);
            startScanActivity(i, REQ_MADE_SAVE);
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            saveMade(files, out -> {
                toDownloads(files, out);
                return "Zapisano pliki: " + files.size() + ". Są w folderze Pobrane/Czytnik plików.";
            });
        } else {
            startScanActivity(new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE), REQ_MADE_FOLDER);
        }
    }

    @TargetApi(Build.VERSION_CODES.Q)
    private void toDownloads(List<Made> files, List<Uri> out) throws IOException {
        ContentResolver cr = getContentResolver();
        for (Made m : files) {
            ContentValues v = new ContentValues();
            v.put(MediaStore.MediaColumns.DISPLAY_NAME, m.name);
            v.put(MediaStore.MediaColumns.MIME_TYPE, m.mime());
            v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Czytnik plików");
            v.put(MediaStore.MediaColumns.IS_PENDING, 1);
            Uri u = cr.insert(MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), v);
            if (u == null) throw new IOException("Brak dostępu");
            out.add(u);
            Scans.write(cr, m.file, u);
        }
        ContentValues ready = new ContentValues();
        ready.put(MediaStore.MediaColumns.IS_PENDING, 0);
        for (Uri u : out) cr.update(u, ready, null, null);
    }

    private void shareMade() {
        List<Made> files = new ArrayList<>(made);
        if (files.isEmpty()) return;
        if (files.size() == 1) {
            Made m = files.get(0);
            shareUri(FilesProvider.uriFor(this, m.file, m.name), m.name, m.mime());
            return;
        }
        ArrayList<Uri> uris = new ArrayList<>();
        ClipData clip = null;
        String mime = files.get(0).mime();
        for (Made m : files) {
            Uri u = FilesProvider.uriFor(this, m.file, m.name);
            uris.add(u);
            if (clip == null) clip = ClipData.newRawUri(m.name, u);
            else clip.addItem(new ClipData.Item(u));
            if (!mime.equals(m.mime())) mime = "*/*";
        }
        Intent s = new Intent(Intent.ACTION_SEND_MULTIPLE);
        s.setType(mime);
        s.putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris);
        s.setClipData(clip);
        s.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        try {
            startActivity(Intent.createChooser(s, "Udostępnij pliki: " + files.size()));
        } catch (Exception e) {
            toast("Nie udało się udostępnić plików");
        }
    }

    private void dropMade() {
        List<Made> old = new ArrayList<>(made);
        made.clear();
        if (old.isEmpty()) return;
        // w kolejce za ewentualnym zapisem – wyjście z ekranu wyników nie może usunąć kopiowanych właśnie plików
        io.execute(() -> {
            for (Made m : old) deleteQuietly(m.file);
        });
    }

    /* ---------- dzielenie paczki na części do e-maila (parts.html) ---------- */

    private static final class Parts {
        final String title;
        final boolean cut;
        final List<File> files;
        final List<String> names = new ArrayList<>();

        /** cut – kawałki do połączenia, w innym wypadku osobne archiwa */
        Parts(String zipName, boolean cut, List<File> files) {
            this.title = zipName.replaceFirst("(?i)\\.zip$", "");
            this.cut = cut;
            this.files = files;
            int n = files.size();
            for (int i = 1; i <= n; i++) {
                names.add(Zips.fileName(cut ? String.format(Locale.ROOT, "%s.zip.%03d", title, i) : title + " - część " + i + " z " + n + ".zip", "czesc" + i + ".zip"));
            }
        }
    }

    /** Dzieli otwartą paczkę; gdy jakiś plik jest większy niż limit, a nie wybrano cięcia, najpierw pyta o to strona. */
    private void splitZip(long limit, String charset, boolean cut) {
        Opened o = current;
        if (o == null || limit < 100_000) return;
        zipCancelled = false;
        Charset cs = zipCharset(charset);
        js("window.onZipBusy && onZipBusy('Dzielę paczkę…')");
        io.execute(() -> {
            File copy = null;
            String failed;
            try {
                File src = o.local;
                if (src == null || !src.isFile()) {
                    src = copy = new File(childDir, Recents.newId() + ".tmp");
                    ZipSplit.join(Collections.singletonList(new Zips.Source() {
                        @Override
                        public String name() {
                            return o.name;
                        }

                        @Override
                        public long modified() {
                            return 0;
                        }

                        @Override
                        public InputStream open() throws IOException {
                            return openCurrent(o);
                        }
                    }), copy, done -> !zipCancelled);
                }
                long size = src.length();
                if (size <= limit) {
                    toast("Paczka mieści się w jednej wiadomości – nie trzeba jej dzielić");
                    js("window.onZipDone && onZipDone()");
                    return;
                }
                long pieces = (size + limit - 1) / limit;
                ZipSplit zip = cut ? null : new ZipSplit(src, cs == null ? StandardCharsets.UTF_8 : cs);
                List<String> big = cut ? Collections.emptyList() : zip.tooBig(limit);
                if (!big.isEmpty()) {
                    js("window.onSplitTooBig && onSplitTooBig(" + limit + "," + new JSONArray(big) + "," + pieces + ")");
                    return;
                }
                if ((cut ? pieces : zip.count(limit)) > ZipSplit.MAX_PARTS) {
                    toast("Wyszłoby ponad " + ZipSplit.MAX_PARTS + " części – wybierz większy rozmiar");
                    js("window.onZipDone && onZipDone()");
                    return;
                }
                dropParts();
                long[] shown = {0};
                Zips.Progress progress = done -> {
                    long now = System.currentTimeMillis();
                    if (now - shown[0] > 120) {
                        shown[0] = now;
                        js("window.onSplitProgress && onSplitProgress(" + (double) done / size + ")");
                    }
                    return !zipCancelled;
                };
                String prefix = Recents.newId() + "-";
                List<File> files = cut ? ZipSplit.cut(src, limit, childDir, prefix, progress) : zip.split(limit, childDir, prefix, progress);
                Parts made = new Parts(o.name, cut, files);
                main.post(() -> {
                    if (current != o) { // w międzyczasie otwarto coś innego
                        for (File f : files) deleteQuietly(f);
                        return;
                    }
                    parts = made;
                    parents.push(o);
                    current = null;
                    setInViewer(true);
                    web.loadUrl(BASE + "web/parts.html?name=" + enc(o.name));
                });
                return;
            } catch (CancellationException e) {
                failed = "Przerwano dzielenie paczki";
            } catch (IOException | RuntimeException e) {
                failed = "Nie udało się podzielić paczki – jest uszkodzona, nietypowa albo w telefonie brakuje miejsca";
            } finally {
                if (copy != null) deleteQuietly(copy);
            }
            toast(failed);
            js("window.onZipDone && onZipDone()");
        });
    }

    private void dropParts() {
        Parts p = parts;
        parts = null;
        if (p != null) for (File f : p.files) deleteQuietly(f);
    }

    private void sendPart(int i) {
        Parts p = parts;
        if (p == null || i < 0 || i >= p.files.size()) return;
        int n = p.files.size();
        String text = !p.cut ? null : "Część " + (i + 1) + " z " + n + ". Zapisz wszystkie części w jednym folderze i otwórz plik "
                + p.names.get(0) + " w programie 7-Zip albo połącz je w aplikacji Czytnik plików.";
        shareUri(FilesProvider.uriFor(this, p.files.get(i), p.names.get(i)), p.names.get(i),
                p.cut ? "application/octet-stream" : "application/zip", p.title + " – część " + (i + 1) + " z " + n, text);
    }

    private void saveParts(Uri tree) {
        Parts p = parts;
        if (p == null) return;
        js("window.onPartsBusy && onPartsBusy(true)");
        io.execute(() -> {
            List<Uri> made = new ArrayList<>();
            try {
                Uri dir = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
                for (int i = 0; i < p.files.size(); i++) {
                    Uri u = DocumentsContract.createDocument(getContentResolver(), dir, "application/octet-stream", p.names.get(i));
                    if (u == null) throw new IOException("Brak dostępu");
                    made.add(u);
                    Scans.write(getContentResolver(), p.files.get(i), u);
                }
                toast("Zapisano wszystkie części");
            } catch (IOException | RuntimeException e) {
                for (Uri u : made) deleteDocument(u);
                toast("Nie udało się zapisać części. Sprawdź wolne miejsce albo wybierz inny folder.");
            }
            js("window.onPartsBusy && onPartsBusy(false)");
        });
    }

    private void pickSaveCopy() {
        Opened o = current;
        if (o == null) return;
        Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.setType(o.mime);
        i.putExtra(Intent.EXTRA_TITLE, o.name);
        startScanActivity(i, REQ_ZIP_SAVE);
    }

    private void saveCopy(Opened o, Uri dst) {
        js("window.onZipBusy && onZipBusy('Zapisuję…')");
        io.execute(() -> {
            try {
                Scans.write(getContentResolver(), openCurrent(o), dst);
                toast("Zapisano w telefonie");
            } catch (IOException | RuntimeException e) {
                deleteDocument(dst);
                toast("Nie udało się zapisać pliku. Sprawdź wolne miejsce albo wybierz inne miejsce zapisu.");
            }
            js("window.onZipDone && onZipDone()");
        });
    }

    private void deleteDocument(Uri u) {
        try {
            DocumentsContract.deleteDocument(getContentResolver(), u);
        } catch (Exception ignored) {
            // dostawca nie pozwala usuwać – zostaje niedokończony plik
        }
    }

    private void pickUnpack(String charset) {
        unzipCharset = charset;
        startScanActivity(new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE), REQ_UNZIP);
    }

    /** Rozpakowuje archiwum do nowego folderu o jego nazwie; po błędzie ten folder jest usuwany. */
    private void unpack(Opened o, Uri tree) {
        Charset cs = zipCharset(unzipCharset == null ? "UTF-8" : unzipCharset);
        zipCancelled = false;
        js("window.onZipBusy && onZipBusy('Rozpakowuję…')");
        io.execute(() -> {
            Uri root = null;
            String failed = null;
            try {
                Uri parent = DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
                String folder = Zips.fileName(o.name.replaceFirst("(?i)\\.zip$", ""), "Archiwum");
                root = DocumentsContract.createDocument(getContentResolver(), parent, DocumentsContract.Document.MIME_TYPE_DIR, folder);
                if (root == null) throw new IOException("Brak dostępu");
                long[] shown = {0};
                int n = Zips.unpack(openCurrent(o), cs == null ? StandardCharsets.UTF_8 : cs, new TreeTarget(root), done -> {
                    long now = System.currentTimeMillis();
                    if (now - shown[0] > 120) {
                        shown[0] = now;
                        js("window.onZipProgress && onZipProgress(" + done + ")");
                    }
                    return !zipCancelled;
                });
                js("window.onUnpacked && onUnpacked(" + n + ", " + JSONObject.quote(documentName(root, folder)) + ")");
                return;
            } catch (CancellationException e) {
                failed = "Przerwano rozpakowywanie";
            } catch (ZipException | EOFException e) {
                String m = e.getMessage() == null ? "" : e.getMessage();
                failed = m.contains("encrypt") ? "Archiwum jest zaszyfrowane hasłem – nie można go rozpakować"
                        : "Nie udało się rozpakować – archiwum jest uszkodzone albo nietypowe";
            } catch (IOException | RuntimeException e) {
                failed = "Nie udało się rozpakować – sprawdź wolne miejsce albo wybierz inny folder";
            }
            if (root != null) deleteDocument(root);
            toast(failed);
            js("window.onZipDone && onZipDone()");
        });
    }

    /** Nazwa nadana przez system – gdy folder już istniał, np. „Umowy (1)”. */
    private String documentName(Uri u, String fallback) {
        Opened o = new Opened();
        o.uri = u;
        queryMeta(o);
        return o.name == null || o.name.contains(":") ? fallback : o.name;
    }

    private final class TreeTarget implements Zips.Target {
        private final Map<String, Uri> folders = new HashMap<>();

        TreeTarget(Uri root) {
            folders.put("", root);
        }

        private Uri make(String path) throws IOException {
            Uri u = folders.get(path);
            if (u != null) return u;
            int slash = path.lastIndexOf('/');
            u = DocumentsContract.createDocument(getContentResolver(), make(slash < 0 ? "" : path.substring(0, slash)),
                    DocumentsContract.Document.MIME_TYPE_DIR, path.substring(slash + 1));
            if (u == null) throw new IOException("Brak dostępu");
            folders.put(path, u);
            return u;
        }

        @Override
        public void folder(String path) throws IOException {
            make(path);
        }

        @Override
        public OutputStream create(String path) throws IOException {
            int slash = path.lastIndexOf('/');
            // typ ogólny – przy konkretnym system dopisuje do nazwy rozszerzenie
            Uri u = DocumentsContract.createDocument(getContentResolver(), make(slash < 0 ? "" : path.substring(0, slash)),
                    "application/octet-stream", path.substring(slash + 1));
            OutputStream os = u == null ? null : getContentResolver().openOutputStream(u);
            if (os == null) throw new IOException("Brak dostępu");
            return new BufferedOutputStream(os, 64 * 1024);
        }
    }

    /** Adres pliku z listy ostatnich do przekazania dalej; null, gdy kopii już nie ma. */
    private Uri recentUri(Recents.Item it) {
        if (it == null) return null;
        if (it.local == null) return it.uri == null ? null : outside(Uri.parse(it.uri));
        File f = new File(Recents.copiesDir(this), it.local);
        return f.isFile() ? FilesProvider.uriFor(this, f, it.name) : null;
    }

    private static String baseName(String path) {
        String p = path.endsWith("/") ? path.substring(0, path.length() - 1) : path;
        return p.substring(p.lastIndexOf('/') + 1);
    }

    private InputStream openCurrent(Opened o) throws IOException {
        InputStream in = o.local != null && o.local.isFile() ? new FileInputStream(o.local) : getContentResolver().openInputStream(o.uri);
        if (in == null) throw new IOException("Brak danych");
        return in;
    }

    /** Nazwy w archiwach z polskiego Windowsa bywają w kodowaniu CP852 zamiast UTF-8. */
    private static final String[] ZIP_CHARSETS = {"UTF-8", "IBM852", "windows-1250", "ISO-8859-1"};

    private Charset zipCharset(String name) {
        try {
            return Charset.forName(name);
        } catch (Exception e) {
            return null;
        }
    }

    private String zipList() {
        Opened o = current;
        if (o == null) return "{\"error\":\"Brak pliku\"}";
        for (String csName : ZIP_CHARSETS) {
            Charset cs = zipCharset(csName);
            if (cs == null) continue;
            JSONArray arr = new JSONArray();
            try (ZipInputStream z = new ZipInputStream(openCurrent(o), cs)) {
                ZipEntry e;
                int count = 0;
                byte[] skip = new byte[64 * 1024];
                while ((e = z.getNextEntry()) != null && count++ < 20000) {
                    long size = e.getSize();
                    if (!e.isDirectory() && size < 0) {
                        size = 0;
                        int r;
                        while ((r = z.read(skip)) > 0) size += r;
                    }
                    JSONObject j = new JSONObject();
                    j.put("p", e.getName());
                    j.put("d", e.isDirectory());
                    j.put("s", size);
                    j.put("t", e.getTime());
                    arr.put(j);
                }
                JSONObject res = new JSONObject();
                res.put("entries", arr);
                res.put("charset", csName);
                return res.toString();
            } catch (IllegalArgumentException bad) {
                // błędne nazwy w tym kodowaniu – próbujemy następnego
            } catch (Exception ex) {
                try {
                    JSONObject res = new JSONObject();
                    res.put("error", ex.getMessage() == null ? "Uszkodzone archiwum" : ex.getMessage());
                    res.put("entries", arr);
                    return res.toString();
                } catch (JSONException ignored) {
                    return "{\"error\":\"Uszkodzone archiwum\"}";
                }
            }
        }
        return "{\"error\":\"Nie udało się odczytać nazw plików w archiwum\"}";
    }

    private void zipOpen(String path, String charset) {
        Opened o = current;
        if (o == null) return;
        io.execute(() -> {
            Charset cs = zipCharset(charset == null ? "UTF-8" : charset);
            File out = new File(childDir, Recents.newId() + ".bin");
            boolean found = false;
            try (ZipInputStream z = new ZipInputStream(openCurrent(o), cs == null ? StandardCharsets.UTF_8 : cs)) {
                ZipEntry e;
                while ((e = z.getNextEntry()) != null) {
                    if (!e.getName().equals(path)) continue;
                    found = true;
                    try (OutputStream os = new FileOutputStream(out)) {
                        byte[] buf = new byte[64 * 1024];
                        long total = 0;
                        int r;
                        while ((r = z.read(buf)) > 0) {
                            os.write(buf, 0, r);
                            total += r;
                            if (total > 1024L * 1024 * 1024) throw new IOException("Plik po rozpakowaniu jest za duży");
                        }
                    }
                    break;
                }
            } catch (ZipException ze) {
                //noinspection ResultOfMethodCallIgnored
                out.delete();
                String m = ze.getMessage() == null ? "" : ze.getMessage();
                toast(m.contains("encrypt") ? "Ten plik w archiwum jest zaszyfrowany hasłem" : "Nie udało się rozpakować pliku");
                main.post(() -> web.evaluateJavascript("window.onChildFailed && onChildFailed()", null));
                return;
            } catch (Exception ex) {
                //noinspection ResultOfMethodCallIgnored
                out.delete();
                toast("Nie udało się rozpakować pliku");
                main.post(() -> web.evaluateJavascript("window.onChildFailed && onChildFailed()", null));
                return;
            }
            if (!found) {
                toast("Nie znaleziono pliku w archiwum");
                main.post(() -> web.evaluateJavascript("window.onChildFailed && onChildFailed()", null));
                return;
            }
            openChild(out, baseName(path), "Archiwum " + o.name);
        });
    }

    /** Adres pliku, który można przekazać innej aplikacji. */
    private Uri shareableUri(Opened o) {
        if (o.local != null && o.local.isFile()) return FilesProvider.uriFor(this, o.local, o.name);
        return outside(o.uri);
    }

    private void share() {
        Opened o = current;
        if (o != null) shareUri(shareableUri(o), o.name, o.mime);
    }

    private void shareUri(Uri u, String name, String mime) {
        shareUri(u, name, mime, null, null);
    }

    private void shareUri(Uri u, String name, String mime, String subject, String text) {
        if (u == null) {
            toast("Plik nie jest już dostępny");
            return;
        }
        Intent s = new Intent(Intent.ACTION_SEND);
        s.setType(mime);
        s.putExtra(Intent.EXTRA_STREAM, u);
        s.setClipData(ClipData.newRawUri(name, u));
        if (subject != null) s.putExtra(Intent.EXTRA_SUBJECT, subject);
        if (text != null) s.putExtra(Intent.EXTRA_TEXT, text);
        s.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        try {
            startActivity(Intent.createChooser(s, "Udostępnij: " + name));
        } catch (Exception e) {
            toast("Nie udało się udostępnić pliku");
        }
    }

    /**
     * Systemowe okno drukowania (drukarka albo „Zapisz jako PDF”). PDF idzie do druku jako
     * oryginalny plik, pozostałe formaty – jako strona z WebView przygotowana do druku.
     */
    private void print(String json) {
        Opened o = current;
        PrintManager pm = (PrintManager) getSystemService(PRINT_SERVICE);
        File prepared = printFile;
        printFile = null;
        if (o == null || pm == null) {
            deleteQuietly(prepared);
            toast("Drukowanie nie jest dostępne na tym urządzeniu");
            printFinished();
            return;
        }
        try {
            JSONObject opts = new JSONObject(json);
            boolean landscape = opts.optBoolean("landscape");
            PrintAttributes.MediaSize a4 = PrintAttributes.MediaSize.ISO_A4;
            PrintAttributes.Builder attrs = new PrintAttributes.Builder()
                    .setMediaSize(landscape ? a4.asLandscape() : a4.asPortrait());
            String base = o.name.replaceFirst("\\.[A-Za-z0-9]{1,5}$", "");
            String docName = (base.isEmpty() ? "dokument" : base) + ".pdf";
            PrintDocumentAdapter adapter;
            if (opts.optBoolean("original")) {
                adapter = new Printing.PdfFile(docName, opts.optInt("pages"), () -> openCurrent(o), this::printFinished);
            } else if (opts.optBoolean("file")) {
                if (prepared == null) throw new IOException("Brak pliku do druku");
                adapter = new Printing.PdfFile(docName, opts.optInt("pages"), () -> new FileInputStream(prepared), () -> {
                    deleteQuietly(prepared);
                    printFinished();
                });
            } else {
                JSONArray m = opts.getJSONArray("margins");
                PrintAttributes.Margins margins = new PrintAttributes.Margins(
                        mils(m.getInt(3)), mils(m.getInt(0)), mils(m.getInt(1)), mils(m.getInt(2)));
                attrs.setMinMargins(margins);
                adapter = new Printing.WebPage(web.createPrintDocumentAdapter(docName), margins, this::printFinished);
            }
            pm.print(o.name, adapter, attrs.build());
        } catch (Exception e) {
            deleteQuietly(prepared);
            toast("Nie udało się uruchomić drukowania");
            printFinished();
        }
    }

    private static void deleteQuietly(File f) {
        //noinspection ResultOfMethodCallIgnored
        if (f != null) f.delete();
    }

    private static int mils(int mm) {
        return Math.round(mm / 25.4f * 1000);
    }

    private void printFinished() {
        main.post(() -> {
            if (!isDestroyed()) web.evaluateJavascript("window.onPrintFinished && onPrintFinished()", null);
        });
    }

    private void openWith() {
        Opened o = current;
        if (o == null) return;
        Uri u = shareableUri(o);
        Intent v = new Intent(Intent.ACTION_VIEW);
        v.setDataAndType(u, o.mime);
        v.setClipData(ClipData.newRawUri(o.name, u));
        v.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        Intent chooser = Intent.createChooser(v, "Otwórz za pomocą");
        chooser.putExtra(Intent.EXTRA_EXCLUDE_COMPONENTS, new ComponentName[]{new ComponentName(this, MainActivity.class)});
        try {
            startActivity(chooser);
        } catch (Exception e) {
            toast("Brak innej aplikacji do otwarcia tego pliku");
        }
    }

    private void openExternalUrl(Uri u) {
        String scheme = u.getScheme() == null ? "" : u.getScheme().toLowerCase(Locale.ROOT);
        if (!scheme.equals("http") && !scheme.equals("https") && !scheme.equals("mailto") && !scheme.equals("tel")) return;
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, u));
        } catch (ActivityNotFoundException e) {
            toast("Brak aplikacji do otwarcia linku");
        }
    }

    private void toast(String msg) {
        main.post(() -> Toast.makeText(this, msg, Toast.LENGTH_LONG).show());
    }

    private static String enc(String s) {
        try {
            return URLEncoder.encode(s == null ? "" : s, "UTF-8").replace("+", "%20");
        } catch (UnsupportedEncodingException e) {
            return "";
        }
    }

    /* ------------------------------------------------------------------ */
    /* Most dla stron (window.App)                                         */
    /* ------------------------------------------------------------------ */

    private final class Bridge {
        @JavascriptInterface
        public String recents() {
            return recents.toJson();
        }

        @JavascriptInterface
        public void pickFile() {
            main.post(MainActivity.this::pickFile);
        }

        /* ---------- foldery ---------- */

        /** Foldery na ekran główny; „Pobrane” zawsze pierwsze. */
        @JavascriptInterface
        public String folders() {
            JSONArray out = new JSONArray(), a = folders.saved();
            try {
                out.put(new JSONObject().put("id", Folders.DOWNLOADS).put("name", "Pobrane"));
                for (int i = 0; i < a.length(); i++) {
                    JSONObject o = a.getJSONObject(i);
                    if (!o.getString("id").equals(Folders.DOWNLOADS)) out.put(new JSONObject().put("id", o.getString("id")).put("name", o.getString("name")));
                }
            } catch (JSONException ignored) {
            }
            return out.toString();
        }

        /** Otwiera folder; false – najpierw potrzebna jest zgoda na dostęp do wszystkich plików. */
        @JavascriptInterface
        public boolean folderOpen(String id, String name) {
            if (!folders.has(id)) {
                if (!Folders.DOWNLOADS.equals(id)) return true;
                if (Folders.direct()) return false;
                main.post(() -> pickFolder(true));
                return true;
            }
            main.post(() -> openFolder(id, name));
            return true;
        }

        @JavascriptInterface
        public void folderAllow() {
            main.post(MainActivity.this::askAllFiles);
        }

        @JavascriptInterface
        public void folderAdd() {
            main.post(() -> pickFolder(false));
        }

        @JavascriptInterface
        public void folderRemove(String id) {
            folders.remove(id, recents);
        }

        @JavascriptInterface
        public String folderPlace() {
            return folderPlace;
        }

        /** Strona zapamiętuje podfolder i przewinięcie, żeby Wstecz z pliku wrócił w to samo miejsce. */
        @JavascriptInterface
        public void folderKeep(String place) {
            if (folderPlace != null) folderPlace = place;
        }

        @JavascriptInterface
        public void folderList(String id, String doc) {
            io.execute(() -> {
                String json = null;
                try {
                    json = folders.list(id, doc).toString();
                } catch (IOException | JSONException | RuntimeException ignored) {
                    // strona pokaże, że folder jest niedostępny
                }
                js("window.onFolderList && onFolderList(" + JSONObject.quote(id) + "," + JSONObject.quote(doc) + "," + json + ")");
            });
        }

        @JavascriptInterface
        public void folderFile(String id, String doc, String action, String name) {
            main.post(() -> {
                Uri u = folders.fileUri(id, doc);
                if (u == null) {
                    toast("Plik nie jest już dostępny");
                } else if (action.equals("share")) {
                    shareUri(outside(u), name, FileTypes.mimeFor(name, FileTypes.byName(name, null), null));
                } else if (action.equals("pack")) {
                    Uri out = outside(u);
                    if (out != null) startPack(Collections.singletonList(out));
                } else {
                    web.evaluateJavascript("window.showOpening && showOpening(" + JSONObject.quote(name) + ")", null);
                    openUri(u, null, false);
                }
            });
        }

        /* ---------- paczki ZIP ---------- */

        /** Konwertuje otwarty plik. */
        @JavascriptInterface
        public void convertOpen() {
            main.post(() -> startConvert(null));
        }

        /** Konwertuje pliki zaznaczone na liście (jak packFiles); puste ids – najpierw wybór plików. */
        @JavascriptInterface
        public void convertFiles(String root, String ids) {
            main.post(() -> {
                List<Uri> uris = chosen(root, ids);
                if (uris != null) startConvert(uris);
            });
        }

        @JavascriptInterface
        public void convertAdd() {
            main.post(MainActivity.this::pickToConvert);
        }

        @JavascriptInterface
        public void convertRemove(int i) {
            Conversion c = conv;
            if (c != null && i >= 0 && i < c.files.size()) c.files.remove(i);
        }

        /** Pliki do konwersji; pusty napis, gdy lista jeszcze powstaje. Treść jest pod adresem /conv/numer. */
        @JavascriptInterface
        public String convertList() {
            Conversion c = conv;
            if (c == null || !c.ready) return "";
            JSONArray a = new JSONArray();
            try {
                for (Opened o : c.files) a.put(new JSONObject().put("name", o.name).put("size", Math.max(0, o.size)).put("type", o.type));
            } catch (JSONException ignored) {
            }
            return a.toString();
        }

        @JavascriptInterface
        public void madeClear() {
            closeMade();
            dropMade();
        }

        /** Gotowy plik przekazywany w kawałkach base64; false = nie udało się. */
        @JavascriptInterface
        public boolean madeBegin(String name) {
            closeMade();
            File f = new File(childDir, Recents.newId() + ".bin");
            try {
                madeOut = new BufferedOutputStream(new FileOutputStream(f));
            } catch (IOException e) {
                return false;
            }
            made.add(new Made(f, Zips.fileName(name, "plik")));
            return true;
        }

        @JavascriptInterface
        public boolean madeChunk(String b64) {
            if (madeOut == null) return false;
            try {
                madeOut.write(Base64.decode(b64, Base64.DEFAULT));
                return true;
            } catch (Exception e) {
                closeMade();
                return false;
            }
        }

        @JavascriptInterface
        public boolean madeEnd() {
            return madeOut != null && closeMade();
        }

        private boolean closeMade() {
            OutputStream o = madeOut;
            madeOut = null;
            if (o == null) return true;
            try {
                o.close();
                return true;
            } catch (IOException e) {
                return false;
            }
        }

        @JavascriptInterface
        public void madeSave() {
            main.post(MainActivity.this::askSaveMade);
        }

        @JavascriptInterface
        public void madeShare() {
            main.post(MainActivity.this::shareMade);
        }

        /** Pokazuje gotowy plik w czytniku. */
        @JavascriptInterface
        public void madeOpen() {
            if (made.isEmpty()) return;
            Made m = made.get(0);
            made.clear(); // plik należy teraz do otwartej przeglądarki
            openChild(m.file, m.name, "Plik utworzony w aplikacji");
        }

        /** Nowa paczka; recentId – plik z listy ostatnich, od którego zaczynamy, albo pusty napis. */
        @JavascriptInterface
        public void packStart(String recentId) {
            main.post(() -> {
                List<Uri> uris = new ArrayList<>();
                if (recentId != null && !recentId.isEmpty()) {
                    Uri u = recentUri(recents.get(recentId));
                    if (u == null) {
                        toast("Plik nie jest już dostępny");
                        return;
                    }
                    uris.add(u);
                }
                externalLaunch = false;
                startPack(uris);
            });
        }

        /** Paczka z plików zaznaczonych na liście: ids z listy ostatnich (root pusty) albo z folderu. */
        @JavascriptInterface
        public void packFiles(String root, String ids) {
            main.post(() -> {
                List<Uri> uris = chosen(root, ids);
                if (uris == null || uris.isEmpty()) return;
                externalLaunch = false;
                startPack(uris);
            });
        }

        /** Adresy zaznaczonych plików; null, gdy żaden nie jest już dostępny. */
        private List<Uri> chosen(String root, String ids) {
            List<Uri> uris = new ArrayList<>();
            int missing = 0;
            try {
                JSONArray a = new JSONArray(ids);
                for (int i = 0; i < a.length(); i++) {
                    Uri u = root.isEmpty() ? recentUri(recents.get(a.getString(i))) : outside(folders.fileUri(root, a.getString(i)));
                    if (u == null) missing++;
                    else uris.add(u);
                }
            } catch (JSONException e) {
                return null;
            }
            if (missing > 0) toast(uris.isEmpty() ? "Zaznaczone pliki nie są już dostępne" : "Pominięto niedostępne pliki: " + missing);
            return missing > 0 && uris.isEmpty() ? null : uris;
        }

        @JavascriptInterface
        public void packAdd() {
            main.post(MainActivity.this::packAdd);
        }

        @JavascriptInterface
        public String packList() {
            JSONArray a = new JSONArray();
            List<PackItem> list = pack;
            if (list != null) {
                for (PackItem p : list) {
                    try {
                        a.put(new JSONObject().put("id", p.id).put("name", p.file.name).put("size", p.file.size));
                    } catch (JSONException ignored) {
                    }
                }
            }
            return a.toString();
        }

        @JavascriptInterface
        public void packRemove(String id) {
            List<PackItem> list = pack;
            if (list != null) for (PackItem p : list) if (p.id.equals(id)) list.remove(p);
        }

        @JavascriptInterface
        public void packMake(String name, boolean share) {
            main.post(() -> makePack(name, share));
        }

        @JavascriptInterface
        public void packJoin() {
            main.post(MainActivity.this::joinPack);
        }

        /** limit – największy rozmiar części w bajtach; cut – pocięcie na kawałki do połączenia */
        @JavascriptInterface
        public void zipSplit(double limit, String charset, boolean cut) {
            main.post(() -> splitZip((long) limit, charset, cut));
        }

        @JavascriptInterface
        public String partsList() {
            JSONObject out = new JSONObject();
            Parts p = parts;
            try {
                JSONArray a = new JSONArray();
                if (p != null) for (int i = 0; i < p.files.size(); i++) a.put(new JSONObject().put("name", p.names.get(i)).put("size", p.files.get(i).length()));
                out.put("cut", p != null && p.cut).put("parts", a);
            } catch (JSONException ignored) {
            }
            return out.toString();
        }

        @JavascriptInterface
        public void partSend(int index) {
            main.post(() -> sendPart(index));
        }

        @JavascriptInterface
        public void partsSave() {
            main.post(() -> startScanActivity(new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE), REQ_PARTS_SAVE));
        }

        @JavascriptInterface
        public void zipCancel() {
            zipCancelled = true;
        }

        @JavascriptInterface
        public void zipSave() {
            main.post(MainActivity.this::pickSaveCopy);
        }

        @JavascriptInterface
        public void zipUnpack(String charset) {
            main.post(() -> pickUnpack(charset));
        }

        @JavascriptInterface
        public void shareRecent(String id) {
            main.post(() -> {
                Recents.Item it = recents.get(id);
                Uri u = recentUri(it);
                if (u == null) toast("Plik nie jest już dostępny");
                else shareUri(u, it.name, FileTypes.mimeFor(it.name, it.type, it.mime));
            });
        }

        /* ---------- skanowanie ---------- */

        @JavascriptInterface
        public void scanStart() {
            main.post(() -> startScan(false, null));
        }

        /** Tekst ze zdjęcia: open – z otwartego obrazu, w innym wypadku z nowych zdjęć. */
        @JavascriptInterface
        public void scanText(boolean open) {
            main.post(() -> startScan(true, open ? current : null));
        }

        @JavascriptInterface
        public void scanPhoto() {
            main.post(MainActivity.this::takePhoto);
        }

        /** „yes” – jest zgoda na aparat, „ask” – można o nią zapytać, „blocked” – tylko w ustawieniach. */
        @JavascriptInterface
        public String scanCamera() {
            return cameraAllowed() ? "yes" : cameraBlocked ? "blocked" : "ask";
        }

        @JavascriptInterface
        public void scanSettings() {
            main.post(MainActivity.this::openAppSettings);
        }

        /** Zdjęcie z podglądu na żywo: początek, potem scanOutChunk, na końcu scanShotEnd. */
        @JavascriptInterface
        public boolean scanShotBegin() {
            closeScanOut();
            Scans s = scan;
            if (s == null) return false;
            try {
                deleteQuietly(scanShot);
                scanShot = s.newPhoto();
                scanOut = new BufferedOutputStream(new FileOutputStream(scanShot));
                return true;
            } catch (IOException e) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean scanShotEnd() {
            File f = scanShot;
            Scans s = scan;
            scanShot = null;
            boolean ok = scanOut != null && closeScanOut() && s != null && f != null;
            if (ok) main.post(() -> addScanPages(s, null, f));
            else deleteQuietly(f);
            return ok;
        }

        @JavascriptInterface
        public void scanGallery() {
            main.post(MainActivity.this::pickPhotos);
        }

        @JavascriptInterface
        public String scanPages() {
            Scans s = scan;
            return s == null ? "[]" : s.pagesJson();
        }

        @JavascriptInterface
        public void scanRemove(String name) {
            Scans s = scan;
            if (s != null) deleteQuietly(s.page(name));
        }

        /** Kasuje zdjęcia i wraca na ekran główny. */
        @JavascriptInterface
        public void scanClose() {
            main.post(() -> {
                if (parents.isEmpty()) {
                    loadHome();
                } else { // tekst czytany z otwartego obrazu – wracamy do niego
                    endScan();
                    navigateBack();
                }
            });
        }

        @JavascriptInterface
        public void scanOutClear() {
            closeScanOut();
            Scans s = scan;
            if (s != null) s.clearResults();
        }

        /** Gotowy plik przekazywany w kawałkach base64; false = nie udało się. */
        @JavascriptInterface
        public boolean scanOutBegin(String name) {
            closeScanOut();
            Scans s = scan;
            if (s == null) return false;
            try {
                scanOut = new BufferedOutputStream(new FileOutputStream(s.newResult(name)));
                return true;
            } catch (IOException e) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean scanOutChunk(String b64) {
            if (scanOut == null) return false;
            try {
                scanOut.write(Base64.decode(b64, Base64.DEFAULT));
                return true;
            } catch (Exception e) {
                closeScanOut();
                return false;
            }
        }

        @JavascriptInterface
        public boolean scanOutEnd() {
            return scanOut != null && closeScanOut();
        }

        private boolean closeScanOut() {
            OutputStream o = scanOut;
            scanOut = null;
            if (o == null) return true;
            try {
                o.close();
                return true;
            } catch (IOException e) {
                return false;
            }
        }

        @JavascriptInterface
        public void scanSave(String mime) {
            main.post(() -> saveScan(mime));
        }

        @JavascriptInterface
        public void openRecent(String id) {
            main.post(() -> MainActivity.this.openRecent(id));
        }

        @JavascriptInterface
        public void removeRecent(String id) {
            recents.remove(id);
        }

        @JavascriptInterface
        public void clearRecents() {
            recents.clear();
        }

        @JavascriptInterface
        public void back() {
            main.post(MainActivity.this::navigateBack);
        }

        /** Strona zgłasza, czy ma otwarte okno lub menu (wtedy Wstecz je zamyka). */
        @JavascriptInterface
        public void setOverlayOpen(boolean open) {
            main.post(() -> {
                overlayOpen = open;
                updateBackInterception();
            });
        }

        @JavascriptInterface
        public void share() {
            main.post(MainActivity.this::share);
        }

        @JavascriptInterface
        public void print(String options) {
            main.post(() -> MainActivity.this.print(options));
        }

        /** PDF do druku zapisywany przez stronę w kawałkach base64; false = nie udało się. */
        @JavascriptInterface
        public boolean printBegin() {
            printAbort();
            try {
                File f = new File(childDir, "druk-" + Recents.newId() + ".pdf");
                printOut = new BufferedOutputStream(new FileOutputStream(f));
                printFile = f;
                return true;
            } catch (IOException e) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean printChunk(String b64) {
            if (printOut == null) return false;
            try {
                printOut.write(Base64.decode(b64, Base64.DEFAULT));
                return true;
            } catch (Exception e) {
                printAbort();
                return false;
            }
        }

        @JavascriptInterface
        public boolean printEnd() {
            if (printOut == null) return false;
            try {
                printOut.close();
                printOut = null;
                return true;
            } catch (IOException e) {
                printAbort();
                return false;
            }
        }

        @JavascriptInterface
        public void printAbort() {
            if (printOut != null) {
                try {
                    printOut.close();
                } catch (IOException ignored) {
                }
                printOut = null;
            }
            deleteQuietly(printFile);
            printFile = null;
        }

        @JavascriptInterface
        public void openWith() {
            main.post(MainActivity.this::openWith);
        }

        @JavascriptInterface
        public void openUrl(String url) {
            main.post(() -> openExternalUrl(Uri.parse(url)));
        }

        @JavascriptInterface
        public void setTitle(String title) {
            main.post(() -> MainActivity.this.setTitle(title));
        }

        @JavascriptInterface
        public String fileInfo() {
            Opened o = current;
            JSONObject j = new JSONObject();
            if (o == null) return "{}";
            try {
                j.put("name", o.name);
                j.put("size", o.local != null && o.local.isFile() && o.size <= 0 ? o.local.length() : o.size);
                j.put("mime", o.mime);
                if (o.modified > 0) j.put("modified", o.modified);
                if (o.source != null) j.put("source", o.source);
            } catch (JSONException ignored) {
            }
            return j.toString();
        }

        @JavascriptInterface
        public String zipList() {
            return MainActivity.this.zipList();
        }

        @JavascriptInterface
        public void zipOpen(String path, String charset) {
            MainActivity.this.zipOpen(path, charset);
        }

        /** Przekazanie pliku ze strony (np. załącznika e-maila) w kawałkach base64. */
        @JavascriptInterface
        public void childBegin(String name, String source) {
            try {
                if (childOut != null) childOut.close();
                childFile = new File(childDir, Recents.newId() + ".bin");
                childOut = new FileOutputStream(childFile);
                childName = name == null || name.isEmpty() ? "plik" : name;
                childSource = source;
            } catch (IOException e) {
                childOut = null;
            }
        }

        @JavascriptInterface
        public void childChunk(String b64) {
            if (childOut == null) return;
            try {
                childOut.write(Base64.decode(b64, Base64.DEFAULT));
            } catch (Exception e) {
                try {
                    childOut.close();
                } catch (IOException ignored) {
                }
                childOut = null;
            }
        }

        @JavascriptInterface
        public void childEnd() {
            if (childOut == null) {
                toast("Nie udało się otworzyć pliku");
                main.post(() -> web.evaluateJavascript("window.onChildFailed && onChildFailed()", null));
                return;
            }
            try {
                childOut.close();
            } catch (IOException ignored) {
            }
            childOut = null;
            openChild(childFile, childName, childSource);
        }

        @JavascriptInterface
        public void copy(String text) {
            main.post(() -> {
                ClipboardManager cm = (ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
                if (cm != null) cm.setPrimaryClip(ClipData.newPlainText("Czytnik plików", text));
            });
        }

        @JavascriptInterface
        public String version() {
            try {
                return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
            } catch (Exception e) {
                return "";
            }
        }
    }

    /* ------------------------------------------------------------------ */
    /* Serwowanie stron i pliku do WebView                                 */
    /* ------------------------------------------------------------------ */

    private final class Client extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri u = request.getUrl();
            if (HOST.equals(u.getHost())) return false;
            openExternalUrl(u);
            return true;
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri u = request.getUrl();
            String scheme = u.getScheme();
            if (!"http".equals(scheme) && !"https".equals(scheme)) return null;
            // dokumenty nie mogą niczego pobierać z internetu (prywatność, śledzące obrazki)
            if (!HOST.equals(u.getHost())) return error(403, "Forbidden");
            String path = u.getPath() == null ? "" : u.getPath();
            if (path.startsWith("/web/")) return asset(path.substring(1));
            if (path.startsWith("/scan/")) return scanPage(path.substring(6));
            if (path.startsWith("/conv/")) return convertSource(path.substring(6));
            if (path.startsWith("/file/")) return file(path.substring(6));
            return error(404, "Not Found");
        }
    }

    private WebResourceResponse asset(String path) {
        if (path.contains("..")) return error(404, "Not Found");
        try {
            InputStream in = getAssets().open(path);
            String mime = mimeOf(path);
            boolean text = mime.startsWith("text/") || mime.endsWith("javascript") || mime.endsWith("json") || mime.endsWith("svg+xml");
            return new WebResourceResponse(mime, text ? "utf-8" : null, 200, "OK", headers(), in);
        } catch (IOException e) {
            return error(404, "Not Found");
        }
    }

    private WebResourceResponse file(String token) {
        Opened o = current;
        int slash = token.indexOf('/');
        if (slash >= 0) token = token.substring(0, slash);
        if (o == null || !token.equals(o.token)) return error(404, "Not Found");
        return content(o);
    }

    private WebResourceResponse convertSource(String number) {
        Conversion c = conv;
        Opened o = null;
        try {
            if (c != null) o = c.files.get(Integer.parseInt(number));
        } catch (RuntimeException ignored) {
        }
        if (o == null) return error(404, "Not Found");
        if (o.display == null) prepareDisplay(o);
        return "heic".equals(o.viewType) ? error(415, "Unsupported") : content(o);
    }

    private WebResourceResponse content(Opened o) {
        try {
            InputStream in = o.display != null && o.display.isFile() ? new FileInputStream(o.display)
                    : o.local != null && o.local.isFile() ? new FileInputStream(o.local)
                    : getContentResolver().openInputStream(o.uri);
            if (in == null) return error(404, "Not Found");
            String mime = o.display != null ? "image/jpeg" : "image".equals(o.type) && o.mime.contains("*") ? "image/png" : o.mime;
            return new WebResourceResponse(mime, null, 200, "OK", fileHeaders(), in);
        } catch (Exception e) {
            return error(404, "Not Found");
        }
    }

    private WebResourceResponse scanPage(String name) {
        Scans s = scan;
        File f = s == null ? null : s.page(name);
        if (f == null || !f.isFile()) return error(404, "Not Found");
        try {
            return new WebResourceResponse("image/jpeg", null, 200, "OK", fileHeaders(), new FileInputStream(f));
        } catch (IOException e) {
            return error(404, "Not Found");
        }
    }

    private static Map<String, String> headers() {
        Map<String, String> h = new HashMap<>();
        h.put("Cache-Control", "no-store");
        h.put("Access-Control-Allow-Origin", "*");
        return h;
    }

    /**
     * Otwierany plik jest tylko danymi dla przeglądarki formatu. Gdyby jakimś sposobem został
     * wczytany jako strona (np. plik HTML), nie może uruchomić skryptów ani sięgnąć do mostu App.
     */
    private static Map<String, String> fileHeaders() {
        Map<String, String> h = headers();
        h.put("X-Content-Type-Options", "nosniff");
        h.put("Content-Security-Policy", "sandbox; default-src 'none'; img-src 'self' blob: data:; style-src 'unsafe-inline'");
        return h;
    }

    private static WebResourceResponse error(int code, String reason) {
        return new WebResourceResponse("text/plain", "utf-8", code, reason, headers(), new ByteArrayInputStream(new byte[0]));
    }

    private static String mimeOf(String path) {
        String e = FileTypes.ext(path);
        switch (e) {
            case "html": return "text/html";
            case "js": case "mjs": return "text/javascript";
            case "css": return "text/css";
            case "json": return "application/json";
            case "wasm": return "application/wasm";
            case "svg": return "image/svg+xml";
            case "png": return "image/png";
            case "ftl": case "txt": return "text/plain";
            default: return "application/octet-stream";
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (intent != null && (Intent.ACTION_VIEW.equals(intent.getAction()) || Intent.ACTION_SEND.equals(intent.getAction())
                || Intent.ACTION_SEND_MULTIPLE.equals(intent.getAction()))) {
            handleIntent(intent);
        }
    }
}
