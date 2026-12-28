package io.github.sakuraqqq.doc2md;

import static org.junit.Assert.*;

import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.UUID;
import org.json.JSONObject;
import org.junit.Test;

// 普通 JVM 的 android.jar 只有 JSON 桩，必须在有真实解析器的环境验证桥接投影。
public class ByoJsonTest {
    private static final String BASE = "https://example.com/v1";
    private static final String SPACE = "\ufeff\u00a0\u2007\u202f\u3000\t";
    private final String secret = UUID.randomUUID().toString();

    private JSObject input() {
        return new JSObject().put("base", BASE).put("model", "vision")
            .put("endpoint", BASE + "/chat/completions").put("enabled", true);
    }

    private JSONObject next(JSObject data, JSONObject old) throws Exception {
        Method next = ByoBridge.class.getDeclaredMethod("next", PluginCall.class, JSONObject.class);
        next.setAccessible(true);
        // 每笔提交使用独立输入，避免旧版本冲突抢在误贴检查前拒绝。
        data = new JSObject(data.toString());
        if (old != null) data.put("revision", old.getString("revision"));
        return (JSONObject) next.invoke(null, new PluginCall(null, null, null, null, data), old);
    }

    @Test public void migrateAndReuseTrimBeforeMasking() throws Exception {
        String padded = SPACE + secret + SPACE;
        JSONObject old = next(input().put("key", padded), null);
        assertTrue(secret.equals(old.getString("key")));
        old.put("key", padded);
        JSONObject reused = next(input().put("model", "other"), old);
        assertTrue(secret.equals(reused.getString("key")));
        Method view = ByoBridge.class.getDeclaredMethod("view", JSONObject.class);
        view.setAccessible(true);
        JSONObject result = (JSONObject) view.invoke(null, old);
        assertFalse(result.toString().contains(secret));
        assertTrue(result.getJSONObject("config").getString("hint").equals("••••" + secret.substring(secret.length() - 4)));
    }

    private void assertInvalid(JSObject data, JSONObject old) {
        InvocationTargetException error = assertThrows(InvocationTargetException.class, () -> next(data, old));
        assertEquals(IllegalArgumentException.class, error.getCause().getClass());
    }

    @Test public void misplacedNewAndReusedKeysRejectedBeforeWrite() throws Exception {
        JSONObject old = next(input().put("key", secret), null);
        for (JSObject data : new JSObject[] {
            input().put("model", secret), input().put("base", BASE + "/" + secret + "/..")
        }) {
            assertInvalid(data, old);
            assertInvalid(data.put("key", SPACE + secret), null);
        }
        assertTrue("v1".equals(next(input().put("key", "v1").put("model", "vision-v1"), null).getString("key")));
        assertInvalid(input().put("key", secret + "\n"), null);
        assertInvalid(input().put("key", "\r" + secret), null);
    }

    private static class Reply extends PluginCall {
        JSObject value;
        String error;
        Reply() { super(null, null, null, null, null); }
        @Override public void resolve(JSObject result) { value = result; }
        @Override public void reject(String reason) { error = reason; }
    }

    @SuppressWarnings("unchecked")
    private Reply run(int status, String raw, String key) throws Exception {
        ByoBridge bridge = new ByoBridge();
        Reply call = new Reply();
        HttpURLConnection mock = new HttpURLConnection(new URL(BASE)) {
            @Override public void connect() { fail(); }
            @Override public void disconnect() {}
            @Override public boolean usingProxy() { return false; }
            @Override public ByteArrayOutputStream getOutputStream() { return new ByteArrayOutputStream(); }
            @Override public int getResponseCode() throws IOException {
                if (status < 0) throw new IOException(secret);
                return status;
            }
            @Override public String getHeaderField(String name) { return secret; }
            @Override public ByteArrayInputStream getInputStream() {
                return new ByteArrayInputStream(raw.getBytes(StandardCharsets.UTF_8));
            }
            @Override public ByteArrayInputStream getErrorStream() { return getInputStream(); }
        };
        ByoRequest req = new ByoRequest(mock);
        String effective = req.prepare(SPACE + key + SPACE);
        assertTrue(key.equals(effective));
        String id = UUID.randomUUID().toString();
        java.lang.reflect.Field field = ByoBridge.class.getDeclaredField("ACTIVE");
        field.setAccessible(true);
        Map<String, ByoRequest> active = (Map<String, ByoRequest>) field.get(null);
        Method run = ByoBridge.class.getDeclaredMethod("run", PluginCall.class, String.class,
            ByoRequest.class, String.class, String.class);
        run.setAccessible(true);
        active.put(id, req);
        try {
            run.invoke(bridge, call, id, req, effective, "{}");
            assertFalse(active.containsKey(id));
            return call;
        } finally {
            active.remove(id);
            bridge.close();
        }
    }

    private String body(String text) {
        return "{\"choices\":[{\"message\":{\"content\":\"" + text + "\"}},"
            + "{\"message\":{\"content\":\"" + secret + "\"}}],\"usage\":{\"extra\":\"" + secret + "\"}}";
    }

    @Test public void onlyFirstDecodedContentCanReachPage() throws Exception {
        String safe = "OCR " + secret.substring(secret.length() - 4);
        for (String key : new String[] { secret, "", "xy" }) {
            Reply ok = run(200, body(safe), key);
            assertNull(ok.error);
            assertFalse(ok.value.toString().contains(secret));
            assertEquals(1, ok.value.getJSONObject("data").getJSONArray("choices").length());
            assertEquals(safe, ok.value.getJSONObject("data").getJSONArray("choices")
                .getJSONObject(0).getJSONObject("message").getString("content"));
        }
        for (String key : new String[] { secret, "xy" }) {
            String escaped = String.format("\\u%04x", (int) key.charAt(0)) + key.substring(1);
            for (String text : new String[] { key, escaped }) {
                Reply blocked = run(200, body("OCR " + text + " end"), key);
                assertNull(blocked.value);
                assertEquals("Request failed", blocked.error);
            }
        }
    }

    @Test public void errorsDropBodiesAndTransportDetails() throws Exception {
        for (int status : new int[] { 401, 403, 429, 500 }) {
            Reply reply = run(status, body(secret), secret);
            assertEquals(status, reply.value.getInt("status"));
            assertEquals(1, reply.value.length());
        }
        Reply html = run(200, "<html>" + secret + "</html>", secret);
        assertFalse(String.valueOf(html.value).contains(secret));
        assertTrue(html.error != null || "invalid".equals(html.value.getString("data")));
        assertEquals("Request failed", run(-1, "", secret).error);
    }
}
