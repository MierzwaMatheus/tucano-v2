package app.mmlo.tucano.widget;

import android.content.Context;
import android.content.SharedPreferences;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import org.json.JSONException;
import org.json.JSONObject;

final class Api {
    private static final int TIMEOUT_MS = 15_000;
    static final String TOKEN = "token";
    static final String VERIFIER = "verifier";
    static final String LIMITS = "limits";
    static final String SYNCED_AT = "syncedAt";

    private Api() {}

    static SharedPreferences store(Context context) {
        return context.getSharedPreferences("widget", Context.MODE_PRIVATE);
    }

    static boolean connect(Context context, String code) throws IOException, JSONException {
        String verifier = store(context).getString(VERIFIER, null);
        if (verifier == null) return false;
        JSONObject body = new JSONObject()
                .put("code", code)
                .put("verifier", verifier)
                .put("name", android.os.Build.MANUFACTURER + " " + android.os.Build.MODEL);
        HttpURLConnection request = open("/widget/token");
        try {
            request.setRequestMethod("POST");
            request.setDoOutput(true);
            request.setRequestProperty("Content-Type", "application/json");
            request.getOutputStream().write(body.toString().getBytes(StandardCharsets.UTF_8));
            if (request.getResponseCode() != 200) return false;
            String token = new JSONObject(read(request)).getString("token");
            store(context).edit().clear().putString(TOKEN, token).commit();
            return true;
        } finally {
            request.disconnect();
        }
    }

    static boolean refresh(Context context) {
        String token = store(context).getString(TOKEN, null);
        if (token == null) return true;
        HttpURLConnection request = null;
        try {
            request = open("/widget/limits");
            request.setRequestProperty("Authorization", "Bearer " + token);
            int status = request.getResponseCode();
            if (status == 401) {
                if (token.equals(store(context).getString(TOKEN, null)))
                    store(context).edit().clear().commit();
                return true;
            }
            if (status != 200) return false;
            String json = read(request);
            new JSONObject(json).getJSONArray("limits");
            if (!token.equals(store(context).getString(TOKEN, null))) return true;
            store(context).edit()
                    .putString(LIMITS, json)
                    .putLong(SYNCED_AT, System.currentTimeMillis())
                    .commit();
            return true;
        } catch (IOException | JSONException error) {
            return false;
        } finally {
            if (request != null) request.disconnect();
        }
    }

    private static HttpURLConnection open(String path) throws IOException {
        HttpURLConnection request = (HttpURLConnection) new URL(Config.API + path).openConnection();
        request.setConnectTimeout(TIMEOUT_MS);
        request.setReadTimeout(TIMEOUT_MS);
        request.setUseCaches(false);
        return request;
    }

    private static String read(HttpURLConnection request) throws IOException {
        try (InputStream in = request.getInputStream()) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            for (int count = in.read(buffer); count >= 0; count = in.read(buffer))
                out.write(buffer, 0, count);
            return out.toString("UTF-8");
        }
    }
}
