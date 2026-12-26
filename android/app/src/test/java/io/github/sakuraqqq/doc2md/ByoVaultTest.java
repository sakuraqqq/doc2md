package io.github.sakuraqqq.doc2md;

import static org.junit.Assert.*;

import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.security.GeneralSecurityException;
import java.util.Arrays;
import java.util.UUID;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

public class ByoVaultTest {
    @Rule public final TemporaryFolder folder = new TemporaryFolder();
    private final String marker = UUID.randomUUID().toString();
    private final MemoryKeys keys = new MemoryKeys();

    private static class MemoryKeys implements ByoVault.Platform {
        SecretKey key;
        int generated;
        boolean failDelete;
        boolean failSync;

        public SecretKey get(boolean create) throws Exception {
            if (key == null && create) {
                KeyGenerator generator = KeyGenerator.getInstance("AES");
                generator.init(256);
                key = generator.generateKey();
                generated++;
            }
            return key;
        }

        public void delete() {
            if (!failDelete) key = null;
        }

        public void replace(File source, File target) throws IOException {
            Files.move(source.toPath(), target.toPath(),
                StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
        }

        public void sync(File directory) throws IOException {
            if (failSync || !directory.isDirectory()) throw new IOException();
        }
    }

    private ByoVault open() {
        return new ByoVault(folder.getRoot(), keys);
    }

    private File record() {
        return new File(folder.getRoot(), "byo.v1");
    }

    private File pending() {
        return new File(folder.getRoot(), "byo.v1.tmp");
    }

    private byte[] bytes() throws IOException {
        return Files.readAllBytes(record().toPath());
    }

    @Test public void emptyReadNeverCreatesKeyOrFile() throws Exception {
        assertNull(open().read());
        assertEquals(0, keys.generated);
        assertEquals(0, folder.getRoot().list().length);
    }

    @Test public void ciphertextSurvivesReopenWithFreshIvAndNoPlaintext() throws Exception {
        String value = "模型 " + marker;
        open().write(value);
        byte[] first = bytes();
        assertEquals(1, folder.getRoot().list().length);
        assertFalse(new String(first, java.nio.charset.StandardCharsets.ISO_8859_1).contains(marker));
        assertTrue(value.equals(open().read()));
        open().write(value);
        assertFalse(Arrays.equals(Arrays.copyOf(first, 12), Arrays.copyOf(bytes(), 12)));
        assertEquals(1, keys.generated);
        assertTrue(value.equals(open().read()));
    }

    @Test public void tamperingAndTruncationAreNotEmptyState() throws Exception {
        open().write(marker);
        byte[] original = bytes();
        for (int at : new int[] { 0, original.length / 2, original.length - 1 }) {
            byte[] changed = original.clone();
            changed[at] ^= 1;
            Files.write(record().toPath(), changed);
            assertThrows(GeneralSecurityException.class, () -> open().read());
        }
        Files.write(record().toPath(), new byte[0]);
        assertThrows(IOException.class, () -> open().read());
        open().clear();
        assertNull(keys.key);
        assertNull(open().read());
    }

    @Test public void missingOrWrongKeyDoesNotRegenerateUntilClear() throws Exception {
        open().write(marker);
        byte[] original = bytes();
        keys.key = null;
        assertThrows(GeneralSecurityException.class, () -> open().read());
        assertThrows(GeneralSecurityException.class, () -> open().write(marker));
        assertEquals(1, keys.generated);
        keys.get(true);
        assertThrows(GeneralSecurityException.class, () -> open().read());
        assertArrayEquals(original, bytes());
        open().clear();
        open().write(marker);
        assertTrue(marker.equals(open().read()));
    }

    @Test public void interruptedWritesNeverPromoteStagingBytes() throws Exception {
        open().write(marker);
        Files.move(record().toPath(), pending().toPath());
        assertNull(open().read());
        assertFalse(pending().exists());
        open().write(marker);
        Files.write(pending().toPath(), new byte[] { 1 });
        assertTrue(marker.equals(open().read()));
        assertFalse(pending().exists());
    }

    @Test public void failedStagingPreservesCommittedBytes() throws Exception {
        open().write(marker);
        byte[] original = bytes();
        assertTrue(pending().mkdir());
        assertThrows(IOException.class, () -> open().write("replacement"));
        assertArrayEquals(original, bytes());
        assertTrue(pending().delete());
        assertTrue(marker.equals(open().read()));
    }

    @Test public void failedReadbackNeverCommitsOrLeavesStagingBytes() throws Exception {
        open().write(marker);
        byte[] original = bytes();
        MemoryKeys lost = new MemoryKeys() {
            @Override public SecretKey get(boolean create) {
                return pending().exists() ? null : keys.key;
            }
        };
        ByoVault broken = new ByoVault(folder.getRoot(), lost);
        assertThrows(GeneralSecurityException.class, () -> broken.write("replacement"));
        assertFalse(pending().exists());
        assertArrayEquals(original, bytes());
        assertTrue(marker.equals(open().read()));
    }

    @Test public void unavailableDirectoryIsNotAnEmptyVault() {
        ByoVault unavailable = new ByoVault(record(), keys);
        assertThrows(IOException.class, unavailable::read);
    }

    @Test public void interruptedCommitRequiresDurabilityBeforeMigrationCanResume() throws Exception {
        keys.failSync = true;
        assertThrows(IOException.class, () -> open().write(marker));
        assertThrows(IOException.class, () -> open().read());
        keys.failSync = false;
        assertTrue(marker.equals(open().read()));
        assertEquals(1, keys.generated);
    }

    @Test public void failedRenameExposesOnlyCiphertextAndKeepsOriginal() throws Exception {
        open().write(marker);
        byte[] original = bytes();
        MemoryKeys refusing = new MemoryKeys() {
            @Override public void replace(File source, File target) throws IOException {
                byte[] staged = Files.readAllBytes(source.toPath());
                assertFalse(new String(staged, java.nio.charset.StandardCharsets.ISO_8859_1).contains(marker));
                throw new IOException();
            }
        };
        refusing.key = keys.key;
        ByoVault broken = new ByoVault(folder.getRoot(), refusing);
        assertThrows(IOException.class, () -> broken.write(marker));
        assertFalse(pending().exists());
        assertArrayEquals(original, bytes());
    }
    @Test public void clearChecksDeletionAndIsRetryable() throws Exception {
        open().write(marker);
        Files.copy(record().toPath(), pending().toPath());
        keys.failDelete = true;
        assertThrows(GeneralSecurityException.class, () -> open().clear());
        keys.failDelete = false;
        open().clear();
        open().clear();
        assertNull(keys.key);
        assertEquals(0, folder.getRoot().list().length);
    }
}
