package app.schwa.words;

import android.app.Activity;
import android.content.Intent;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.net.Uri;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.speech.tts.TextToSpeech;
import android.util.AtomicFile;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Iterator;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** A thin shell: the screens live in assets/, and this class gives them the phone's abilities. */
public class MainActivity extends Activity {
    private static final String HOST = "schwa.local";
    private static final int OPEN = 1, SAVE = 2, OPEN_DICT = 3;
    private static final int MAX_BYTES = 20 * 1024 * 1024;

    private final ExecutorService pool = Executors.newFixedThreadPool(3);
    private CustomDictionary custom;
    private WebView web;
    private TextToSpeech tts;
    private volatile boolean ttsReady;
    private String pendingSave;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        // outside Android's backup, which a file this large would stop from working
        custom = new CustomDictionary(new File(getNoBackupFilesDir(), "dict"));
        web = new WebView(this);
        web.setBackgroundColor(getColor(R.color.bg));
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        web.getSettings().setMediaPlaybackRequiresUserGesture(false);
        web.addJavascriptInterface(new Bridge(), "Native");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                return HOST.equals(r.getUrl().getHost()) ? asset(r.getUrl().getPath()) : null;
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                return true; // the app never leaves its own page
            }
        });
        setContentView(web);
        tts = new TextToSpeech(this, status -> {
            if (status == TextToSpeech.SUCCESS) {
                int r = tts.setLanguage(Locale.US);
                ttsReady = r != TextToSpeech.LANG_MISSING_DATA && r != TextToSpeech.LANG_NOT_SUPPORTED;
            }
        });
        web.loadUrl("https://" + HOST + "/index.html");
    }

    private WebResourceResponse asset(String path) {
        String name = path == null || path.equals("/") ? "index.html" : path.substring(1);
        String type = name.endsWith(".html") ? "text/html" : name.endsWith(".js") ? "text/javascript"
                : name.endsWith(".css") ? "text/css" : "text/plain";
        try {
            return new WebResourceResponse(type, "utf-8", getAssets().open(name));
        } catch (IOException e) {
            return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", null,
                    new ByteArrayInputStream(new byte[0]));
        }
    }

    /** Calls a function in the page. Every argument is passed as a quoted string. */
    private void js(String fn, String... args) {
        StringBuilder s = new StringBuilder(fn).append('(');
        for (int i = 0; i < args.length; i++) {
            if (i > 0) s.append(',');
            s.append(args[i] == null ? "null" : JSONObject.quote(args[i]));
        }
        String code = s.append(')').toString();
        runOnUiThread(() -> web.evaluateJavascript(code, null));
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        web.evaluateJavascript("onBack()", handled -> {
            if (!"true".equals(handled)) finish();
        });
    }

    @Override
    protected void onResume() {
        super.onResume();
        js("window.onResume&&onResume");
    }

    @Override
    protected void onDestroy() {
        tts.shutdown();
        pool.shutdown();
        web.destroy();
        super.onDestroy();
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        Uri uri = result == RESULT_OK && data != null ? data.getData() : null;
        if (uri == null) return;
        String text = pendingSave;
        if (request == OPEN_DICT) {
            js("onDict", "busy");
            pool.execute(() -> {
                try {
                    addDictionary(uri);
                    js("onDict", "added");
                } catch (Exception e) {
                    js("onDict", "failed", String.valueOf(e.getMessage()));
                }
            });
            return;
        }
        pool.execute(() -> {
            try {
                if (request == OPEN) {
                    js("onFile", readFile(uri), null);
                } else if (request == SAVE && text != null) {
                    try (OutputStream out = getContentResolver().openOutputStream(uri, "wt")) {
                        out.write(text.getBytes(StandardCharsets.UTF_8));
                    }
                    js("onSaved");
                }
            } catch (Exception e) {
                js("onFile", null, String.valueOf(e.getMessage()));
            }
        });
    }

    private void addDictionary(Uri uri) throws IOException {
        String name = "dictionary";
        try (Cursor c = getContentResolver().query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst() && !c.isNull(0)) name = c.getString(0);
        }
        File copy = File.createTempFile("dict", ".tmp", getNoBackupFilesDir());
        try {
            try (InputStream in = getContentResolver().openInputStream(uri);
                 OutputStream out = new FileOutputStream(copy)) {
                byte[] b = new byte[65536];
                for (int n; (n = in.read(b)) > 0; ) out.write(b, 0, n);
            }
            custom.install(copy, name);
        } finally {
            copy.delete();
        }
    }

    /** Text files come back as they are. A Kobo database comes back as the exporter's JSON. */
    private String readFile(Uri uri) throws Exception {
        File copy = new File(getCacheDir(), "import.tmp");
        try {
            try (InputStream in = getContentResolver().openInputStream(uri);
                 OutputStream out = new FileOutputStream(copy)) {
                byte[] b = new byte[65536];
                for (int n; (n = in.read(b)) > 0; ) out.write(b, 0, n);
            }
            byte[] head = new byte[15];
            try (InputStream in = new java.io.FileInputStream(copy)) {
                if (in.read(head) == 15 && new String(head, StandardCharsets.US_ASCII).equals("SQLite format 3"))
                    return readKobo(copy);
            }
            if (copy.length() > MAX_BYTES) throw new IOException("That file is too large.");
            try (InputStream in = new java.io.FileInputStream(copy)) {
                return new String(readAll(in), StandardCharsets.UTF_8);
            }
        } finally {
            SQLiteDatabase.deleteDatabase(copy);
        }
    }

    private static String readKobo(File f) throws Exception {
        JSONArray words = new JSONArray();
        try (SQLiteDatabase db = SQLiteDatabase.openDatabase(f.getPath(), null,
                SQLiteDatabase.OPEN_READWRITE | SQLiteDatabase.NO_LOCALIZED_COLLATORS);
             Cursor c = db.rawQuery("SELECT w.*, (SELECT Title FROM content WHERE ContentID = w.VolumeId) AS Book"
                     + " FROM WordList w", null)) {
            while (c.moveToNext()) {
                words.put(new JSONObject()
                        .put("text", column(c, "Text"))
                        .put("book", column(c, "Book"))
                        .put("dict", column(c, "DictSuffix").replaceFirst("^-", ""))
                        .put("added", column(c, "DateCreated")));
            }
        }
        return new JSONObject().put("version", 1).put("words", words).toString();
    }

    private static String column(Cursor c, String name) {
        int i = c.getColumnIndex(name);
        return i < 0 || c.isNull(i) ? "" : c.getString(i);
    }

    private static byte[] readAll(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] b = new byte[16384];
        for (int n; (n = in.read(b)) > 0; ) {
            out.write(b, 0, n);
            if (out.size() > MAX_BYTES) throw new IOException("Response too large");
        }
        return out.toByteArray();
    }

    private final class Bridge {
        private final AtomicFile state = new AtomicFile(new File(getFilesDir(), "state.json"));

        @JavascriptInterface
        public synchronized String load() {
            try {
                return new String(state.readFully(), StandardCharsets.UTF_8);
            } catch (IOException e) {
                return "";
            }
        }

        @JavascriptInterface
        public synchronized boolean save(String json) {
            FileOutputStream out = null;
            try {
                out = state.startWrite();
                out.write(json.getBytes(StandardCharsets.UTF_8));
                state.finishWrite(out);
                return true;
            } catch (IOException e) {
                if (out != null) state.failWrite(out);
                return false;
            }
        }

        /** GET over HTTPS. Answers with onHttp(id, status, body); status 0 means no connection. */
        @JavascriptInterface
        public void get(String id, String url, String headers) {
            pool.execute(() -> {
                HttpURLConnection c = null;
                try {
                    if (!url.startsWith("https://")) throw new IOException("HTTPS only");
                    c = (HttpURLConnection) new URL(url).openConnection();
                    c.setConnectTimeout(10000);
                    c.setReadTimeout(15000);
                    c.setUseCaches(false);
                    JSONObject h = new JSONObject(headers);
                    for (Iterator<String> it = h.keys(); it.hasNext(); ) {
                        String k = it.next();
                        c.setRequestProperty(k, h.getString(k));
                    }
                    c.setInstanceFollowRedirects(!h.has("Authorization")); // never carry a password elsewhere
                    int status = c.getResponseCode();
                    InputStream in = status >= 400 ? c.getErrorStream() : c.getInputStream();
                    js("onHttp", id, String.valueOf(status),
                            in == null ? "" : new String(readAll(in), StandardCharsets.UTF_8));
                } catch (Exception e) {
                    js("onHttp", id, "0", String.valueOf(e.getMessage()));
                } finally {
                    if (c != null) c.disconnect();
                }
            });
        }

        @JavascriptInterface
        public String dictName() {
            return custom.name();
        }

        @JavascriptInterface
        public void dictRemove() {
            custom.remove();
        }

        /** Looks in the added dictionary. Answers through onHttp with {heads: [html], variants: [html]}. */
        @JavascriptInterface
        public void dictFind(String id, String word) {
            pool.execute(() -> {
                try {
                    CustomDictionary.Match m = custom.find(word);
                    js("onHttp", id, "200", new JSONObject().put("heads", new JSONArray(m.heads))
                            .put("variants", new JSONArray(m.variants)).toString());
                } catch (Exception e) {
                    js("onHttp", id, "0", String.valueOf(e.getMessage()));
                }
            });
        }

        /** Headwords in the added dictionary that start with the text, as a JSON list through onHttp. */
        @JavascriptInterface
        public void dictSuggest(String id, String text) {
            pool.execute(() -> {
                try {
                    js("onHttp", id, "200", new JSONArray(custom.suggest(text, 30)).toString());
                } catch (Exception e) {
                    js("onHttp", id, "0", String.valueOf(e.getMessage()));
                }
            });
        }

        @JavascriptInterface
        public void openDict() {
            runOnUiThread(() -> startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT)
                    .addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"), OPEN_DICT));
        }

        @JavascriptInterface
        public boolean speak(String text, float rate) {
            if (!ttsReady) return false;
            tts.setSpeechRate(rate);
            return tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "w") == TextToSpeech.SUCCESS;
        }

        /** Opens the word on Oxford's own website, in the browser. */
        @JavascriptInterface
        public boolean openOxford(String word) {
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(
                        "https://www.oxfordlearnersdictionaries.com/search/english/?q=" + Uri.encode(word))));
                return true;
            } catch (android.content.ActivityNotFoundException e) {
                return false;
            }
        }

        @JavascriptInterface
        public void openFile() {
            runOnUiThread(() -> startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT)
                    .addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"), OPEN));
        }

        @JavascriptInterface
        public void saveFile(String name, String text) {
            runOnUiThread(() -> {
                pendingSave = text;
                startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE).setType("application/json")
                        .putExtra(Intent.EXTRA_TITLE, name), SAVE);
            });
        }
    }
}
