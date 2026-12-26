package io.github.sakuraqqq.doc2md;

import java.io.DataInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.util.Objects;
import javax.crypto.Cipher;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

// 同一进程的插件实例可能重叠。调用方须在同一把锁内完成读、修改、提交。
final class ByoVault {
    interface Platform {
        SecretKey get(boolean create) throws Exception;
        void delete() throws Exception;
        void replace(File source, File target) throws Exception;
        void sync(File directory) throws Exception;
    }

    private static final int IV_BYTES = 12;
    private static final int TAG_BITS = 128;
    private final File record;
    private final File pending;
    private final Platform platform;

    ByoVault(File directory, Platform platform) {
        record = new File(Objects.requireNonNull(directory), "byo.v1");
        pending = new File(directory, "byo.v1.tmp");
        this.platform = platform;
    }

    String read() throws Exception {
        // 只有更名后的文件才算提交。首次迁移中断时，旧配置仍在 WebView。
        remove(pending);
        File directory = record.getParentFile();
        if (!directory.isDirectory() || !directory.canRead()) throw new IOException();
        if (!record.exists()) return null;
        // 上一次更名后可能没收到目录同步的确认。旧配置只能在确认后删除。
        platform.sync(directory);
        return decrypt(record);
    }

    void write(String value) throws Exception {
        remove(pending);
        Cipher cipher = cipher(Cipher.ENCRYPT_MODE, null);
        byte[] ciphertext = cipher.doFinal(value.getBytes(StandardCharsets.UTF_8));
        byte[] iv = cipher.getIV();
        if (iv.length != IV_BYTES) throw new GeneralSecurityException();
        try {
            try (FileOutputStream out = new FileOutputStream(pending)) {
                out.write(iv);
                out.write(ciphertext);
                out.getFD().sync();
            }
            // 重新取密钥验读，防止写入不可恢复的密文后才删除旧凭据。
            if (!value.equals(decrypt(pending))) throw new GeneralSecurityException();
            // API 24 起均可用同目录 POSIX rename，绝不能先删旧文件。
            platform.replace(pending, record);
            platform.sync(record.getParentFile());
        } finally {
            remove(pending);
        }
    }

    void clear() throws Exception {
        remove(pending);
        platform.delete();
        if (platform.get(false) != null) throw new GeneralSecurityException();
        remove(record);
        platform.sync(record.getParentFile());
    }

    private static void remove(File file) throws IOException {
        if (file.exists() && (!file.isFile() || !file.delete() || file.exists())) throw new IOException();
    }

    private String decrypt(File file) throws Exception {
        long size = file.length();
        if (!file.isFile() || size < IV_BYTES + TAG_BITS / 8 || size > Integer.MAX_VALUE) throw new IOException();
        // 损坏的长度不能直接用来申请数组。预留密文、明文及 UTF-16 解码空间。
        Runtime runtime = Runtime.getRuntime();
        long available = runtime.maxMemory() - runtime.totalMemory() + runtime.freeMemory();
        if (size > available / 4) throw new IOException();
        byte[] iv = new byte[IV_BYTES];
        byte[] ciphertext = new byte[(int) size - IV_BYTES];
        try (DataInputStream in = new DataInputStream(new FileInputStream(file))) {
            in.readFully(iv);
            in.readFully(ciphertext);
        }
        Cipher cipher = cipher(Cipher.DECRYPT_MODE, iv);
        return new String(cipher.doFinal(ciphertext), StandardCharsets.UTF_8);
    }

    private Cipher cipher(int mode, byte[] iv) throws Exception {
        SecretKey key = platform.get(mode == Cipher.ENCRYPT_MODE && !record.exists());
        if (key == null) throw new GeneralSecurityException();
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        if (mode == Cipher.ENCRYPT_MODE) cipher.init(mode, key);
        else cipher.init(mode, key, new GCMParameterSpec(TAG_BITS, iv));
        cipher.updateAAD(record.getName().getBytes(StandardCharsets.UTF_8));
        return cipher;
    }
}
