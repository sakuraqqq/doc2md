package io.github.sakuraqqq.doc2md;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Objects;

final class ByoRequest {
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
        URL url = new URL(value);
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

    void cancel() {
        cancelled = true;
        connection.disconnect();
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
            StringBuilder result = new StringBuilder();
            char[] buffer = new char[8192];
            int count;
            while ((count = reader.read(buffer)) != -1) {
                if (cancelled) throw new IOException();
                result.append(buffer, 0, count);
            }
            return result.toString();
        }
    }
}
