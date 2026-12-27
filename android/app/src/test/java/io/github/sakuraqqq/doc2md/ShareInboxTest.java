package io.github.sakuraqqq.doc2md;

import static org.junit.Assert.*;
import java.io.*;
import java.util.*;
import java.util.concurrent.*;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

public class ShareInboxTest {
    @Rule public TemporaryFolder temp = new TemporaryFolder();
    private final List<Runnable> jobs = new ArrayList<>();
    private final List<Integer> events = new ArrayList<>();
    private ShareInbox<Integer> inbox;
    private File dir;

    private void init() throws Exception {
        dir = temp.newFolder("incoming");
        assertTrue(new File(dir, "orphan").createNewFile());
        inbox = new ShareInbox<>(dir, jobs::add, Runnable::run, events::add);
        drain();
        assertEquals(0, dir.list().length);
    }

    private void drain() {
        while (!jobs.isEmpty()) jobs.remove(0).run();
    }

    static class Source implements ShareInbox.Source<Integer> {
        long reported = -1;
        int opened;

        public ShareInbox.Info info(Integer id) {
            return new ShareInbox.Info("../a\\b\u0000\n\u202efile.pdf", reported);
        }

        public InputStream open(Integer id) throws IOException {
            opened++;
            if (id < 0) throw new FileNotFoundException("private");
            return new ByteArrayInputStream(new byte[] {id.byteValue()});
        }
    }

    @Test public void orderedOnceAndOwnedUntilRelease() throws Exception {
        init();
        List<Integer> ids = new ArrayList<>();
        for (int i = 0; i < 20; i++) ids.add(i);
        Source src = new Source();
        inbox.start(ids, src);
        inbox.start(new ArrayList<>(ids), src);
        assertTrue(inbox.take().reading());
        drain();
        ShareInbox.Result result = inbox.take();
        assertEquals(20, src.opened);
        assertEquals(Arrays.asList(result.seq(), result.seq()), events);
        assertEquals(20, result.files().size());
        Set<String> names = new HashSet<>();
        for (int i = 0; i < 20; i++) {
            ShareInbox.Entry e = result.files().get(i);
            assertTrue(names.add(e.name()));
            assertFalse(e.name().matches("(?s).*(\\.\\.|[/\\\\\\p{Cc}\\p{Cf}]).*"));
            assertEquals(dir, e.file().getParentFile());
            assertFalse(e.file().getName().contains("pdf"));
            try (InputStream in = new FileInputStream(e.file())) { assertEquals(i, in.read()); }
        }
        assertNull(inbox.take());
        inbox.release(result.seq() - 1);
        assertEquals(20, dir.list().length);
        inbox.release(result.seq());
        assertEquals(0, dir.list().length);
    }

    @Test public void releaseWaitsForDeletionAndReportsFailure() throws Exception {
        init();
        List<Runnable> clean = new ArrayList<>();
        inbox = new ShareInbox<>(dir, jobs::add, clean::add, events::add);
        inbox.start(Collections.singletonList(1), new Source());
        assertTrue(jobs.isEmpty());
        clean.remove(0).run();
        drain();
        ShareInbox.Result r = inbox.take();
        File file = r.files().get(0).file();
        assertTrue(file.delete());
        assertTrue(file.mkdir());
        assertTrue(new File(file, "child").createNewFile());
        CompletableFuture<Boolean> released = inbox.release(r.seq());
        assertFalse(released.isDone());
        clean.remove(0).run();
        assertFalse(released.get());
    }

    @Test public void rejectWholeBatchAndCleanUp() throws Exception {
        init();
        for (List<Integer> ids : Arrays.asList(Collections.<Integer>emptyList(), Collections.nCopies(21, 1), Arrays.asList(1, -1))) {
            Source src = new Source();
            inbox.start(ids, src);
            drain();
            ShareInbox.Result r = inbox.take();
            assertEquals(ids.size() == 2 ? "read" : "count", r.error());
            assertEquals(ids.size() == 2 ? 2 : 0, src.opened);
            assertTrue(r.files().isEmpty());
            assertEquals(0, dir.list().length);
            inbox.release(r.seq());
        }
        Source large = new Source();
        large.reported = 52428801;
        inbox.start(Collections.singletonList(1), large);
        drain();
        assertEquals("large", inbox.take().error());
        assertEquals(0, large.opened);
    }

    @Test public void enforceRealBytesAndCloseStreams() throws Exception {
        init();
        for (int bytes : new int[]{52428800, 52428801, 0, -1}) {
            boolean[] closed = {false};
            Source src = new Source() {
                public InputStream open(Integer id) {
                    return new InputStream() {
                        int left = bytes;
                        public int read() { throw new AssertionError(); }
                        public int read(byte[] b, int off, int n) throws IOException {
                            if (left < 0) throw new IOException("private");
                            if (left == 0) return -1;
                            assertTrue(n <= 65536);
                            int got = Math.min(n, left);
                            left -= got;
                            return got;
                        }
                        public void close() { closed[0] = true; }
                    };
                }
            };
            src.reported = 1;
            inbox.start(Collections.singletonList(bytes), src);
            drain();
            ShareInbox.Result r = inbox.take();
            assertTrue(closed[0]);
            if (bytes == 52428800) assertEquals(bytes, r.files().get(0).size());
            else {
                assertEquals(bytes > 0 ? "large" : "read", r.error());
                assertEquals(0, dir.list().length);
            }
            inbox.release(r.seq());
        }
    }

    @Test public void replacementDuringReadCannotPublishOrDeleteNewFiles() throws Exception {
        init();
        CountDownLatch reading = new CountDownLatch(1), resume = new CountDownLatch(1);
        inbox.start(Collections.singletonList(1), new Source() {
            public InputStream open(Integer id) {
                return new ByteArrayInputStream(new byte[8]) {
                    public int read(byte[] b, int off, int n) {
                        reading.countDown();
                        try { assertTrue(resume.await(5, TimeUnit.SECONDS)); }
                        catch (InterruptedException e) { throw new AssertionError(e); }
                        return super.read(b, off, n);
                    }
                };
            }
        });
        FutureTask<Void> slow = new FutureTask<>(jobs.remove(0), null);
        new Thread(slow).start();
        try {
            assertTrue(reading.await(5, TimeUnit.SECONDS));
            inbox.start(Collections.singletonList(2), new Source());
            drain();
        } finally { resume.countDown(); }
        slow.get(5, TimeUnit.SECONDS);
        ShareInbox.Result b = inbox.take();
        assertEquals(Arrays.asList(1, 2, 2), events);
        assertTrue(b.files().get(0).file().isFile());
        inbox.start(Collections.singletonList(3), new Source());
        assertFalse(b.files().get(0).file().exists());
        drain();
        inbox.release(b.seq());
        assertEquals(1, dir.list().length);
        inbox.close();
        assertEquals(0, dir.list().length);
        assertNull(inbox.take());
    }
}
