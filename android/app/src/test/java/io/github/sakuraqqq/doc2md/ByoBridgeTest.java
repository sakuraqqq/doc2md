package io.github.sakuraqqq.doc2md;

import static org.junit.Assert.*;
import java.lang.reflect.Field;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import org.junit.Test;

public class ByoBridgeTest {
    // 只在 JVM 中构造已登记的在途请求，避免启动 Android 或发出真实请求。
    @SuppressWarnings("unchecked")
    private static Map<String, ByoRequest> requests(ByoBridge bridge, String name) throws Exception {
        Field field = ByoBridge.class.getDeclaredField(name);
        field.setAccessible(true);
        return (Map<String, ByoRequest>) field.get(bridge);
    }

    private static ByoRequest request(Runnable onDisconnect) throws Exception {
        return new ByoRequest(new HttpURLConnection(new URL("https://example.com")) {
            @Override public void disconnect() { onDisconnect.run(); }
            @Override public void connect() { fail(); }
            @Override public boolean usingProxy() { return false; }
        });
    }

    @Test public void closeDetachesOnlyOwnedRequestsAndDisconnectsOffCaller() throws Exception {
        ByoBridge bridge = new ByoBridge();
        Map<String, ByoRequest> active = requests(bridge, "ACTIVE");
        Map<String, ByoRequest> owned = requests(bridge, "owned");
        Thread caller = Thread.currentThread();
        AtomicBoolean onCaller = new AtomicBoolean();
        AtomicBoolean foreign = new AtomicBoolean();
        CountDownLatch disconnected = new CountDownLatch(2);
        ByoRequest newer = request(() -> foreign.set(true));
        owned.put("reused", request(() -> foreign.set(true)));
        active.put("reused", newer);
        try {
            for (String id : new String[] { "first", "second" }) {
                ByoRequest req = request(() -> {
                    if (Thread.currentThread() == caller) onCaller.set(true);
                    disconnected.countDown();
                });
                active.put(id, req);
                owned.put(id, req);
            }
            bridge.close();
            bridge.close();
            assertTrue(owned.isEmpty());
            assertFalse(active.containsKey("first"));
            assertFalse(active.containsKey("second"));
            assertSame(newer, active.get("reused"));
            assertTrue(disconnected.await(3, TimeUnit.SECONDS));
            assertFalse(onCaller.get());
            assertFalse(foreign.get());
        } finally {
            active.remove("reused");
            active.remove("first");
            active.remove("second");
        }
    }

    @Test public void brokenDisconnectCannotPreventOtherCleanup() throws Exception {
        ByoBridge bridge = new ByoBridge();
        Map<String, ByoRequest> active = requests(bridge, "ACTIVE");
        Map<String, ByoRequest> owned = requests(bridge, "owned");
        CountDownLatch attempted = new CountDownLatch(2);
        try {
            for (String id : new String[] { "a", "b" }) {
                ByoRequest req = request(() -> {
                    attempted.countDown();
                    throw new IllegalStateException();
                });
                active.put(id, req);
                owned.put(id, req);
            }
            bridge.close();
            assertTrue(attempted.await(3, TimeUnit.SECONDS));
            assertTrue(owned.isEmpty());
        } finally {
            active.remove("a");
            active.remove("b");
        }
    }
}
