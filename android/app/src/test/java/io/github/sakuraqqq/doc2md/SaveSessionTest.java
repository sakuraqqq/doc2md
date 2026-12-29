package io.github.sakuraqqq.doc2md;

import static org.junit.Assert.*;
import java.io.*;
import java.util.*;
import org.junit.Test;

public class SaveSessionTest {
    static class Fake implements SaveSession.Target {
        final ByteArrayOutputStream data = new ByteArrayOutputStream();
        String fault = "";
        boolean deleted, published, canDelete = true;
        public OutputStream open() throws IOException {
            if ("open".equals(fault)) throw new IOException();
            return new FilterOutputStream(data) {
                public void write(byte[] b, int off, int n) throws IOException {
                    if ("space".equals(fault)) throw new IOException();
                    data.write(b, off, n);
                }
                public void close() throws IOException {
                    if ("close".equals(fault)) throw new IOException();
                    super.close();
                }
            };
        }
        public InputStream readBack() {
            byte[] bytes = data.toByteArray();
            if ("corrupt".equals(fault)) bytes[0]++;
            if ("short".equals(fault)) return new ByteArrayInputStream(new byte[0]);
            return new ByteArrayInputStream(bytes);
        }
        public String publish() throws IOException {
            if ("publish".equals(fault)) throw new IOException();
            published = true;
            return "renamed.zip";
        }
        public boolean discard() { return deleted = canDelete; }
    }

    @Test public void chunksAndOriginalAreByteExact() throws Exception {
        byte[] source = new byte[3 * 524288 + 71];
        new Random(8).nextBytes(source);
        for (boolean stream : new boolean[]{false, true}) {
            Fake target = new Fake();
            try (SaveSession s = new SaveSession(target, source.length)) {
                if (stream) s.copy(new ByteArrayInputStream(source));
                else for (int i = 0; i < source.length; i += 524288)
                    s.write(Arrays.copyOfRange(source, i, Math.min(source.length, i + 524288)));
                assertEquals("renamed.zip", s.commit());
                assertEquals(source.length, s.bytes());
            }
            assertTrue(target.published);
            assertFalse(target.deleted);
            assertArrayEquals(source, target.data.toByteArray());
        }
    }

    @Test public void failureAndCancellationRollBackOnlyPendingFile() throws Exception {
        for (String fault : new String[]{"open", "space", "close", "corrupt", "short", "publish", "length"}) {
            Fake target = new Fake();
            target.fault = fault;
            assertThrows(IOException.class, () -> {
                try (SaveSession s = new SaveSession(target, fault.equals("length") ? 3 : 2)) {
                    s.write(new byte[]{2, 4});
                    s.commit();
                }
            });
            assertTrue(fault, target.deleted);
            assertFalse(target.published);
        }
        Fake target = new Fake();
        target.canDelete = false;
        SaveSession session = new SaveSession(target, -1);
        session.write(new byte[]{5});
        assertThrows(SaveSession.CleanupFailed.class, session::close);
        assertFalse(target.deleted);
        assertFalse(target.published);
    }

    @Test public void uniqueNamesAndIdentityGuard() {
        Set<String> names = new HashSet<>(Arrays.asList("a.md", "a (1).md"));
        assertEquals("A (2).md", SaveSession.unique("A.md", names));
        assertEquals(".notes", SaveSession.unique(".notes", names));
        Set<String> ids = Collections.singleton("existing");
        assertFalse(SaveSession.fresh("existing", "root", ids));
        assertFalse(SaveSession.fresh("root", "root", ids));
        assertTrue(SaveSession.fresh("returned", "root", ids));
    }
}
