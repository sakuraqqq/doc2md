package io.github.sakuraqqq.doc2md;

import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.UriPermission;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;
import com.getcapacitor.JSObject;
import java.io.IOException;
import java.util.Collections;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

final class SaveDirectory implements DirectoryChoice.Store {
    static final int ACCESS = Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION;
    static final class Unavailable extends IOException {}
    private final SharedPreferences prefs;
    private final ContentResolver cr;
    private final DirectoryChoice choice = new DirectoryChoice(this);

    SaveDirectory(Context context) {
        prefs = context.getSharedPreferences("save_directory", Context.MODE_PRIVATE);
        cr = context.getContentResolver();
    }

    @Override public DirectoryChoice.State read() {
        return new DirectoryChoice.State(prefs.getString("tree", ""), prefs.getString("name", ""),
                prefs.getStringSet("pending", Collections.emptySet()));
    }

    private boolean write(DirectoryChoice.State value) {
        return prefs.edit().putString("tree", value.tree()).putString("name", value.name())
                .putStringSet("pending", value.pending()).commit();
    }

    @Override public void persist(DirectoryChoice.State next) throws IOException {
        DirectoryChoice.State previous = read();
        if (!write(next)) {
            // commit 失败时进程内缓存也可能已更改，恢复先前选择。
            write(previous);
            throw new IOException("preferences");
        }
    }

    private int granted(Uri tree) {
        for (UriPermission p : cr.getPersistedUriPermissions()) {
            if (tree.equals(p.getUri())) {
                return (p.isReadPermission() ? Intent.FLAG_GRANT_READ_URI_PERMISSION : 0)
                        | (p.isWritePermission() ? Intent.FLAG_GRANT_WRITE_URI_PERMISSION : 0);
            }
        }
        return 0;
    }

    @Override public String acquire(String value) throws IOException {
        Uri tree = Uri.parse(value);
        cr.takePersistableUriPermission(tree, ACCESS);
        return folderName(tree);
    }

    @Override public boolean release(String value) {
        try {
            Uri tree = Uri.parse(value);
            int flags = granted(tree);
            if (flags != 0) cr.releasePersistableUriPermission(tree, flags);
            return granted(tree) == 0;
        } catch (RuntimeException e) {
            return false;
        }
    }

    private static Uri root(Uri tree) {
        return DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
    }

    private String folderName(Uri tree) throws Unavailable {
        if (granted(tree) != ACCESS) throw new Unavailable();
        try (Cursor c = cr.query(root(tree), new String[]{Document.COLUMN_DISPLAY_NAME,
                Document.COLUMN_MIME_TYPE, Document.COLUMN_FLAGS}, null, null, null)) {
            if (c == null || !c.moveToFirst() || c.isNull(0) || c.getString(0).isEmpty()
                    || !Document.MIME_TYPE_DIR.equals(c.getString(1))
                    || (c.getInt(2) & Document.FLAG_DIR_SUPPORTS_CREATE) == 0) throw new Unavailable();
            return c.getString(0);
        }
    }

    JSObject snapshot(String selection) throws IOException {
        DirectoryChoice.State state = selection == null ? choice.current() : choice.select(selection);
        boolean custom = !state.tree().isEmpty();
        JSObject result = new JSObject().put("custom", custom).put("releasePending", !state.pending().isEmpty());
        if (!custom) return result;
        try {
            return result.put("location", folderName(Uri.parse(state.tree())));
        } catch (Exception e) {
            return result.put("location", state.name()).put("unavailable", true);
        }
    }

    // 系统的临时授权可能在释放持久授权后仍有效。旧记录不能依靠临时权限报告成功。
    boolean readable(Uri file) {
        if (!DocumentsContract.isTreeUri(file)) return true;
        try {
            Uri tree = Uri.parse(read().tree());
            return sameTree(tree, file) && (granted(tree) & Intent.FLAG_GRANT_READ_URI_PERMISSION) != 0;
        } catch (RuntimeException e) {
            return false;
        }
    }

    private static boolean sameTree(Uri tree, Uri file) {
        return ContentResolver.SCHEME_CONTENT.equals(file.getScheme())
                && tree.getAuthority() != null && tree.getAuthority().equals(file.getAuthority())
                && DocumentsContract.getTreeDocumentId(tree).equals(DocumentsContract.getTreeDocumentId(file));
    }

    record Created(Uri uri, String folder) {}

    Created create(String requested, String mime) throws IOException {
        String current = read().tree();
        if (current.isEmpty()) return null;
        Uri tree = Uri.parse(current);
        String parent = DocumentsContract.getTreeDocumentId(tree);
        String folder;
        Set<String> names = new HashSet<>(), ids = new HashSet<>();
        try {
            folder = folderName(tree);
            Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, parent);
            try (Cursor c = cr.query(children, new String[]{Document.COLUMN_DOCUMENT_ID,
                    Document.COLUMN_DISPLAY_NAME}, null, null, null)) {
                if (c == null || c.getExtras().getBoolean(DocumentsContract.EXTRA_LOADING)
                        || c.getExtras().containsKey(DocumentsContract.EXTRA_ERROR)) throw new Unavailable();
                while (c.moveToNext()) {
                    if (c.isNull(0) || c.isNull(1)) throw new Unavailable();
                    ids.add(c.getString(0));
                    names.add(c.getString(1).toLowerCase(Locale.ROOT));
                }
            }
        } catch (RuntimeException e) {
            throw new Unavailable();
        }
        Uri created = DocumentsContract.createDocument(cr, root(tree), mime, SaveSession.unique(requested, names));
        // 提供方决定最终名称。未确认是新文档时既不打开写流也不删除。
        if (created == null || !sameTree(tree, created)
                || !SaveSession.fresh(DocumentsContract.getDocumentId(created), parent, ids))
            throw new IOException("creation failed");
        return new Created(created, folder);
    }

    static boolean deleteNew(ContentResolver cr, Uri file) throws IOException {
        try (Cursor c = cr.query(file, new String[]{Document.COLUMN_FLAGS}, null, null, null)) {
            if (c == null || !c.moveToFirst() || (c.getInt(0) & Document.FLAG_SUPPORTS_DELETE) == 0)
                return false;
        }
        return DocumentsContract.deleteDocument(cr, file);
    }
}
