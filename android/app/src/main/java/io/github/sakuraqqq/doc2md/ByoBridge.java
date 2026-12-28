package io.github.sakuraqqq.doc2md;

import android.content.Context;
import com.getcapacitor.JSObject;
import com.getcapacitor.PluginCall;
import java.io.IOException;
import java.net.HttpURLConnection;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

// Activity 重建期间新旧插件可能同时存在。版本检查、密钥复用与提交必须共享临界区。
final class ByoBridge {
    private static final Object LOCK = new Object();
    private static final Map<String, ByoRequest> ACTIVE = new HashMap<>();
    private final Map<String, ByoRequest> owned = new HashMap<>();
    private final ExecutorService network = Executors.newCachedThreadPool();

    private ByoVault vault(Context context) {
        return new ByoVault(context.getNoBackupFilesDir(), new AndroidByoKeys());
    }

    private static JSONObject load(ByoVault vault) throws Exception {
        String raw = vault.read();
        return raw == null ? null : new JSONObject(raw);
    }

    private static boolean misplaced(JSONObject input, String key) throws JSONException {
        // 短串常见于域名和版本路径，只对长于掩码尾部的密钥作地址子串检查。
        return !key.isEmpty() && (key.equals(input.getString("model"))
            || (key.length() > 4 && input.getString("base").contains(key)));
    }

    private static JSObject view(JSONObject record) throws JSONException {
        if (record == null) return new JSObject().put("config", JSONObject.NULL);
        String key = ByoRequest.effectiveKey(record.getString("key"));
        if (misplaced(record, key)) throw new IllegalArgumentException();
        String hint = key.isEmpty() ? "" : "••••" + (key.length() > 4 ? key.substring(key.length() - 4) : "");
        JSObject config = new JSObject()
            .put("base", record.getString("base"))
            .put("model", record.getString("model"))
            .put("enabled", record.getBoolean("enabled"))
            .put("revision", record.getString("revision"))
            .put("hint", hint);
        return new JSObject().put("config", config);
    }

    void read(Context context, PluginCall call) {
        synchronized (LOCK) {
            try {
                JSONObject record = load(vault(context));
                if (call.getData().has("base")) {
                    // 保存前只答复是否误贴，不能把存量密钥交给页面做比较。
                    checkVersion(call, record);
                    String key = ByoRequest.effectiveKey(record.getString("key"));
                    call.resolve(new JSObject().put("misplaced", misplaced(call.getData(), key)));
                } else {
                    call.resolve(view(record));
                }
            } catch (Exception ignored) {
                call.reject("Configuration unavailable");
            }
        }
    }

    private static void checkVersion(PluginCall call, JSONObject record) throws JSONException {
        ByoRequest.checkRevision(call.getString("revision"), record == null ? null : record.getString("revision"));
    }

    private static JSONObject next(PluginCall call, JSONObject old) throws Exception {
        checkVersion(call, old);
        JSONObject input = call.getData();
        String target = input.getString("endpoint");
        ByoRequest.endpoint(target);
        String key;
        if (input.has("key")) {
            key = input.getString("key");
        } else {
            ByoRequest.checkTarget(old.getString("endpoint"), target);
            key = old.getString("key");
        }
        key = ByoRequest.effectiveKey(key);
        if (misplaced(input, key)) throw new IllegalArgumentException();
        return new JSONObject()
            .put("endpoint", target)
            .put("base", input.getString("base"))
            .put("model", input.getString("model"))
            .put("enabled", input.getBoolean("enabled"))
            .put("key", key)
            .put("revision", UUID.randomUUID().toString());
    }

    void write(Context context, PluginCall call) {
        synchronized (LOCK) {
            try {
                ByoVault vault = vault(context);
                JSONObject record = next(call, load(vault));
                cancelAll();
                vault.write(record.toString());
                call.resolve(view(record));
            } catch (Exception ignored) {
                call.reject("Configuration not saved");
            }
        }
    }

    void clear(Context context, PluginCall call) {
        synchronized (LOCK) {
            try {
                ByoVault vault = vault(context);
                if (!call.getBoolean("recover", false)) checkVersion(call, load(vault));
                cancelAll();
                vault.clear();
                call.resolve(new JSObject().put("cleared", true));
            } catch (Exception ignored) {
                call.reject("Configuration not cleared");
            }
        }
    }

    void request(Context context, PluginCall call) {
        synchronized (LOCK) {
            try {
                JSONObject record = load(vault(context));
                checkVersion(call, record);
                if (record == null || !record.getBoolean("enabled")) throw new IllegalStateException();
                String target = record.getString("endpoint");
                ByoRequest.checkTarget(target, call.getString("url"));
                String id = call.getData().getString("requestId");
                if (ACTIVE.containsKey(id) || network.isShutdown()) throw new IllegalStateException();
                URL url = ByoRequest.endpoint(target);
                ByoRequest req = new ByoRequest((HttpURLConnection) url.openConnection());
                String key = req.prepare(record.getString("key"));
                String body = call.getData().getJSONObject("data").toString();
                ACTIVE.put(id, req);
                owned.put(id, req);
                network.execute(() -> run(call, id, req, key, body));
            } catch (Exception ignored) {
                call.reject("Request unavailable");
            }
        }
    }

    // 只将 OCR 正文交给页面，丢弃响应头、错误体和服务端回显的凭据。
    private static JSObject result(ByoRequest req, int status, String key) throws Exception {
        JSObject response = new JSObject().put("status", status);
        if (status < 200 || status >= 300) return response;
        try {
            String raw = req.response();
            if (raw.trim().isEmpty()) return response.put("data", "");
            JSONObject message = new JSONObject(raw).getJSONArray("choices").getJSONObject(0).getJSONObject("message");
            Object content = message.opt("content");
            if (!(content instanceof String)) return response.put("data", "");
            ByoRequest.checkContent((String) content, key);
            JSONObject choice = new JSONObject().put("message", new JSONObject().put("content", content));
            return response.put("data", new JSONObject().put("choices", new JSONArray().put(choice)));
        } catch (JSONException ignored) {
            return response.put("data", "invalid");
        } catch (StackOverflowError | OutOfMemoryError ignored) {
            throw new IOException();
        }
    }

    private void run(PluginCall call, String id, ByoRequest req, String key, String body) {
        try {
            JSObject response = result(req, req.send(body), key);
            synchronized (LOCK) {
                if (ACTIVE.get(id) == req) call.resolve(response);
                else call.reject("Cancelled");
            }
        } catch (SocketTimeoutException ignored) {
            call.reject("Timeout", "SocketTimeoutException");
        } catch (Exception | StackOverflowError | OutOfMemoryError ignored) {
            call.reject("Request failed");
        } finally {
            synchronized (LOCK) {
                ACTIVE.remove(id, req);
                owned.remove(id, req);
            }
            req.cancel();
        }
    }

    void cancel(PluginCall call) {
        synchronized (LOCK) {
            ByoRequest req = ACTIVE.remove(call.getString("requestId"));
            if (req != null) req.cancel();
            call.resolve();
        }
    }

    private static void cancelAll() {
        for (ByoRequest req : ACTIVE.values()) req.cancel();
        ACTIVE.clear();
    }

    void close() {
        ArrayList<ByoRequest> detached = new ArrayList<>();
        synchronized (LOCK) {
            // 旧 Activity 销毁不应中断新页面的请求。
            for (Map.Entry<String, ByoRequest> entry : owned.entrySet()) {
                ByoRequest req = entry.getValue();
                if (ACTIVE.remove(entry.getKey(), req)) {
                    req.markCancelled();
                    detached.add(req);
                }
            }
            owned.clear();
            network.shutdownNow();
        }
        // 销毁回调可能在主线程，断连不占用该线程或跨实例的锁。
        if (!detached.isEmpty()) {
            new Thread(() -> {
                for (ByoRequest req : detached) req.cancel();
            }, "ByoDisconnect").start();
        }
    }
}
