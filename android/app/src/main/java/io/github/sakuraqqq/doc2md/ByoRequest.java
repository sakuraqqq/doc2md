package io.github.sakuraqqq.doc2md;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.URI;
import java.net.URISyntaxException;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Objects;

final class ByoRequest {
    private static final int MAX_RESPONSE_CHARS = 4 * 1024 * 1024;
    private final HttpURLConnection connection;
    private volatile boolean cancelled;

    ByoRequest(HttpURLConnection connection) {
        this.connection = connection;
    }

    static void checkRevision(String expected, String actual) {
        if (!Objects.equals(expected, actual)) throw new IllegalStateException();
    }

    static void checkContent(String content, String key) {
        if (!key.isEmpty() && content.contains(key)) throw new IllegalStateException();
    }

    static void checkTarget(String saved, String requested) {
        if (!saved.equals(requested)) throw new IllegalArgumentException();
    }

    // 只接受页面规范化后的目标。明文主机必须是 IP 字面量，不能通过 DNS 判断内网。
    static URL endpoint(String value) throws IOException {
        // URL 会吞掉部分前导控制字符，必须先检查原串。
        for (int i = 0; i < value.length(); i++) {
            char ch = value.charAt(i);
            if (ch <= 0x20 || ch == 0x7f) throw new IOException();
        }
        URI uri;
        try {
            uri = new URI(value).parseServerAuthority();
        } catch (URISyntaxException invalid) {
            throw new IOException();
        }
        // normalize 不处理编码点段，也可能保留越过根目录的 ".."。
        String path = uri.getPath();
        if (!uri.isAbsolute() || uri.getRawAuthority() == null || uri.getRawAuthority().endsWith(":")
                || !value.equals(uri.normalize().toString()) || path.contains("/../") || path.contains("/./")) {
            throw new IOException();
        }
        URL url = uri.toURL();
        int port = url.getPort();
        if (port != -1 && (port < 1 || port > 65535)) throw new IOException();
        String host = url.getHost();
        if (host.isEmpty() || url.getUserInfo() != null || url.getQuery() != null || url.getRef() != null
                || value.contains("\\") || url.getAuthority().contains("%") || !value.endsWith("/chat/completions")) {
            throw new IOException();
        }
        if ("https".equals(url.getProtocol())) return url;
        if ("http".equals(url.getProtocol()) && local(host)) return url;
        throw new IOException();
    }

    private static boolean local(String host) throws IOException {
        if (host.startsWith("[") && host.endsWith("]")) {
            String literal = host.substring(1, host.length() - 1);
            if (!literal.contains(":") || !literal.matches("[0-9a-fA-F:]+")) return false;
            InetAddress ip = InetAddress.getByName(literal);
            byte[] bytes = ip.getAddress();
            return bytes.length == 16 && (ip.isLoopbackAddress() || ip.isLinkLocalAddress() || (bytes[0] & 254) == 252);
        }
        String[] parts = host.split("\\.", -1);
        if (parts.length != 4) return false;
        for (String part : parts) {
            if (!part.matches("0|[1-9][0-9]{0,2}") || Integer.parseInt(part) > 255) return false;
        }
        int a = Integer.parseInt(parts[0]), b = Integer.parseInt(parts[1]);
        return a == 127 || a == 10 || (a == 172 && b >= 16 && b <= 31)
            || (a == 192 && b == 168) || (a == 169 && b == 254) || (a == 100 && b >= 64 && b <= 127);
    }

    void prepare(String key) throws IOException {
        connection.setInstanceFollowRedirects(false);
        connection.setUseCaches(false);
        connection.setConnectTimeout(30000);
        connection.setReadTimeout(600000);
        connection.setRequestMethod("POST");
        connection.setDoOutput(true);
        connection.setRequestProperty("Content-Type", "application/json");
        if (!key.isEmpty()) connection.setRequestProperty("Authorization", "Bearer " + key);
    }

    void markCancelled() {
        cancelled = true;
    }

    void cancel() {
        markCancelled();
        try {
            connection.disconnect();
        } catch (RuntimeException ignored) {
            // 单个连接清理失败不能中断其他请求的释放。
        }
    }

    int send(String body) throws IOException {
        byte[] data = body.getBytes(StandardCharsets.UTF_8);
        if (cancelled) throw new IOException();
        connection.setFixedLengthStreamingMode(data.length);
        try (OutputStream out = connection.getOutputStream()) {
            if (cancelled) throw new IOException();
            out.write(data);
        }
        return connection.getResponseCode();
    }

    String response() throws IOException {
        try (BufferedReader reader = new BufferedReader(
                new InputStreamReader(connection.getInputStream(), StandardCharsets.UTF_8))) {
            // 为 UTF-16 缓冲区扩容、字符串副本和后续 JSON 解析留出余量。
            Runtime runtime = Runtime.getRuntime();
            long available = runtime.maxMemory() - runtime.totalMemory() + runtime.freeMemory();
            int limit = (int) Math.min(MAX_RESPONSE_CHARS, available / 8);
            StringBuilder result = new StringBuilder();
            char[] buffer = new char[8192];
            int count;
            while ((count = reader.read(buffer, 0, Math.min(buffer.length, limit - result.length() + 1))) != -1) {
                if (cancelled || count > limit - result.length()) throw new IOException();
                result.append(buffer, 0, count);
            }
            return result.toString();
        }
    }
}
