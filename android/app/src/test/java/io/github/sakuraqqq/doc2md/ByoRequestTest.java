package io.github.sakuraqqq.doc2md;

import static org.junit.Assert.*;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import org.junit.Test;

public class ByoRequestTest {
    private static final String PATH = "/v1/chat/completions";

    @Test public void denyAmbiguousAndPublicCleartext() {
        for (String base : new String[] { "http://host", ipv4(8, 8, 8, 8), "http://127.1",
            "http://0177.0.0.1", "http://2130706433", "http://[::ffff:7f00:1]",
            "http://[2001:db8::1]", ipv4(100, 128, 0, 1), ipv4(172, 32, 0, 1),
            "https://user@host", "https://example.com?x", "file:///tmp", "https://host\\@example.com" }) {
            assertThrows(Exception.class, () -> ByoRequest.endpoint(base + PATH));
        }
    }

    private static String ipv4(int a, int b, int c, int d) {
        return "http://" + a + "." + b + "." + c + "." + d;
    }

    @Test public void localLiteralsAndHttpsAllowed() throws Exception {
        for (String base : new String[] { "http://127.0.0.1:8080", ipv4(10, 0, 0, 1), ipv4(172, 31, 1, 1),
            ipv4(192, 168, 1, 1), ipv4(100, 64, 0, 1), ipv4(100, 127, 255, 254), ipv4(169, 254, 1, 1),
            "http://[::1]", "http://[fe80::1]", "http://[fd00::1]", "https://example.com" }) {
            assertEquals(base + PATH, ByoRequest.endpoint(base + PATH).toString());
        }
    }

    @Test public void rejectControlsAndWhitespaceBeforeUrlParsing() {
        for (String prefix : new String[] { "\r\n", "\0", " ", "\t", "\u007f", "\u001f" }) {
            assertThrows(IOException.class, () -> ByoRequest.endpoint(prefix + "https://example.com" + PATH));
            assertThrows(IOException.class, () -> ByoRequest.endpoint("https://example.com/a" + prefix + "b" + PATH));
        }
    }

    @Test public void requireValidPort() throws Exception {
        for (String port : new String[] { "0", "65536", "99999", "-1", "+443", "" }) {
            assertThrows(IOException.class, () -> ByoRequest.endpoint("https://example.com:" + port + PATH));
        }
        for (int port : new int[] { 1, 65535 }) {
            assertEquals(port, ByoRequest.endpoint("https://example.com:" + port + PATH).getPort());
        }
    }

    @Test public void rejectNonCanonicalPaths() throws Exception {
        for (String path : new String[] { "/a/..", "/a/.", "/..", "/a/%2e%2E", "/a/.%2e", "/bad%" }) {
            assertThrows(IOException.class, () -> ByoRequest.endpoint("https://example.com" + path + PATH));
        }
        String escaped = "https://example.com/ocr%20api" + PATH;
        assertEquals(escaped, ByoRequest.endpoint(escaped).toString());
    }

    private static ByoRequest successfulResponse(InputStream input) throws Exception {
        HttpURLConnection mock = new HttpURLConnection(new URL("https://example.com" + PATH)) {
            @Override public int getResponseCode() { return 200; }
            @Override public InputStream getInputStream() { return input; }
            @Override public void disconnect() {}
            @Override public void connect() {}
            @Override public boolean usingProxy() { return false; }
        };
        assertEquals(200, mock.getResponseCode());
        return new ByoRequest(mock);
    }

    @Test public void oversizedSuccessStopsBeforeReadingTheWholeBody() throws Exception {
        int limit = 4 * 1024 * 1024;
        ByteArrayInputStream stream = new ByteArrayInputStream(new byte[limit + 32768]);
        ByoRequest request = successfulResponse(stream);
        assertThrows(IOException.class, request::response);
        assertTrue(stream.available() > 0);
        ByoRequest oneOver = successfulResponse(new ByteArrayInputStream(new byte[limit + 1]));
        assertThrows(IOException.class, oneOver::response);
    }

    @Test public void responseLimitCountsDecodedCharacters() throws Exception {
        int limit = 4 * 1024 * 1024;
        byte[] text = "图".repeat(limit).getBytes(StandardCharsets.UTF_8);
        assertEquals(limit, successfulResponse(new ByteArrayInputStream(text)).response().length());
    }

    private static String readJson(String extra) throws Exception {
        String raw = "{\"choices\":[{\"message\":{\"content\":\"ok\"}}],\"extra\":" + extra + "}";
        return successfulResponse(new ByteArrayInputStream(raw.getBytes(StandardCharsets.UTF_8))).response();
    }

    @Test public void rejectDeepSuccessEvenOutsideChoices() throws Exception {
        readJson("[".repeat(63) + "0" + "]".repeat(63));
        for (int depth : new int[] { 64, 4000, 500000 }) {
            assertThrows(IOException.class, () -> readJson("[".repeat(depth) + "0" + "]".repeat(depth)));
        }
        assertThrows(IOException.class, () -> readJson("{\"a\":".repeat(4000) + "0" + "}".repeat(4000)));
    }

    @Test public void rejectWideSuccessBeforeBuildingAnObjectTree() throws Exception {
        readJson("[" + "1.5,".repeat(1000) + "0]");
        assertThrows(IOException.class, () -> readJson("[" + "1.5,".repeat(375000) + "0]"));
        assertThrows(IOException.class, () -> readJson("[" + "{},".repeat(20000) + "0]"));
        assertThrows(IOException.class, () -> readJson("[" + ",".repeat(50000) + "]"));
    }

    @Test public void delimitersInOcrTextAreNotStructure() throws Exception {
        String text = "\"图\\\"\\\\[]{}:,;/#'\\u005b" + "[{,:".repeat(50000) + "\\\\\"";
        assertTrue(readJson(text).contains(text));
    }

    @Test public void rejectLenientSyntaxThatCanHideStructure() {
        String deep = "[".repeat(4000) + "0" + "]".repeat(4000);
        assertThrows(IOException.class, () -> readJson("/*\"*/" + deep + "/*\"*/"));
        assertThrows(IOException.class, () -> readJson("['\"'," + deep + ",'\"']"));
        assertThrows(IOException.class, () -> readJson("[a\"," + deep + ",a\"]"));
        assertThrows(IOException.class, () -> readJson("[" + "1;".repeat(50000) + "1]"));
    }

    @Test public void controlsCannotTurnQuotesIntoBareLiteralText() {
        String deep = "[".repeat(4000) + "0" + "]".repeat(4000);
        assertThrows(IOException.class, () -> readJson("[\0\"," + deep + ",\0\"]"));
    }

    @Test public void noSecondHopAndCancelDisconnects() throws Exception {
        String secret = UUID.randomUUID().toString();
        URL url = new URL("https://example.com" + PATH);
        boolean[] closed = { false };
        HttpURLConnection mock = new HttpURLConnection(url) {
            @Override public void disconnect() { closed[0] = true; }
            @Override public void connect() { fail(); }
            @Override public boolean usingProxy() { return false; }
        };
        ByoRequest request = new ByoRequest(mock);
        request.prepare(secret);
        assertFalse(mock.getInstanceFollowRedirects());
        assertFalse(mock.getUseCaches());
        assertEquals("POST", mock.getRequestMethod());
        assertTrue(("Bearer " + secret).equals(mock.getRequestProperty("Authorization")));
        request.cancel();
        assertTrue(closed[0]);
        assertThrows(Exception.class, () -> request.send("{}"));
    }

    @Test public void storedCredentialsUseJavascriptWhitespaceButRejectRawLineBreaks() throws Exception {
        String pad = "\t\u000b\f \u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007"
            + "\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff";
        String secret = UUID.randomUUID().toString();
        for (String value : new String[] { "", secret, "\u001c" + secret + "\u0085" }) {
            HttpURLConnection mock = new HttpURLConnection(new URL("https://example.com" + PATH)) {
                @Override public void disconnect() {}
                @Override public void connect() { fail(); }
                @Override public boolean usingProxy() { return false; }
            };
            ByoRequest req = new ByoRequest(mock);
            req.prepare(pad + value + pad);
            if (value.isEmpty()) assertNull(mock.getRequestProperty("Authorization"));
            else assertTrue(("Bearer " + value).equals(mock.getRequestProperty("Authorization")));
            for (String raw : new String[] { "\r" + secret, secret + "\n", secret + "\r\n" + secret }) {
                assertThrows(IllegalArgumentException.class, () -> req.prepare(raw));
            }
        }
    }

    @Test public void echoedCredentialsCannotBecomeMarkdown() {
        String secret = UUID.randomUUID().toString();
        assertThrows(IllegalStateException.class, () -> ByoRequest.checkContent("Bearer " + secret, secret));
        ByoRequest.checkContent("OCR", "");
        ByoRequest.checkContent("OCR", secret);
    }

    @Test public void staleAndCrossEndpointReuseRejected() {
        assertThrows(Exception.class, () -> ByoRequest.checkRevision("old", "new"));
        assertThrows(Exception.class, () -> ByoRequest.checkRevision(null, "new"));
        assertThrows(Exception.class, () -> ByoRequest.checkRevision("old", null));
        assertThrows(Exception.class, () -> ByoRequest.checkTarget("a", "b"));
        ByoRequest.checkRevision(null, null);
        ByoRequest.checkTarget("a", "a");
    }
}
