package app.schwa.words;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Enumeration;
import java.util.List;
import java.util.Locale;
import java.util.TreeSet;
import java.util.zip.GZIPInputStream;
import java.util.zip.ZipEntry;
import java.util.zip.ZipException;
import java.util.zip.ZipFile;

/**
 * One Kobo dictionary (dicthtml*.zip) that the user added. It stays zipped: words are grouped in it by
 * their first two letters, so a lookup unpacks one small part. Entries look like
 * {@code <w><p><a name="run" />...<var><variant name="ran"/></var></w>}.
 */
final class CustomDictionary {
    private static final int MAX_PART = 40 * 1024 * 1024, MAX_ENTRIES = 6;

    private final File dir;
    private String partName, part; // the last part used, because typing asks for the same one again and again

    CustomDictionary(File dir) {
        this.dir = dir;
    }

    static final class Match {
        final List<String> heads = new ArrayList<>(), variants = new ArrayList<>();
    }

    private File file() {
        File[] all = dir.listFiles((d, n) -> n.endsWith(".zip"));
        return all == null || all.length == 0 ? null : all[0];
    }

    /** The name of the added file, or "" when there is none. */
    synchronized String name() {
        File f = file();
        return f == null ? "" : f.getName();
    }

    synchronized void remove() {
        File[] all = dir.listFiles();
        if (all != null) for (File f : all) f.delete();
        partName = part = null;
    }

    /** Checks the file and moves it into place. The dictionary in use is kept if the new one is no good. */
    synchronized void install(File from, String name) throws IOException {
        check(from);
        String safe = name.replaceAll("[/\\\\\\p{Cntrl}]", "_").replaceFirst("(?i)\\.zip$", "");
        remove();
        if (!dir.isDirectory() && !dir.mkdirs() || !from.renameTo(new File(dir, safe + ".zip")))
            throw new IOException("It could not be saved on this phone.");
    }

    private static void check(File f) throws IOException {
        int seen = 0;
        try (ZipFile zip = new ZipFile(f)) {
            for (Enumeration<? extends ZipEntry> e = zip.entries(); e.hasMoreElements() && seen < 20; ) {
                ZipEntry entry = e.nextElement();
                if (!entry.getName().endsWith(".html")) continue;
                seen++;
                try (InputStream in = zip.getInputStream(entry)) {
                    int a = in.read(), b = in.read();
                    if (a != '<' && !(a == 0x1f && b == 0x8b))
                        throw new IOException("This dictionary is encrypted, so only a Kobo can read it.");
                }
            }
        } catch (ZipException e) {
            throw new IOException("It is not a zip file.");
        }
        if (seen == 0) throw new IOException("It is not a Kobo dictionary.");
    }

    synchronized Match find(String word) throws IOException {
        Match m = new Match();
        String k = key(word), t = k.isEmpty() ? "" : load(k);
        for (int i = t.indexOf("<w>"), end; i >= 0; i = end) {
            end = t.indexOf("<w>", i + 3);
            int stop = end < 0 ? t.length() : end;
            if (k.equals(key(nameAt(t, "<a name=\"", i, stop)))) {
                if (m.heads.size() < MAX_ENTRIES) m.heads.add(t.substring(i, stop));
            } else if (m.variants.size() < MAX_ENTRIES) {
                for (int v = i; (v = t.indexOf("<variant name=\"", v)) >= 0 && v < stop; v++) {
                    if (!k.equals(key(nameAt(t, "<variant name=\"", v, stop)))) continue;
                    m.variants.add(t.substring(i, stop));
                    break;
                }
            }
        }
        return m;
    }

    /** Headwords that start with the text, in order. */
    synchronized Collection<String> suggest(String text, int max) throws IOException {
        TreeSet<String> out = new TreeSet<>(String.CASE_INSENSITIVE_ORDER);
        String k = key(text), t = k.length() < 2 ? "" : load(k);
        for (int i = 0; (i = t.indexOf("<a name=\"", i)) >= 0; i++) {
            String name = nameAt(t, "<a name=\"", i, t.length());
            if (!key(name).startsWith(k)) continue;
            out.add(name);
            if (out.size() > max) out.pollLast();
        }
        return out;
    }

    private static String nameAt(String t, String tag, int from, int stop) {
        int i = t.indexOf(tag, from);
        if (i < 0 || i >= stop) return "";
        i += tag.length();
        int end = t.indexOf('"', i);
        return end < 0 ? "" : t.substring(i, end).replace("&quot;", "\"").replace("&#39;", "'")
                .replace("&lt;", "<").replace("&gt;", ">").replace("&amp;", "&");
    }

    private static String key(String s) {
        return Normalizer.normalize(s, Normalizer.Form.NFC).replace('\u2019', '\'').toLowerCase(Locale.ROOT).trim();
    }

    /** Kobo's rule: the first two letters, filled up with "a"; "11" when either one is not a letter. */
    static String partFor(String key) {
        int n = key.codePointCount(0, key.length());
        String p = key.substring(0, key.offsetByCodePoints(0, Math.min(2, n))).trim();
        while (p.codePointCount(0, p.length()) < 2) p += "a";
        return p.codePoints().allMatch(Character::isLetter) ? p : "11";
    }

    private String load(String key) throws IOException {
        String name = partFor(key);
        if (name.equals(partName)) return part;
        File f = file();
        if (f == null) return "";
        partName = part = null; // let go of the old part before unpacking the next
        String text = "";
        try (ZipFile zip = new ZipFile(f)) {
            ZipEntry e = zip.getEntry(name + ".html");
            if (e != null) try (InputStream in = zip.getInputStream(e)) {
                byte[] b = read(in);
                if (b.length > 1 && b[0] == 0x1f && b[1] == (byte) 0x8b)
                    b = read(new GZIPInputStream(new ByteArrayInputStream(b)));
                text = new String(b, StandardCharsets.UTF_8);
            }
        }
        part = text;
        partName = name;
        return text;
    }

    private static byte[] read(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] b = new byte[65536];
        for (int n; (n = in.read(b)) > 0; ) {
            out.write(b, 0, n);
            if (out.size() > MAX_PART) throw new IOException("That part of the dictionary is too large.");
        }
        return out.toByteArray();
    }
}
