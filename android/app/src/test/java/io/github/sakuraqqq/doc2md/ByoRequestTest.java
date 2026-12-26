package io.github.sakuraqqq.doc2md;

import static org.junit.Assert.*;
import java.net.HttpURLConnection;
import java.net.URL;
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
