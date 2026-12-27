package io.github.sakuraqqq.doc2md;

import android.content.ClipData;
import android.content.ContentResolver;
import android.content.Intent;
import android.content.res.AssetFileDescriptor;
import android.database.Cursor;
import android.net.Uri;
import android.os.CancellationSignal;
import android.provider.OpenableColumns;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;

final class ShareIntent implements ShareInbox.Source<Uri> {
    private final ContentResolver resolver;
    private final CancellationSignal signal = new CancellationSignal();

    ShareIntent(ContentResolver resolver) {
        this.resolver = resolver;
    }

    static boolean isShare(Intent intent) {
        return intent != null && (Intent.ACTION_SEND.equals(intent.getAction())
                || Intent.ACTION_SEND_MULTIPLE.equals(intent.getAction()));
    }

    private static boolean allowed(String type) {
        return "application/pdf".equals(type) || "text/html".equals(type)
                || "application/vnd.openxmlformats-officedocument.wordprocessingml.document".equals(type)
                || "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet".equals(type)
                || (type != null && type.startsWith("image/") && type.length() > 6);
    }

    private static Uri content(Object value) {
        if (!(value instanceof Uri uri) || !"content".equals(uri.getScheme())
                || uri.getAuthority() == null || uri.getAuthority().isEmpty()) throw new IllegalArgumentException();
        return uri;
    }

    private static boolean textOpenType(String type) {
        return type != null && type.startsWith("text/");
    }

    private static boolean genericType(String type) {
        return type == null || type.isEmpty() || "*/*".equals(type) || "application/octet-stream".equals(type)
                || type.endsWith("/*");
    }

    // 微信等应用的 VIEW 可能把类型写成 text/plain 或 */*；发送方声明与 provider 真实类型任一为可转换类型即转换。
    // 纯文本与 Markdown 仍走既有预览；通配类型且无可用后缀时才进入转换，由 JS sniff 做最终裁决。
    static boolean openShouldConvert(String declaredType, String resolvedType, String name) {
        if (allowed(declaredType) || allowed(resolvedType)) return true;
        if (textOpenType(declaredType) || textOpenType(resolvedType)) return false;
        if (!genericType(declaredType) || !genericType(resolvedType)) return false;
        String lower = name == null ? "" : name.toLowerCase(Locale.ROOT);
        return !(lower.endsWith(".md") || lower.endsWith(".markdown"));
    }

    private static String providerType(Uri data, ContentResolver resolver) {
        try {
            return resolver == null ? null : resolver.getType(data);
        } catch (RuntimeException ignored) {
            return null;
        }
    }

    static boolean openConvertible(Intent intent, ContentResolver resolver) {
        if (intent == null || !Intent.ACTION_VIEW.equals(intent.getAction())) return false;
        Uri data = intent.getData();
        if (data == null || !"content".equals(data.getScheme())
                || data.getAuthority() == null || data.getAuthority().isEmpty()) return false;
        return openShouldConvert(intent.getType(), providerType(data, resolver), data.getLastPathSegment());
    }

    static boolean isIncoming(Intent intent, ContentResolver resolver) {
        return isShare(intent) || openConvertible(intent, resolver);
    }

    static List<Uri> incoming(Intent intent, ContentResolver resolver) {
        if (isShare(intent)) return streams(intent);
        if (!openConvertible(intent, resolver)) return null;
        try {
            return Collections.singletonList(content(intent.getData()));
        } catch (RuntimeException malformed) {
            return null;
        }
    }

    // EXTRA_STREAM 与 ClipData 往往是同一批授权，不可相加；任一来源带非法 URI 时整批拒绝。
    @SuppressWarnings("deprecation")
    static List<Uri> streams(Intent intent) {
        try {
            if (!isShare(intent) || !allowed(intent.getType())) return null;
            if (intent.getData() != null) content(intent.getData());
            boolean multi = Intent.ACTION_SEND_MULTIPLE.equals(intent.getAction());
            List<Uri> result = new ArrayList<>();
            boolean extra = intent.hasExtra(Intent.EXTRA_STREAM);
            if (extra) {
                if (multi) {
                    List<?> items = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
                    if (items == null) return null;
                    if (items.size() > ShareInbox.LIMIT) return Collections.emptyList();
                    for (Object item : items) result.add(content(item));
                } else result.add(content(intent.getParcelableExtra(Intent.EXTRA_STREAM)));
            }
            ClipData clip = intent.getClipData();
            if (clip != null) {
                if (clip.getItemCount() > ShareInbox.LIMIT) return Collections.emptyList();
                for (int i = 0; i < clip.getItemCount(); i++) {
                    Uri uri = clip.getItemAt(i).getUri();
                    if (uri != null) {
                        content(uri);
                        if (!extra) result.add(uri);
                    }
                }
            }
            if (!multi && result.size() > 1) return null;
            return result;
        } catch (RuntimeException malformed) {
            return null;
        }
    }

    public ShareInbox.Info info(Uri uri) {
        String[] columns = { OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE };
        try (Cursor c = resolver.query(uri, columns, null, null, null, signal)) {
            if (c != null && c.moveToFirst()) {
                int name = c.getColumnIndex(columns[0]), size = c.getColumnIndex(columns[1]);
                return new ShareInbox.Info(name < 0 ? null : c.getString(name),
                        size < 0 || c.isNull(size) ? -1 : c.getLong(size));
            }
        }
        return new ShareInbox.Info(null, -1);
    }

    public InputStream open(Uri uri) throws IOException {
        AssetFileDescriptor fd = resolver.openAssetFileDescriptor(uri, "r", signal);
        if (fd == null) throw new IOException();
        try {
            return fd.createInputStream();
        } catch (IOException | RuntimeException e) {
            fd.close();
            throw e;
        }
    }

    public void cancel() { signal.cancel(); }
}
