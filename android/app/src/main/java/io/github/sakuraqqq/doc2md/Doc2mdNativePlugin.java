package io.github.sakuraqqq.doc2md;

import android.app.Activity;
import android.content.pm.ApplicationInfo;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.util.Log;
import android.view.HapticFeedbackConstants;
import android.webkit.WebView;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.ByteBuffer;
import java.nio.CharBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.CoderResult;
import java.security.MessageDigest;
import java.nio.charset.CharsetDecoder;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.Executor;
import java.util.concurrent.Executors;

// MainActivity 注册此插件后，网页通过 Capacitor.Plugins.Doc2mdNative 调用。
// WebView 不接管下载链接。文本直接写入 Downloads，ZIP 等二进制文件分块传输。
@CapacitorPlugin(name = "Doc2mdNative")
public class Doc2mdNativePlugin extends Plugin {

    private static final String TAG = "Doc2mdNative";
    private static Doc2mdNativePlugin themeInstance = null;
    // API 29+ 的 MediaStore 和 24-28 的公共目录写入共用 Download/WenZhuanMD/。
    private static final String DOWNLOAD_SUBDIR = "WenZhuanMD";

    // 整包转 Base64 会在网页和原生端同时占用多份内存。每个插件实例只维护一个分块写入会话。
    private OutputStream binOut;
    private Uri binUri;
    private File binFile;
    private String binName;
    private long binBytes;

    @Override
    public void load() {
        themeInstance = this;
        shares = new ShareInbox<>(new File(getContext().getCacheDir(), "incoming"), SHARE_READS, SHARE_CLEANUP,
                seq -> bridge.execute(() -> notifyListeners("doc2mdShare", new JSObject().put("seq", seq), false)));
        // 冷启动时先在后台读取。Capacitor 还可能把启动 Intent 转给 handleOnNewIntent，由 startOpenRead 去重。
        try {
            Activity act = getActivity();
            startOpenRead(act == null ? null : act.getIntent());
        } catch (Throwable t) {
            Log.w(TAG, "PENDING_LAUNCH_FAIL " + t);
        }
    }

    @PluginMethod
    public void getLanguage(PluginCall call) {
        getActivity().runOnUiThread(() -> call.resolve(AppLanguage.snapshot(getActivity())));
    }

    @PluginMethod
    public void setLanguage(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            try {
                AppLanguage.apply(getActivity(), call.getString("choice"));
                call.resolve();
            } catch (RuntimeException e) {
                call.reject("language_unavailable");
            }
        });
    }

    @Override
    protected void handleOnConfigurationChanged(android.content.res.Configuration config) {
        notifyListeners("languageChanged", new JSObject());
    }

    @Override
    protected void handleOnResume() {
        notifyListeners("languageChanged", new JSObject());
    }

    private final ByoBridge byo = new ByoBridge();

    @PluginMethod
    public void readByo(PluginCall call) {
        byo.read(getContext(), call);
    }

    @PluginMethod
    public void writeByo(PluginCall call) {
        byo.write(getContext(), call);
    }

    @PluginMethod
    public void clearByo(PluginCall call) {
        byo.clear(getContext(), call);
    }

    @PluginMethod
    public void requestByo(PluginCall call) {
        byo.request(getContext(), call);
    }

    @PluginMethod
    public void cancelByo(PluginCall call) {
        byo.cancel(call);
    }

    // 用于确认插件是否已注册到桥。
    @PluginMethod
    public void echo(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("msg", call.getString("msg", ""));
        ret.put("sdkInt", Build.VERSION.SDK_INT);
        ret.put("pkg", getContext().getPackageName());
        ret.put("plugin", "Doc2mdNative");
        ret.put("impl", "stage0-skeleton");
        call.resolve(ret);
    }

    // 部分 WebView 切回浅色后仍报告深色，跟随系统时以 Activity 的 uiMode 为准。
    private JSObject readSystemTheme() {
        JSObject ret = new JSObject();
        Activity activity = getActivity();
        Context ctx = getContext();
        android.content.res.Configuration cfg =
                (activity != null ? activity.getResources() : ctx.getResources()).getConfiguration();
        boolean night = (cfg.uiMode & android.content.res.Configuration.UI_MODE_NIGHT_MASK)
                == android.content.res.Configuration.UI_MODE_NIGHT_YES;
        boolean isLightTheme = true;
        try {
            android.util.TypedValue tv = new android.util.TypedValue();
            if (activity != null && activity.getTheme().resolveAttribute(android.R.attr.isLightTheme, tv, true)) {
                isLightTheme = tv.data != 0;
            }
        } catch (Exception ignored) {
            // 主题属性不可解析时以 uiMode 为准
        }
        ret.put("theme", night ? "dark" : "light");
        ret.put("uiMode", cfg.uiMode);
        ret.put("isLightTheme", isLightTheme);
        ret.put("source", activity != null ? "activity" : "context");
        return ret;
    }

    // 系统外观变化时由 MainActivity 通知已订阅的网页。
    public static void publishSystemTheme() {
        Doc2mdNativePlugin p = themeInstance;
        if (p == null) return;
        try {
            JSObject data = p.readSystemTheme();
            Log.i("Doc2mdTheme", "publishSystemTheme " + data.toString());
            p.notifyListeners("systemThemeChanged", data, true);
        } catch (Exception e) {
            Log.w("Doc2mdTheme", "publishSystemTheme failed " + e);
        }
    }

    @PluginMethod
    public void getSystemTheme(PluginCall call) {
        JSObject ret = readSystemTheme();
        Log.i("Doc2mdTheme", "getSystemTheme " + ret.toString());
        call.resolve(ret);
    }

    // WebView.performHapticFeedback(KEYBOARD_TAP) 无需权限，也遵守系统的触摸反馈开关。
    @PluginMethod
    public void haptic(PluginCall call) {
        final int effect = HapticFeedbackConstants.KEYBOARD_TAP;
        final String effectName = "KEYBOARD_TAP(" + effect + ")";
        final Activity act = getActivity();
        final WebView webView = (bridge == null) ? null : bridge.getWebView();
        if (act == null || webView == null) {
            String msg = "effect=" + effectName + " enabled=false performed=false reason=null_view";
            Log.i("Doc2mdHaptic", msg);
            raceLog("HAPTIC " + msg);
            JSObject ret = new JSObject();
            ret.put("performed", false);
            ret.put("enabled", false);
            ret.put("effect", "KEYBOARD_TAP");
            call.resolve(ret);
            return;
        }
        try {
            act.runOnUiThread(() -> {
                boolean enabled = false;
                boolean performed = false;
                try {
                    enabled = webView.isHapticFeedbackEnabled();
                    performed = webView.performHapticFeedback(effect);
                } catch (Throwable t) {
                    Log.w("Doc2mdHaptic", "effect=" + effectName + " error=" + t);
                    raceLog("HAPTIC effect=" + effectName + " error=" + t);
                }
                String msg = "effect=" + effectName + " enabled=" + enabled + " performed=" + performed;
                Log.i("Doc2mdHaptic", msg);
                raceLog("HAPTIC " + msg);
                JSObject ret = new JSObject();
                ret.put("performed", performed);
                ret.put("enabled", enabled);
                ret.put("effect", "KEYBOARD_TAP");
                call.resolve(ret);
            });
        } catch (Throwable t) {
            Log.w("Doc2mdHaptic", "effect=" + effectName + " dispatch_error=" + t);
            JSObject ret = new JSObject();
            ret.put("performed", false);
            ret.put("enabled", false);
            ret.put("effect", "KEYBOARD_TAP");
            call.resolve(ret);
        }
    }

    // 通过系统文件选择器请求所选 URI 的读取授权，无需申请整个存储空间的访问权限。
    @PluginMethod
    public void pickFile(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("*/*");
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        startActivityForResult(call, intent, "pickFileResult");
    }

    @ActivityCallback
    private void pickFileResult(PluginCall call, ActivityResult result) {
        if (call == null) {
            return;
        }
        Intent data = result.getData();
        Uri uri = (data == null) ? null : data.getData();
        if (result.getResultCode() != Activity.RESULT_OK || uri == null) {
            call.reject("cancelled or no file selected");
            return;
        }
        JSObject ret = new JSObject();
        ret.put("uri", uri.toString());
        ContentResolver cr = getContext().getContentResolver();
        Cursor cursor = null;
        try {
            cursor = cr.query(uri, null, null, null, null);
            if (cursor != null && cursor.moveToFirst()) {
                int nameIdx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                int sizeIdx = cursor.getColumnIndex(OpenableColumns.SIZE);
                if (nameIdx >= 0 && !cursor.isNull(nameIdx)) {
                    ret.put("name", cursor.getString(nameIdx));
                }
                if (sizeIdx >= 0 && !cursor.isNull(sizeIdx)) {
                    ret.put("size", cursor.getLong(sizeIdx));
                }
            }
        } catch (Exception e) {
            ret.put("metaError", String.valueOf(e.getMessage()));
        } finally {
            if (cursor != null) {
                cursor.close();
            }
        }
        ret.put("note", "SAF content:// URI (read grant is valid for this session)");
        call.resolve(ret);
    }

    // 提供方报告大小超过 50 MiB 时拒绝打开。大小未知时仍读取预览，读满 16 MiB 就标记截断。
    // 过桥预览另限 4 Mi 个 UTF-16 码元，下载原文时从原 URI 流式读取到文件末尾。
    private static final long MAX_OPEN_BYTES = 50L * 1024 * 1024;
    private static final int MAX_PREVIEW_CHARS = 4 * 1024 * 1024;
    private static final int PREVIEW_READ_BYTES = 16 * 1024 * 1024;
    // 复制上限按 UTF-8 字节数计算，超限时仍可下载原文。
    private static final int COPY_MAX_BYTES = 1024 * 1024;
    private final Object openLock = new Object();
    private JSObject pendingOpen;
    private boolean openReading;
    private String openRequestKey;
    private int openSeq;
    private Uri pendingUri;
    private String pendingName;
    private String pendingMime;
    private long pendingSize;
    private boolean pendingSizeKnown;
    private boolean pendingTruncated;
    private String pendingPreviewText;

    // 慢 provider 仍在退出时，后一批可立即读取。清理独立排队，不占桥线程。
    private static final Executor SHARE_READS = Executors.newFixedThreadPool(2);
    private static final Executor SHARE_CLEANUP = Executors.newSingleThreadExecutor();
    private ShareInbox<Uri> shares;

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        if (ShareIntent.isIncoming(intent, getContext().getContentResolver())) {
            shares.start(ShareIntent.incoming(intent, getContext().getContentResolver()),
                    new ShareIntent(getContext().getContentResolver()));
        } else {
            startOpenRead(intent);
        }
    }

    @PluginMethod
    public void consumePendingShare(PluginCall call) {
        ShareInbox.Result result = shares.take();
        JSObject out = new JSObject();
        if (result != null) {
            out.put("seq", result.seq());
            out.put("reading", result.reading());
            if (result.error() != null) out.put("error", result.error());
            JSArray files = new JSArray();
            for (ShareInbox.Entry item : result.files()) {
                files.put(new JSObject().put("name", item.name()).put("size", item.size())
                        .put("path", item.file().getAbsolutePath()));
            }
            out.put("files", files);
        }
        call.resolve(out);
    }

    @PluginMethod
    public void releaseShare(PluginCall call) {
        shares.release(call.getInt("seq", -1)).whenComplete((deleted, error) -> {
            if (error == null && Boolean.TRUE.equals(deleted)) call.resolve();
            else call.reject("cleanup");
        });
    }

    // 冷启动和热启动可能送来同一 URI。只在读取中或结果尚未取走时去重。
    // 慢读可能比新请求更晚完成，只有 openSeq 最新的请求才能写回。
    // 切换文件时在 openLock 内清除旧的预览、复制和下载状态。新操作不会读到上一份文件，已取快照的下载不受影响。
    private void startOpenRead(Intent intent) {
        if (intent == null || !Intent.ACTION_VIEW.equals(intent.getAction()) || intent.getData() == null) {
            return;
        }
        // 可转换的 VIEW（微信等“用其他应用打开”的 PDF/Office/图片/HTML）走分享批处理，不进入文本预览。
        if (ShareIntent.openConvertible(intent, getContext().getContentResolver())) {
            return;
        }
        final String key = intent.getData().toString();
        final int seq;
        synchronized (openLock) {
            if (key.equals(openRequestKey) && (openReading || pendingOpen != null)) {
                return;
            }
            openRequestKey = key;
            openReading = true;
            openSeq += 1;
            seq = openSeq;
            pendingOpen = null;
            clearActionStateLocked();
            raceLog("OPEN_REQUEST seq=" + seq + " name=" + shortUri(intent.getData()));
        }
        // 在后台读取，页面启动时若仍在读取会稍后再取结果。
        new Thread(() -> {
            JSObject data = null;
            try {
                data = readOpenIntent(intent, seq);
            } catch (Throwable t) {
                Log.w(TAG, "OPEN_INTENT_FAIL " + t);
            }
            boolean latest;
            boolean okPayload = data != null && data.has("text") && !data.has("error");
            synchronized (openLock) {
                latest = seq == openSeq;
                if (latest) {
                    raceLog("OPEN_COMMIT seq=" + seq + " name=" + shortUri(intent.getData())
                            + " ok=" + okPayload);
                    pendingOpen = data;
                    if (okPayload) {
                        pendingUri = Uri.parse(data.optString("uri", ""));
                        pendingName = data.optString("name", null);
                        pendingMime = data.optString("mime", null);
                        pendingSize = data.optLong("size", -1);
                        pendingSizeKnown = data.optBoolean("sizeKnown", false);
                        pendingTruncated = data.optBoolean("truncated", false);
                        pendingPreviewText = data.optString("text", null);
                    } else {
                        clearActionStateLocked();
                    }
                    openReading = false;
                } else {
                    raceLog("OPEN_DROP seq=" + seq + " reason=stale name=" + shortUri(intent.getData()));
                }
            }
            if (latest && data != null) {
                final JSObject ping = new JSObject();
                ping.put("pending", true);
                try {
                    getActivity().runOnUiThread(() -> notifyListeners("doc2mdOpen", ping, false));
                } catch (Throwable ignored) {
                }
            }
        }, "doc2md-open").start();
    }

    private boolean isDebuggable() {
        try {
            return (getContext().getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        } catch (Exception e) {
            return false;
        }
    }

    // 部分设备会丢失应用日志，调试版另存文件打开顺序。正式包不记录。
    private void raceLog(String line) {
        if (!isDebuggable()) {
            return;
        }
        try {
            File dir = getContext().getExternalFilesDir("race");
            if (dir == null) {
                return;
            }
            if (!dir.exists() && !dir.mkdirs()) {
                return;
            }
            File f = new File(dir, "native.log");
            try (FileOutputStream os = new FileOutputStream(f, true)) {
                os.write((System.currentTimeMillis() + " " + line + "\n").getBytes(StandardCharsets.UTF_8));
            }
        } catch (Exception ignored) {
        }
    }

    private static String shortUri(Uri uri) {
        if (uri == null) {
            return "";
        }
        String last = uri.getLastPathSegment();
        String q = uri.getQueryParameter("name");
        return q != null ? q : (last == null ? "?" : last);
    }

    // 调用方须持有 openLock。新请求和读取失败都要清除旧的复制、下载状态。
    private void clearActionStateLocked() {
        pendingUri = null;
        pendingName = null;
        pendingMime = null;
        pendingSize = -1;
        pendingSizeKnown = false;
        pendingTruncated = false;
        pendingPreviewText = null;
    }

    // 冷启动时网页可能错过通知，启动后主动取一次。热启动由 doc2mdOpen 通知，结果取走即清。
    @PluginMethod
    public void consumePendingOpen(PluginCall call) {
        JSObject out;
        boolean reading;
        synchronized (openLock) {
            out = pendingOpen;
            pendingOpen = null;
            reading = openReading;
        }
        if (out == null) {
            JSObject none = new JSObject();
            none.put("pending", false);
            none.put("reading", reading);
            call.resolve(none);
            return;
        }
        call.resolve(out);
    }

    private JSObject readOpenIntent(Intent intent, int seq) {
        if (intent == null || !Intent.ACTION_VIEW.equals(intent.getAction())) {
            return null;
        }
        Uri uri = intent.getData();
        if (uri == null) {
            return null;
        }
        JSObject ret = new JSObject();
        ret.put("pending", true);
        ret.put("seq", seq);
        ret.put("uri", uri.toString());
        ContentResolver cr = getContext().getContentResolver();
        String name = null;
        long size = -1;
        Cursor cursor = null;
        try {
            cursor = cr.query(uri, null, null, null, null);
            if (cursor != null && cursor.moveToFirst()) {
                int nameIdx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                int sizeIdx = cursor.getColumnIndex(OpenableColumns.SIZE);
                if (nameIdx >= 0 && !cursor.isNull(nameIdx)) {
                    name = cursor.getString(nameIdx);
                }
                if (sizeIdx >= 0 && !cursor.isNull(sizeIdx)) {
                    size = cursor.getLong(sizeIdx);
                }
            }
        } catch (Exception e) {
            Log.w(TAG, "OPEN_QUERY_FAIL " + e);
        } finally {
            if (cursor != null) {
                cursor.close();
            }
        }
        if (name == null || name.isEmpty()) {
            name = uri.getLastPathSegment();
        }
        if (name == null || name.isEmpty()) {
            name = "opened.md";
        }
        ret.put("name", name);
        String mime = null;
        try {
            mime = cr.getType(uri);
        } catch (Exception e) {
            Log.w(TAG, "OPEN_MIME_FAIL " + e);
        }
        ret.put("mime", mime == null ? "" : mime);
        if (size > MAX_OPEN_BYTES) {
            ret.put("size", size);
            ret.put("error", "too_large");
            return ret;
        }
        byte[] bytes;
        try {
            bytes = readPrefix(cr, uri, PREVIEW_READ_BYTES);
        } catch (SecurityException e) {
            ret.put("error", "no_access");
            return ret;
        } catch (Exception e) {
            Log.w(TAG, "OPEN_READ_FAIL " + e);
            ret.put("error", "read_failed");
            return ret;
        }
        if (bytes == null) {
            ret.put("error", "read_failed");
            return ret;
        }
        if (bytes.length == 0) {
            ret.put("size", 0);
            ret.put("error", "empty");
            return ret;
        }
        boolean moreBytes = size < 0 ? bytes.length >= PREVIEW_READ_BYTES : size > bytes.length;
        String text;
        try {
            text = decodeUtf8(bytes, !moreBytes);
        } catch (CharacterCodingException e) {
            ret.put("error", "binary");
            return ret;
        }
        if (text.indexOf((char) 0) >= 0) {
            ret.put("error", "binary");
            return ret;
        }
        int chars = text.length();
        boolean truncated = moreBytes || chars > MAX_PREVIEW_CHARS;
        String preview = text;
        if (chars > MAX_PREVIEW_CHARS) {
            preview = text.substring(0, MAX_PREVIEW_CHARS);
            if (preview.length() > 0) {
                char last = preview.charAt(preview.length() - 1);
                if (last >= 0xD800 && last <= 0xDBFF) {
                    preview = preview.substring(0, preview.length() - 1);
                }
            }
        }
        long sizeOut = size > 0 ? size : bytes.length;
        ret.put("size", sizeOut);
        ret.put("sizeKnown", size > 0);
        ret.put("truncated", truncated);
        ret.put("chars", chars);
        ret.put("previewChars", preview.length());
        ret.put("text", preview);
        int bytesSent = preview.getBytes(StandardCharsets.UTF_8).length;
        Log.i(TAG, "OPEN_PREVIEW thread=" + Thread.currentThread().getName()
                + " bytes_read=" + bytes.length + " chars=" + chars
                + " bytes_sent=" + bytesSent + " chars_sent=" + preview.length()
                + " truncated=" + truncated);
        return ret;
    }

    // 从原 URI 流式保存全文。源文件大小已知时核对写入字节数，未知时只返回实际写入量。
    @PluginMethod
    public void savePendingOriginal(PluginCall call) {
        final Uri uri;
        final String name;
        final String mime;
        final long expected;
        final boolean sizeKnown;
        synchronized (openLock) {
            uri = pendingUri;
            name = pendingName;
            mime = pendingMime;
            expected = pendingSize;
            sizeKnown = pendingSizeKnown;
        }
        if (uri == null) {
            call.reject(AppLanguage.text(getActivity(), R.string.expired), "no_pending_file");
            return;
        }
        new Thread(() -> {
            try {
                String[] actual = new String[1];
                long bytes = copyUriToDownloads(uri, name == null ? "opened.md" : name, mime,
                        sizeKnown ? expected : -1, actual);
                JSObject r = new JSObject();
                r.put("bytes", bytes);
                r.put("expected", sizeKnown ? expected : -1);
                r.put("filename", actual[0] != null ? actual[0] : name);
                raceLog("SAVE_ORIGINAL name=" + shortUri(uri) + " filename=" + actual[0]
                        + " bytes=" + bytes + " expected=" + (sizeKnown ? expected : -1) + " pendingCleared=1");
                call.resolve(r);
            } catch (Exception e) {
                Log.w(TAG, "SAVE_ORIGINAL_FAIL " + e);
                raceLog("SAVE_ORIGINAL_FAIL name=" + shortUri(uri) + " reason=" + e.getMessage());
                call.reject(AppLanguage.text(getActivity(), R.string.save_failed));
            }
        }, "doc2md-save").start();
    }

    // 仅调试版记录查看器状态，以便对照原生读取顺序。
    @PluginMethod
    public void raceViewerState(PluginCall call) {
        if (!isDebuggable()) {
            call.resolve();
            return;
        }
        String name = call.getString("name", "");
        String mode = call.getString("mode", "");
        boolean truncated = Boolean.TRUE.equals(call.getBoolean("truncated", false));
        raceLog("VIEWER_STATE name=" + name + " mode=" + mode + " truncated=" + truncated);
        call.resolve();
    }

    // 仅复制完整且不超过 1 MiB 的文本。预览被截断或超限时正常返回 copied=false，写入后再读回核对。
    @PluginMethod
    public void copyPendingOriginal(PluginCall call) {
        String text;
        boolean truncated;
        Uri actionUri;
        synchronized (openLock) {
            text = pendingPreviewText;
            truncated = pendingTruncated;
            actionUri = pendingUri;
        }
        JSObject r = new JSObject();
        if (text == null) {
            r.put("copied", false);
            r.put("reason", "no_pending");
            call.resolve(r);
            return;
        }
        if (truncated) {
            r.put("copied", false);
            r.put("reason", "too_large");
            call.resolve(r);
            return;
        }
        int bytes = text.getBytes(StandardCharsets.UTF_8).length;
        if (bytes > COPY_MAX_BYTES) {
            r.put("copied", false);
            r.put("reason", "too_large");
            r.put("bytes", bytes);
            call.resolve(r);
            return;
        }
        try {
            ClipboardManager cm = (ClipboardManager) getContext().getSystemService(Context.CLIPBOARD_SERVICE);
            cm.setPrimaryClip(ClipData.newPlainText("doc2md", text));
            boolean verified = false;
            try {
                ClipData clip = cm.getPrimaryClip();
                if (clip != null && clip.getItemCount() > 0) {
                    CharSequence pasted = clip.getItemAt(0).getText();
                    verified = pasted != null && text.contentEquals(pasted);
                }
            } catch (Exception ignored) {
            }
            r.put("copied", true);
            r.put("verified", verified);
            r.put("chars", text.length());
            raceLog("COPY_ORIGINAL name=" + shortUri(actionUri) + " chars=" + text.length() + " verified=" + verified);
            raceLog("CLIP_SHA=" + sha256Hex(text));
            call.resolve(r);
        } catch (Exception e) {
            r.put("copied", false);
            r.put("reason", "failed");
            call.resolve(r);
        }
    }

    private long copyUriToDownloads(Uri src, String name, String mime, long expected, String[] actualName)
            throws Exception {
        ContentResolver cr = getContext().getContentResolver();
        InputStream in = cr.openInputStream(src);
        if (in == null) {
            throw new Exception("openInputStream returned null");
        }
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentValues values = new ContentValues();
                values.put(MediaStore.Downloads.DISPLAY_NAME, name);
                values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/" + DOWNLOAD_SUBDIR);
                values.put(MediaStore.Downloads.MIME_TYPE,
                        mime == null || mime.isEmpty() ? "application/octet-stream" : mime);
                values.put(MediaStore.Downloads.IS_PENDING, 1);
                Uri target = cr.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                if (target == null) {
                    throw new Exception("MediaStore insert returned null");
                }
                try {
                    OutputStream out = cr.openOutputStream(target);
                    if (out == null) {
                        throw new Exception("openOutputStream returned null");
                    }
                    long bytes = 0;
                    try {
                        byte[] buf = new byte[64 * 1024];
                        int n;
                        while ((n = in.read(buf)) != -1) {
                            out.write(buf, 0, n);
                            bytes += n;
                        }
                    } finally {
                        try {
                            out.close();
                        } catch (Exception ignored) {
                        }
                    }
                    if (expected >= 0 && bytes != expected) {
                        throw new Exception("size mismatch: written=" + bytes + " expected=" + expected);
                    }
                    ContentValues done = new ContentValues();
                    done.put(MediaStore.Downloads.IS_PENDING, 0);
                    if (cr.update(target, done, null, null) <= 0) {
                        throw new Exception("update IS_PENDING failed");
                    }
                    String real = queryDisplayName(cr, target);
                    actualName[0] = real == null ? "" : real;
                    return bytes;
                } catch (Exception e) {
                    // 保存失败时回滚，避免留下半截文件或待发布的记录。
                    try {
                        cr.delete(target, null, null);
                    } catch (Exception ignored) {
                    }
                    throw e;
                }
            }
            File dir = new File(
                    Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), DOWNLOAD_SUBDIR);
            if (!dir.exists() && !dir.mkdirs()) {
                throw new Exception("mkdirs failed");
            }
            File f = new File(dir, name);
            long bytes = 0;
            try {
                OutputStream out = new FileOutputStream(f);
                try {
                    byte[] buf = new byte[64 * 1024];
                    int n;
                    while ((n = in.read(buf)) != -1) {
                        out.write(buf, 0, n);
                        bytes += n;
                    }
                } finally {
                    try {
                        out.close();
                    } catch (Exception ignored) {
                    }
                }
                if (expected >= 0 && bytes != expected) {
                    throw new Exception("size mismatch: written=" + bytes + " expected=" + expected);
                }
            } catch (Exception e) {
                if (f.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    f.delete();
                }
                throw e;
            }
            actualName[0] = name;
            return bytes;
        } finally {
            try {
                in.close();
            } catch (Exception ignored) {
            }
        }
    }

    // 原文下载后回查系统分配的显示名，重名时可能与请求名不同。查不到就返回 null。
    private String queryDisplayName(ContentResolver cr, Uri uri) {
        Cursor c = null;
        try {
            c = cr.query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null);
            if (c != null && c.moveToFirst()) {
                String n = c.getString(0);
                if (n != null && !n.isEmpty()) {
                    return n;
                }
            }
        } catch (Exception ignored) {
        } finally {
            if (c != null) {
                c.close();
            }
        }
        return null;
    }

    private static String sha256Hex(String text) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] d = md.digest(text.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder();
            for (byte b : d) {
                sb.append(String.format("%02x", b & 0xff));
            }
            return sb.toString();
        } catch (Exception e) {
            return "ERR";
        }
    }

    private byte[] readPrefix(ContentResolver cr, Uri uri, int limit) throws Exception {
        InputStream in = cr.openInputStream(uri);
        if (in == null) {
            throw new Exception("openInputStream returned null");
        }
        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[16 * 1024];
            int n;
            while (out.size() < limit) {
                int want = Math.min(buf.length, limit - out.size());
                n = in.read(buf, 0, want);
                if (n == -1) {
                    break;
                }
                out.write(buf, 0, n);
            }
            return out.toByteArray();
        } finally {
            try {
                in.close();
            } catch (Exception ignored) {
            }
        }
    }

    private String decodeUtf8(byte[] bytes, boolean endOfInput) throws CharacterCodingException {
        CharsetDecoder dec = StandardCharsets.UTF_8.newDecoder()
                .onMalformedInput(CodingErrorAction.REPORT)
                .onUnmappableCharacter(CodingErrorAction.REPORT);
        ByteBuffer in = ByteBuffer.wrap(bytes);
        CharBuffer out = CharBuffer.allocate(Math.max(16, bytes.length + 16));
        while (true) {
            CoderResult r = dec.decode(in, out, endOfInput);
            if (r.isOverflow()) {
                CharBuffer bigger = CharBuffer.allocate(out.capacity() * 2);
                out.flip();
                bigger.put(out);
                out = bigger;
                continue;
            }
            if (r.isError()) {
                r.throwException();
            }
            break;
        }
        if (endOfInput) {
            CoderResult r = dec.flush(out);
            if (r.isError()) {
                r.throwException();
            }
        }
        out.flip();
        return out.toString();
    }

    @PluginMethod
    public void saveText(PluginCall call) {
        String filename = call.getString("filename", "doc2md-output.txt");
        String text = call.getString("text", "");
        String mime = call.getString("mime", "text/plain");
        try {
            call.resolve(writeTextToDownloads(filename, text, mime));
        } catch (Exception e) {
            call.reject(AppLanguage.text(getActivity(), R.string.save_failed));
        }
    }

    // API 29 及以上先创建待发布的 MediaStore 记录，提交前不显示半成品。
    // API 24–28 写公共下载目录需要 WRITE_EXTERNAL_STORAGE。当前应用未声明该权限，通常会写入失败。
    // 特殊授权允许写入时，ZIP 直接使用请求名，可能覆盖同名文件。
    @PluginMethod
    public void beginBinary(PluginCall call) {
        String filename = call.getString("filename", "doc2md-output.zip");
        String mime = call.getString("mime", "application/octet-stream");
        abortBinaryQuietly();
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentValues values = new ContentValues();
                values.put(MediaStore.Downloads.DISPLAY_NAME, filename);
                values.put(
                        MediaStore.Downloads.RELATIVE_PATH,
                        Environment.DIRECTORY_DOWNLOADS + "/" + DOWNLOAD_SUBDIR);
                values.put(MediaStore.Downloads.MIME_TYPE, mime);
                values.put(MediaStore.Downloads.IS_PENDING, 1);
                ContentResolver cr = getContext().getContentResolver();
                Uri target = cr.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                if (target == null) {
                    throw new Exception("MediaStore insert returned null");
                }
                OutputStream os = cr.openOutputStream(target);
                if (os == null) {
                    cr.delete(target, null, null);
                    throw new Exception("openOutputStream returned null");
                }
                binUri = target;
                binOut = os;
            } else {
                File dir = new File(
                        Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), DOWNLOAD_SUBDIR);
                if (!dir.exists() && !dir.mkdirs()) {
                    Log.w(TAG, "SUBDIR_MKDIR_FAIL " + dir);
                }
                binFile = new File(dir, filename);
                binOut = new FileOutputStream(binFile);
            }
            binName = filename;
            binBytes = 0;
            JSObject ret = new JSObject();
            ret.put("filename", filename);
            call.resolve(ret);
        } catch (Exception e) {
            abortBinaryQuietly();
            call.reject(AppLanguage.text(getActivity(), R.string.save_failed));
        }
    }

    // 每次只解码当前块，避免在原生端重新拼出整份 Base64。
    @PluginMethod
    public void appendBinary(PluginCall call) {
        if (binOut == null) {
            call.reject(AppLanguage.text(getActivity(), R.string.save_failed));
            return;
        }
        try {
            byte[] chunk = Base64.decode(call.getString("data", ""), Base64.NO_WRAP);
            binOut.write(chunk);
            binBytes += chunk.length;
            JSObject ret = new JSObject();
            ret.put("bytes", binBytes);
            call.resolve(ret);
        } catch (Exception e) {
            abortBinaryQuietly();
            call.reject(AppLanguage.text(getActivity(), R.string.save_failed));
        }
    }

    // 取消时删除未写完的文件。提交后只认 MediaStore 回查的 DISPLAY_NAME，不能用请求名 binName 代替。
    // 查不到名称或在 API 24–28 直接写文件时返回空名，网页据此跳过历史记录。
    @PluginMethod
    public void endBinary(PluginCall call) {
        if (binOut == null) {
            call.reject(AppLanguage.text(getActivity(), R.string.save_failed));
            return;
        }
        boolean commit = Boolean.TRUE.equals(call.getBoolean("commit", Boolean.TRUE));
        try {
            binOut.flush();
        } catch (Exception e) {
            Log.w(TAG, "BINARY_FLUSH_WARN " + e);
        }
        try {
            binOut.close();
        } catch (Exception e) {
            Log.w(TAG, "BINARY_CLOSE_WARN " + e);
        }
        binOut = null;
        if (!commit) {
            discardPending();
            JSObject ret = new JSObject();
            ret.put("cancelled", true);
            call.resolve(ret);
            return;
        }
        try {
            if (binUri != null) {
                ContentValues done = new ContentValues();
                done.put(MediaStore.Downloads.IS_PENDING, 0);
                if (getContext().getContentResolver().update(binUri, done, null, null) <= 0) {
                    // 发布失败时尝试删除待发布记录，再报告原始错误。
                    try {
                        getContext().getContentResolver().delete(binUri, null, null);
                    } catch (Exception ignored) {
                    }
                    binUri = null;
                    binBytes = 0;
                    throw new Exception("update IS_PENDING failed");
                }
            }
            String real = (binUri != null) ? queryDisplayName(binUri) : null;
            if (real == null) real = "";
            JSObject ret = new JSObject();
            ret.put("filename", real);
            ret.put("bytes", binBytes);
            if (binUri != null) {
                ret.put("uri", binUri.toString());
                ret.put("location", "Downloads/" + DOWNLOAD_SUBDIR + " (MediaStore, user-visible)");
            } else {
                ret.put("path", binFile == null ? "" : binFile.getAbsolutePath());
                ret.put("location", "Downloads/" + DOWNLOAD_SUBDIR + " (legacy public dir)");
            }
            binUri = null;
            binFile = null;
            binName = null;
            binBytes = 0;
            call.resolve(ret);
        } catch (Exception e) {
            discardPending();
            call.reject(AppLanguage.text(getActivity(), R.string.save_failed));
        }
    }

    // 网页按 src/history-store.js 定义的格式提交整份 JSON，保存在应用私有目录。
    private boolean historyFailOnce = false;
    // 只有调试版可以指定下一次历史写入在哪个阶段失败。
    private static final String FAIL_TMP = "tmp";
    private static final String FAIL_FSYNC = "fsync";
    private static final String FAIL_RENAME = "rename";
    private String historyFailStage = "";

    private File historyFile() {
        return new File(getContext().getFilesDir(), "doc2md-history.json");
    }

    private void maybeFailAt(String stage) throws Exception {
        if (stage.equals(historyFailStage)) {
            historyFailStage = "";
            throw new Exception("injected-" + stage + "-failure");
        }
    }

    // 先写临时文件并同步到磁盘，再重命名替换。失败时保留旧文件，尝试清理临时文件。
    private void writeHistoryAtomic(String json) throws Exception {
        File target = historyFile();
        File tmp = new File(target.getParentFile(), target.getName() + ".tmp");
        FileOutputStream fos = new FileOutputStream(tmp);
        try {
            maybeFailAt(FAIL_TMP);
            fos.write(json.getBytes(StandardCharsets.UTF_8));
            fos.flush();
            maybeFailAt(FAIL_FSYNC);
            fos.getFD().sync();
        } catch (Exception e) {
            fos.close();
            deleteQuietly(tmp);
            throw e;
        }
        fos.close();
        try {
            maybeFailAt(FAIL_RENAME);
        } catch (Exception e) {
            deleteQuietly(tmp);
            throw e;
        }
        if (!tmp.renameTo(target)) {
            deleteQuietly(tmp);
            throw new Exception("rename failed");
        }
    }

    private static void deleteQuietly(File f) {
        try {
            if (f != null && f.exists()) {
                f.delete();
            }
        } catch (Exception ignored) {
            // 清理失败不掩盖原始错误
        }
    }

    @PluginMethod
    public void historySupport(PluginCall call) {
        int sdk = Build.VERSION.SDK_INT;
        JSObject ret = new JSObject();
        ret.put("supported", sdk >= Build.VERSION_CODES.Q);
        ret.put("sdkInt", sdk);
        ret.put("reason", sdk >= Build.VERSION_CODES.Q ? "" : "sdk<29");
        call.resolve(ret);
    }

    @PluginMethod
    public void historyLoad(PluginCall call) {
        File f = historyFile();
        JSObject ret = new JSObject();
        if (!f.exists()) {
            ret.put("ok", true);
            ret.put("json", "");
            call.resolve(ret);
            return;
        }
        try {
            byte[] data = new byte[(int) f.length()];
            FileInputStream in = new FileInputStream(f);
            try {
                int off = 0;
                while (off < data.length) {
                    int n = in.read(data, off, data.length - off);
                    if (n < 0) {
                        break;
                    }
                    off += n;
                }
            } finally {
                in.close();
            }
            ret.put("ok", true);
            ret.put("json", new String(data, StandardCharsets.UTF_8));
            call.resolve(ret);
        } catch (Exception e) {
            ret.put("ok", false);
            ret.put("error", String.valueOf(e.getMessage()));
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void historySave(PluginCall call) {
        String json = call.getString("json", "");
        JSObject ret = new JSObject();
        if (historyFailOnce) {
            historyFailOnce = false;
            ret.put("ok", false);
            ret.put("error", "injected-write-failure");
            call.resolve(ret);
            return;
        }
        try {
            writeHistoryAtomic(json);
            ret.put("ok", true);
            call.resolve(ret);
        } catch (Exception e) {
            ret.put("ok", false);
            ret.put("error", String.valueOf(e.getMessage()));
            call.resolve(ret);
        }
    }

    // 仅调试版模拟下一次写入失败，正式包忽略。
    @PluginMethod
    public void historyFailNextWrite(PluginCall call) {
        if (isDebuggable()) {
            historyFailOnce = true;
        }
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    // 调试版在写临时文件、同步或重命名时注入一次失败。正式包返回 ok=false，错误为 release。
    @PluginMethod
    public void historyFailAtStage(PluginCall call) {
        JSObject ret = new JSObject();
        if (!isDebuggable()) {
            ret.put("ok", false);
            ret.put("error", "release");
            call.resolve(ret);
            return;
        }
        String stage = call.getString("stage", "");
        if (!FAIL_TMP.equals(stage) && !FAIL_FSYNC.equals(stage) && !FAIL_RENAME.equals(stage)) {
            ret.put("ok", false);
            ret.put("error", "unknown-stage");
            call.resolve(ret);
            return;
        }
        historyFailStage = stage;
        ret.put("ok", true);
        ret.put("stage", stage);
        call.resolve(ret);
    }

    // 调试版生成历史记录，不创建或删除下载文件。正式包返回 ok=false，错误为 release。
    @PluginMethod
    public void historySeed(PluginCall call) {
        JSObject ret = new JSObject();
        if (!isDebuggable()) {
            ret.put("ok", false);
            ret.put("error", "release");
            call.resolve(ret);
            return;
        }
        int count = call.getInt("count", 0);
        String uri = call.getString("uri", "");
        String kind = "zip".equals(call.getString("kind", "md")) ? "zip" : "md";
        long base = System.currentTimeMillis() - count * 1000L;
        StringBuilder sb = new StringBuilder();
        sb.append("{\"schemaVersion\":1,\"keepHistory\":true,\"records\":[");
        for (int i = 0; i < count; i++) {
            if (i > 0) {
                sb.append(',');
            }
            sb.append("{\"id\":\"seed-").append(i).append("\",\"name\":\"seed-").append(i)
                    .append(".md\",\"uri\":\"").append(uri).append("\",\"bytes\":").append(10 + i)
                    .append(",\"mime\":\"text/markdown\",\"kind\":\"").append(kind)
                    .append("\",\"createdAt\":").append(base + i).append('}');
        }
        sb.append("]}");
        try {
            writeHistoryAtomic(sb.toString());
            ret.put("ok", true);
            call.resolve(ret);
        } catch (Exception e) {
            ret.put("ok", false);
            ret.put("error", String.valueOf(e.getMessage()));
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void historyCheck(PluginCall call) {
        // 只有明确找不到文件才能判为不存在，权限或读取异常都保留未知状态。
        JSArray uris = call.getArray("uris");
        JSArray results = new JSArray();
        if (uris != null) {
            for (int i = 0; i < uris.length(); i++) {
                String s = uris.optString(i, "");
                JSObject item = new JSObject();
                item.put("uri", s);
                if (s.isEmpty()) {
                    item.put("exists", false);
                    results.put(item);
                    continue;
                }
                try {
                    android.content.res.AssetFileDescriptor afd =
                            getContext().getContentResolver().openAssetFileDescriptor(Uri.parse(s), "r");
                    if (afd != null) {
                        afd.close();
                    }
                    item.put("exists", true);
                } catch (java.io.FileNotFoundException e) {
                    item.put("exists", false);
                } catch (Exception e) {
                    item.put("error", String.valueOf(e.getClass().getSimpleName()));
                }
                results.put(item);
            }
        }
        JSObject ret = new JSObject();
        ret.put("ok", true);
        ret.put("results", results);
        call.resolve(ret);
    }

    // 历史预览只通过 ContentResolver 读取获授权的 URI，不让 WebView 直接导航到文件地址。
    @PluginMethod
    public void readContentUri(PluginCall call) {
        String s = call.getString("uri", "");
        int maxChars = call.getInt("maxChars", 4 * 1024 * 1024);
        JSObject ret = new JSObject();
        try {
            Uri uri = Uri.parse(s);
            ContentResolver cr = getContext().getContentResolver();
            byte[] data = readPrefix(cr, uri, maxChars * 4 + 1);
            boolean truncated = data.length > maxChars * 4;
            byte[] use = truncated ? java.util.Arrays.copyOf(data, maxChars * 4) : data;
            String text = decodeUtf8(use, !truncated);
            if (text.length() > maxChars) {
                text = text.substring(0, maxChars);
                truncated = true;
            }
            ret.put("ok", true);
            ret.put("text", text);
            ret.put("bytes", use.length);
            ret.put("truncated", truncated);
            call.resolve(ret);
        } catch (Exception e) {
            ret.put("ok", false);
            ret.put("error", String.valueOf(e.getMessage()));
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void openContentUri(PluginCall call) {
        openContent(call, "*/*", false);
    }

    @PluginMethod
    public void open(PluginCall call) {
        openContent(call, "text/markdown", true);
    }

    private void openContent(PluginCall call, String defaultMime, boolean useChooser) {
        Uri uri = requestedContentUri(call);
        if (uri == null) {
            resolveContentAction(call, "no_uri");
            return;
        }
        try {
            Intent view = new Intent(Intent.ACTION_VIEW);
            view.setDataAndType(uri, call.getString("mime", defaultMime));
            view.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            view.setClipData(ClipData.newRawUri("", uri));
            if (useChooser) {
                startExternal(Intent.createChooser(view, AppLanguage.text(getActivity(), R.string.open_with))
                        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
            } else if (view.resolveActivity(getContext().getPackageManager()) == null) {
                resolveContentAction(call, "no_app");
                return;
            } else {
                startExternal(view);
            }
            resolveContentAction(call, null);
        } catch (android.content.ActivityNotFoundException e) {
            resolveContentAction(call, "no_app");
        } catch (Exception e) {
            resolveContentAction(call, "open_failed");
        }
    }

    private boolean forceShareNoApp = false;

    @PluginMethod
    public void shareContentUri(PluginCall call) {
        shareContent(call, "*/*");
    }

    @PluginMethod
    public void share(PluginCall call) {
        shareContent(call, "application/octet-stream");
    }

    private void shareContent(PluginCall call, String defaultMime) {
        Uri uri = requestedContentUri(call);
        if (uri == null) {
            resolveContentAction(call, "no_uri");
            return;
        }
        if (forceShareNoApp) {
            resolveContentAction(call, "no_app");
            return;
        }
        String mime = call.getString("mime", defaultMime);
        String name = call.getString("name", "");
        try {
            Intent send = new Intent(Intent.ACTION_SEND);
            send.setType(mime);
            send.putExtra(Intent.EXTRA_STREAM, uri);
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            send.setClipData(ClipData.newRawUri(name, uri));
            // 交给系统选择目标，避免应用包可见性过滤造成误报。
            Intent chooser = Intent.createChooser(send, name.isEmpty() ? "Share" : name);
            chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            raceLog("SHARE mime=" + mime
                    + " sendFlags=0x" + Integer.toHexString(send.getFlags())
                    + " chooserFlags=0x" + Integer.toHexString(chooser.getFlags())
                    + " clip=" + (send.getClipData() != null));
            startExternal(chooser);
            resolveContentAction(call, null);
        } catch (android.content.ActivityNotFoundException e) {
            resolveContentAction(call, "no_app");
        } catch (Exception e) {
            resolveContentAction(call, "share_failed");
        }
    }

    private static Uri requestedContentUri(PluginCall call) {
        String raw = call.getString("uri", "");
        if (raw == null || raw.isEmpty()) return null;
        Uri uri = Uri.parse(raw);
        String authority = uri.getAuthority();
        return ContentResolver.SCHEME_CONTENT.equals(uri.getScheme())
                && authority != null && !authority.isEmpty() ? uri : null;
    }

    private static void resolveContentAction(PluginCall call, String error) {
        JSObject ret = new JSObject();
        ret.put("ok", error == null);
        if (error != null) ret.put("error", error);
        call.resolve(ret);
    }

    // 调试版模拟找不到分享应用的情况，正式包拒绝调用。
    @PluginMethod
    public void shareForceNoApp(PluginCall call) {
        if (!isDebuggable()) {
            call.reject("debug-only");
            return;
        }
        forceShareNoApp = call.getBoolean("on", false) == Boolean.TRUE;
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    private void startExternal(Intent intent) {
        Activity act = getActivity();
        if (act != null) {
            act.startActivity(intent);
        } else {
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
        }
    }

    // 关闭输出流后还要删除未提交的记录，挂起的 MediaStore 条目不会因为关流而自动消失。
    private void abortBinaryQuietly() {
        if (binOut != null) {
            try {
                binOut.close();
            } catch (Exception e) {
                Log.w(TAG, "BINARY_CLOSE_WARN " + e);
            }
            binOut = null;
        }
        discardPending();
    }

    private void discardPending() {
        if (binUri != null) {
            try {
                getContext().getContentResolver().delete(binUri, null, null);
            } catch (Exception e) {
                Log.w(TAG, "BINARY_DELETE_WARN " + e);
            }
            binUri = null;
        }
        if (binFile != null) {
            if (binFile.exists() && !binFile.delete()) {
                Log.w(TAG, "BINARY_DELETE_FILE_FAIL " + binFile);
            }
            binFile = null;
        }
        binBytes = 0;
    }

    // 回查插入后的显示名，查不到就返回 null，不能拿请求名代替。
    private String queryDisplayName(Uri uri) {
        Cursor cursor = null;
        try {
            cursor = getContext().getContentResolver().query(
                    uri, new String[] {MediaStore.Downloads.DISPLAY_NAME}, null, null, null);
            if (cursor != null && cursor.moveToFirst()) {
                String name = cursor.getString(0);
                if (name != null) {
                    return name;
                }
            }
        } catch (Exception e) {
            Log.w(TAG, "DISPLAY_NAME_QUERY_FAIL " + e);
        } finally {
            if (cursor != null) {
                cursor.close();
            }
        }
        return null;
    }

    // 页面销毁时放弃未完成的写入。
    @Override
    public void handleOnDestroy() {
        shares.close();
        byo.close();
        abortBinaryQuietly();
        super.handleOnDestroy();
    }

    // 传给 MediaStore 的 MIME 类型不带字符集等参数。
    private static String normalizeMime(String mime) {
        if (mime == null) return "text/plain";
        int semi = mime.indexOf(';');
        String clean = (semi >= 0 ? mime.substring(0, semi) : mime).trim();
        return clean.isEmpty() ? "text/plain" : clean;
    }

    // 文件名开头的点属于名称，不能把整个隐藏文件名拆成扩展名。
    private static String[] splitFileName(String requested) {
        String safe = (requested == null || requested.isEmpty()) ? "doc2md-output.txt" : requested;
        int dot = safe.lastIndexOf('.');
        if (dot > 0 && dot < safe.length() - 1) {
            return new String[] {safe.substring(0, dot), safe.substring(dot)};
        }
        return new String[] {safe, ""};
    }

    // 在目标目录中查重，把序号放在扩展名前，以免系统追加的后缀影响文件类型识别。
    private String resolveUniqueDownloadName(ContentResolver cr, String requested) {
        String[] parts = splitFileName(requested);
        String base = parts[0];
        String ext = parts[1];
        Set<String> existing = new HashSet<>();
        String relNoSlash = Environment.DIRECTORY_DOWNLOADS + "/" + DOWNLOAD_SUBDIR;
        String relWithSlash = relNoSlash + "/";
        Cursor cursor = null;
        try {
            cursor = cr.query(
                    MediaStore.Downloads.EXTERNAL_CONTENT_URI,
                    new String[] {MediaStore.Downloads.DISPLAY_NAME},
                    MediaStore.Downloads.RELATIVE_PATH + "=? OR " + MediaStore.Downloads.RELATIVE_PATH + "=?",
                    new String[] {relWithSlash, relNoSlash},
                    null);
            if (cursor != null) {
                while (cursor.moveToNext()) {
                    String n = cursor.getString(0);
                    if (n != null) existing.add(n.toLowerCase(Locale.ROOT));
                }
            }
        } catch (Exception e) {
            Log.w(TAG, "UNIQUE_NAME_QUERY_FAIL " + e);
        } finally {
            if (cursor != null) cursor.close();
        }
        String candidate = base + ext;
        if (!existing.contains(candidate.toLowerCase(Locale.ROOT))) {
            return candidate;
        }
        for (int i = 1; i <= 9999; i++) {
            String next = base + " (" + i + ")" + ext;
            if (!existing.contains(next.toLowerCase(Locale.ROOT))) {
                return next;
            }
        }
        return base + " (" + System.currentTimeMillis() + ")" + ext;
    }

    // API 24–28 直接在文件系统查重，序号同样放在扩展名前。
    private static File resolveUniqueLegacyFile(File dir, String requested) {
        String[] parts = splitFileName(requested);
        String base = parts[0];
        String ext = parts[1];
        File out = new File(dir, base + ext);
        if (!out.exists()) return out;
        for (int i = 1; i <= 9999; i++) {
            File next = new File(dir, base + " (" + i + ")" + ext);
            if (!next.exists()) return next;
        }
        return new File(dir, base + " (" + System.currentTimeMillis() + ")" + ext);
    }

    // API 29 及以上通过 MediaStore.Downloads 保存文本，不需要存储权限。
    // API 24–28 直写公共下载目录需要 WRITE_EXTERNAL_STORAGE，当前应用未声明，通常会失败。
    private JSObject writeTextToDownloads(String filename, String text, String mime) throws Exception {
        byte[] bytes = text.getBytes(StandardCharsets.UTF_8);
        JSObject ret = new JSObject();
        ret.put("bytes", bytes.length);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ContentResolver cr = getContext().getContentResolver();
            String uniqueName = resolveUniqueDownloadName(cr, filename);
            ContentValues values = new ContentValues();
            values.put(MediaStore.Downloads.DISPLAY_NAME, uniqueName);
            values.put(
                    MediaStore.Downloads.RELATIVE_PATH,
                    Environment.DIRECTORY_DOWNLOADS + "/" + DOWNLOAD_SUBDIR);
            values.put(MediaStore.Downloads.MIME_TYPE, normalizeMime(mime));
            values.put(MediaStore.Downloads.IS_PENDING, 1);
            Uri target = cr.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
            if (target == null) {
                throw new Exception("MediaStore insert returned null");
            }
            OutputStream os = null;
            try {
                os = cr.openOutputStream(target);
                if (os == null) {
                    throw new Exception("openOutputStream returned null");
                }
                os.write(bytes);
                os.flush();
            } finally {
                if (os != null) {
                    os.close();
                }
            }
            ContentValues done = new ContentValues();
            done.put(MediaStore.Downloads.IS_PENDING, 0);
            if (cr.update(target, done, null, null) <= 0) {
                // 提交失败时先删除待发布记录，再报错。
                try {
                    cr.delete(target, null, null);
                } catch (Exception ignored) {
                }
                throw new Exception("update IS_PENDING failed");
            }
            ret.put("uri", target.toString());
            // 重名时系统可能另取文件名。回查失败就返回空名，避免把不存在的请求名写进历史。
            String realName = queryDisplayName(target);
            ret.put("filename", realName == null ? "" : realName);
            ret.put("location", "Downloads/" + DOWNLOAD_SUBDIR + " (MediaStore, user-visible)");
        } else {
            // API 24–28 缺少 WRITE_EXTERNAL_STORAGE 时通常无法写入。建目录失败只记日志，打开输出流仍可能抛错。
            File dir = new File(
                    Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), DOWNLOAD_SUBDIR);
            if (!dir.exists() && !dir.mkdirs()) {
                Log.w(TAG, "SUBDIR_MKDIR_FAIL " + dir);
            }
            File out = resolveUniqueLegacyFile(dir, filename);
            FileOutputStream fos = null;
            try {
                fos = new FileOutputStream(out);
                fos.write(bytes);
                fos.flush();
            } finally {
                if (fos != null) {
                    fos.close();
                }
            }
            ret.put("path", out.getAbsolutePath());
            ret.put("filename", out.getName());
            ret.put("location", "Downloads/" + DOWNLOAD_SUBDIR + " (legacy public dir)");
        }
        return ret;
    }
}
