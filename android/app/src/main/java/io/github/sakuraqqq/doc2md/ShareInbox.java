package io.github.sakuraqqq.doc2md;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.Executor;
import java.util.function.IntConsumer;

// 每批独占随机文件。取走结果只改变交付状态，直到网页释放或新请求替换才删除文件。
final class ShareInbox<T> {
    static final int LIMIT = 20;
    private static final int MAX_BYTES = 50 * 1024 * 1024;

    interface Source<T> {
        Info info(T id) throws IOException;
        InputStream open(T id) throws IOException;
        default void cancel() {}
    }

    record Info(String name, long size) {}
    record Entry(File file, String name, long size) {}
    record Result(int seq, boolean reading, List<Entry> files, String error) {}

    private final File dir;
    private final Executor workers, cleanup;
    private final IntConsumer notify;
    private final CompletableFuture<Void> ready;
    private int seq;
    private Batch active;

    ShareInbox(File dir, Executor workers, Executor cleanup, IntConsumer notify) {
        this.dir = dir;
        this.workers = workers;
        this.cleanup = cleanup;
        this.notify = notify;
        // 启动回收必须先于本次的第一次写入，不能扫到刚创建的文件。
        ready = CompletableFuture.runAsync(() -> {
            File[] files = dir.listFiles();
            if (files != null) for (File file : files) file.delete();
        }, cleanup);
    }

    synchronized void start(List<T> ids, Source<T> source) {
        if (active != null && java.util.Objects.equals(active.ids, ids)) return;
        close();
        Batch batch = new Batch(++seq, ids, source);
        active = batch;
        notify.accept(seq);
        ready.thenRunAsync(batch::run, workers);
    }

    synchronized Result take() {
        if (active == null || active.taken) return null;
        if (active.result == null) return new Result(seq, true, Collections.emptyList(), null);
        active.taken = true;
        return active.result;
    }

    synchronized CompletableFuture<Boolean> release(int id) {
        return id == seq ? close() : CompletableFuture.completedFuture(true);
    }

    synchronized CompletableFuture<Boolean> close() {
        Batch old = active;
        active = null;
        if (old == null) return CompletableFuture.completedFuture(true);
        old.cancelled = true;
        return CompletableFuture.supplyAsync(old::discard, cleanup);
    }

    private static final class TooLarge extends IOException {}

    private final class Batch {
        final int id;
        final List<T> ids;
        final Source<T> source;
        final List<File> temps = new ArrayList<>();
        final Set<String> names = new HashSet<>();
        volatile boolean cancelled;
        volatile InputStream stream;
        Result result;
        boolean taken;

        Batch(int id, List<T> ids, Source<T> source) {
            this.id = id;
            this.ids = ids;
            this.source = source;
        }

        void run() {
            List<Entry> files = new ArrayList<>();
            String error = null;
            try {
                if (ids == null) error = "invalid";
                else if (ids.isEmpty() || ids.size() > LIMIT) error = "count";
                else for (T uri : ids) files.add(copy(uri));
            } catch (TooLarge e) {
                error = "large";
            } catch (IOException | RuntimeException e) {
                error = "read";
            } finally {
                if (cancelled || error != null) {
                    files.clear();
                    deleteFiles();
                }
            }
            synchronized (ShareInbox.this) {
                if (active != this) return;
                result = new Result(id, false, files, error);
            }
            notify.accept(id);
        }

        Entry copy(T uri) throws IOException {
            if (cancelled) throw new IOException();
            Info info = source.info(uri);
            if (info.size > MAX_BYTES) throw new TooLarge();
            File file;
            synchronized (temps) {
                if (cancelled) throw new IOException();
                if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException();
                file = File.createTempFile("in-", ".bin", dir);
                temps.add(file);
            }
            long size = 0;
            try (InputStream in = source.open(uri)) {
                stream = in;
                if (cancelled || in == null) throw new IOException();
                try (FileOutputStream out = openOutput(file)) {
                    byte[] buffer = new byte[65536];
                    while (!cancelled) {
                        int n = in.read(buffer, 0, (int) Math.min(buffer.length, MAX_BYTES - size + 1));
                        if (n == -1) break;
                        if (n <= 0) throw new IOException();
                        size += n;
                        if (size > MAX_BYTES) throw new TooLarge();
                        out.write(buffer, 0, n);
                    }
                }
            } finally {
                stream = null;
            }
            if (size == 0 || cancelled) throw new IOException();
            return new Entry(file, uniqueName(info.name, names), size);
        }

        // 与清理共用锁，防止取消恰好发生在检查与打开之间，重新创建已删除的文件。
        FileOutputStream openOutput(File file) throws IOException {
            synchronized (temps) {
                if (cancelled) throw new IOException();
                return new FileOutputStream(file);
            }
        }

        boolean discard() {
            boolean deleted = deleteFiles();
            InputStream in = stream;
            try { source.cancel(); } catch (RuntimeException ignored) {}
            try { if (in != null) in.close(); } catch (IOException | RuntimeException ignored) {}
            return deleted;
        }

        boolean deleteFiles() {
            boolean deleted = true;
            synchronized (temps) {
                for (File file : temps) {
                    if (!file.delete() && file.exists()) deleted = false;
                }
            }
            return deleted;
        }
    }

    private static String uniqueName(String raw, Set<String> names) {
        String name = raw == null ? "" : raw.replaceAll("[\\p{Cc}\\p{Cf}\\\\/:*?\"<>|]", "_")
                .replaceAll("\\.{2,}", "_").trim();
        if (name.isEmpty() || name.equals(".")) name = "文件";
        int dot = name.lastIndexOf('.');
        String ext = dot > 0 && name.length() - dot <= 12 ? name.substring(dot) : "";
        String stem = name.substring(0, name.length() - ext.length());
        // 保留常规文件名，给重名序号和输出扩展名预留空间。
        if (stem.codePointCount(0, stem.length()) > 240) stem = stem.substring(0, stem.offsetByCodePoints(0, 240));
        while ((stem + ext).getBytes(java.nio.charset.StandardCharsets.UTF_8).length > 240) {
            stem = stem.substring(0, stem.offsetByCodePoints(stem.length(), -1));
        }
        String candidate = stem;
        for (int i = 2; !names.add(candidate.toLowerCase(Locale.ROOT)); i++) candidate = stem + " (" + i + ")";
        return candidate + ext;
    }
}
