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
