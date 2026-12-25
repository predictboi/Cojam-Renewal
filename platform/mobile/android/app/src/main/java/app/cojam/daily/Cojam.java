package app.cojam.daily;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.URL;
import java.nio.charset.StandardCharsets;

import javax.net.ssl.HttpsURLConnection;

/** Network boundary for the public reader and Digital Asset Links verification. */
final class Cojam {
    static final String HOST = "cojam-daily-qa-6h.onrender.com";
    static final String ORIGIN = "https://" + HOST;
    static final String LOGIN = ORIGIN + "/login?topics=1";
    static final String DAILY = ORIGIN + "/topics/round.json";
    static final String LINKS = ORIGIN + "/.well-known/assetlinks.json";
    private static final String LOGIN_RELATION = "delegate_permission/common.get_login_creds";

    enum Destination { COJAM, BROWSER, BLOCKED }

    static Destination destination(String raw) {
        if (raw == null) return Destination.BLOCKED;
        try {
            URI uri = URI.create(raw);
            if (!"https".equalsIgnoreCase(uri.getScheme()) || uri.getHost() == null
                    || uri.getRawUserInfo() != null || uri.getPort() != -1 && uri.getPort() != 443) {
                return Destination.BLOCKED;
            }
            return HOST.equalsIgnoreCase(uri.getHost()) ? Destination.COJAM : Destination.BROWSER;
        } catch (IllegalArgumentException malformed) {
            return Destination.BLOCKED;
        }
    }

    static String fetch(String endpoint) throws IOException {
        if (!DAILY.equals(endpoint) && !LINKS.equals(endpoint)
                && !(destination(endpoint) == Destination.COJAM
                && endpoint.matches(java.util.regex.Pattern.quote(ORIGIN) + "/topics/round/world-[0-9]{4}-[0-9]{2}-[0-9]{2}[.]json"))) {
            throw new IOException("Unknown endpoint");
        }
        HttpsURLConnection connection = (HttpsURLConnection) new URL(endpoint).openConnection();
        connection.setUseCaches(false);
        connection.setInstanceFollowRedirects(false);
        connection.setRequestProperty("Accept", "application/json");
        int timeout = LINKS.equals(endpoint) ? 2000 : 8000;
        connection.setConnectTimeout(timeout);
        connection.setReadTimeout(timeout);
        try {
            if (connection.getResponseCode() != 200) throw new IOException("Unavailable");
            String type = connection.getContentType();
            if (type == null || !"application/json".equalsIgnoreCase(type.split(";")[0].trim())) {
                throw new IOException("Unexpected content type");
            }
            try (InputStream in = connection.getInputStream()) {
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                byte[] buffer = new byte[8192];
                int n;
                while ((n = in.read(buffer)) != -1) {
                    if (out.size() + n > 512 * 1024) throw new IOException("Oversize response");
                    out.write(buffer, 0, n);
                }
                return out.toString(StandardCharsets.UTF_8.name());
            }
        } finally {
            connection.disconnect();
        }
    }

    static boolean associated(String raw, String packageName, String fingerprint) throws JSONException {
        JSONArray entries = new JSONArray(raw);
        for (int i = 0; i < entries.length(); i++) {
            JSONObject entry = entries.optJSONObject(i);
            if (entry == null || !contains(entry.optJSONArray("relation"), LOGIN_RELATION)) continue;
            JSONObject target = entry.optJSONObject("target");
            if (target != null && "android_app".equals(target.optString("namespace"))
                    && packageName.equals(target.optString("package_name"))
                    && contains(target.optJSONArray("sha256_cert_fingerprints"), fingerprint)) return true;
        }
        return false;
    }

    private static boolean contains(JSONArray array, String exact) {
        if (array != null) for (int i = 0; i < array.length(); i++) {
            if (exact.equals(array.optString(i))) return true;
        }
        return false;
    }
}
