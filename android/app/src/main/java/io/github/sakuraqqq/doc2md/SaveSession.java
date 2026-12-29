package io.github.sakuraqqq.doc2md;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Locale;
import java.util.Set;

final class SaveSession implements AutoCloseable {
    interface Target {
        OutputStream open() throws IOException;
        InputStream readBack() throws IOException;
        String publish() throws IOException;
        boolean discard();
    }

    static final class CleanupFailed extends IOException {}
    private final Target target;
    private final long expected;
    private final MessageDigest digest = sha256();
    private OutputStream out;
    private long count;
    private boolean finished;

    SaveSession(Target target, long expected) throws IOException {
        this.target = target;
        this.expected = expected;
        try {
            out = target.open();
            if (out == null) throw new IOException("open");
        } catch (IOException | RuntimeException e) {
            close();
            throw e;
        }
    }

    long bytes() { return count; }

    void write(byte[] chunk) throws IOException {
        write(chunk, chunk.length);
    }

    private void write(byte[] data, int length) throws IOException {
        out.write(data, 0, length);
        digest.update(data, 0, length);
        count += length;
    }

    void copy(InputStream source) throws IOException {
        byte[] buf = new byte[64 * 1024];
        for (int n; (n = source.read(buf)) != -1;) write(buf, n);
    }

    private static MessageDigest sha256() {
        try {
            return MessageDigest.getInstance("SHA-256");
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    // 关流也可能报错。提供方的 SIZE 可能未知，按回读内容核验，内存占用与文件大小无关。
    String commit() throws IOException {
        out.flush();
        out.close();
        out = null;
        if (expected >= 0 && count != expected) throw new IOException("size mismatch");
        try (InputStream in = target.readBack()) {
            if (in == null) throw new IOException("read back");
            byte[] buf = new byte[64 * 1024];
            MessageDigest actual = sha256();
            long size = 0;
            for (int n; (n = in.read(buf)) != -1;) {
                size += n;
                if (size > count) throw new IOException("excess bytes");
                actual.update(buf, 0, n);
            }
            if (size != count || !MessageDigest.isEqual(digest.digest(), actual.digest()))
                throw new IOException("verification");
        }
        String name = target.publish();
        finished = true;
        return name;
    }

    @Override public void close() throws CleanupFailed {
        if (finished) return;
        finished = true;
        try {
            if (out != null) out.close();
        } catch (Exception ignored) {
            // 失败或取消时仍要尝试删除本次新建的文件。
        }
        if (!target.discard()) throw new CleanupFailed();
    }

    static boolean fresh(String id, String root, Set<String> existingIds) {
        return id != null && !id.isEmpty() && !id.equals(root) && !existingIds.contains(id);
    }

    static String unique(String requested, Set<String> existing) {
        int dot = requested.lastIndexOf('.');
        if (dot <= 0 || dot == requested.length() - 1) dot = requested.length();
        String candidate = requested;
        for (int i = 1; existing.contains(candidate.toLowerCase(Locale.ROOT)); i++)
            candidate = requested.substring(0, dot) + " (" + i + ")" + requested.substring(dot);
        return candidate;
    }
}
