package io.github.sakuraqqq.doc2md;

import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.system.Os;
import android.system.OsConstants;
import java.io.File;
import java.io.FileDescriptor;
import java.security.KeyStore;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;

final class AndroidByoKeys implements ByoVault.Platform {
    private static final String PROVIDER = "AndroidKeyStore";
    private static final String ALIAS = "doc2md.byo.v1";

    private KeyStore open() throws Exception {
        KeyStore store = KeyStore.getInstance(PROVIDER);
        store.load(null);
        return store;
    }

    @Override
    public SecretKey get(boolean create) throws Exception {
        KeyStore store = open();
        if (store.containsAlias(ALIAS)) return (SecretKey) store.getKey(ALIAS, null);
        if (!create) return null;
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, PROVIDER);
        generator.init(new KeyGenParameterSpec.Builder(ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setKeySize(256)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setRandomizedEncryptionRequired(true)
            .build());
        return generator.generateKey();
    }

    @Override
    public void delete() throws Exception {
        KeyStore store = open();
        if (store.containsAlias(ALIAS)) store.deleteEntry(ALIAS);
        if (store.containsAlias(ALIAS)) throw new java.security.KeyStoreException();
    }

    @Override
    public void replace(File source, File target) throws Exception {
        Os.rename(source.getPath(), target.getPath());
    }

    @Override
    public void sync(File directory) throws Exception {
        FileDescriptor fd = Os.open(directory.getPath(), OsConstants.O_RDONLY, 0);
        try {
            Os.fsync(fd);
        } finally {
            Os.close(fd);
        }
    }
}
