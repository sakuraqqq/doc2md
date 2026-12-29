package io.github.sakuraqqq.doc2md;

import static org.junit.Assert.*;
import java.io.IOException;
import java.util.*;
import org.junit.Test;

public class DirectoryChoiceTest {
    static class Store implements DirectoryChoice.Store {
        DirectoryChoice.State state = new DirectoryChoice.State("", "", Collections.emptySet());
        Set<String> grants = new HashSet<>();
        String bad = "", stuck = "", failCommit = "";
        public DirectoryChoice.State read() { return state; }
        public void persist(DirectoryChoice.State next) throws IOException {
            if (!failCommit.isEmpty() && next.tree().equals(failCommit)) throw new IOException();
            state = next;
        }
        public String acquire(String tree) throws IOException {
            grants.add(tree);
            if (tree.equals(bad)) throw new IOException();
            return "Folder " + tree;
        }
        public boolean release(String tree) {
            assertNotEquals(state.tree(), tree);
            if (tree.equals(stuck)) return false;
            grants.remove(tree);
            return true;
        }
    }
    @Test public void switchReselectAndRestore() throws Exception {
        Store store = new Store();
        DirectoryChoice choice = new DirectoryChoice(store);
        for (String tree : new String[]{"A", "A", "B", "A"}) {
            choice.select(tree);
            assertEquals(Collections.singleton(tree), store.grants);
            assertEquals("Folder " + tree, new DirectoryChoice(store).current().name());
        }
        choice.select("");
        assertTrue(store.grants.isEmpty());
        assertTrue(store.state.tree().isEmpty());
    }
    @Test public void failedValidationOrCommitKeepsOldSelection() throws Exception {
        Store store = new Store();
        DirectoryChoice choice = new DirectoryChoice(store);
        choice.select("old");
        store.bad = "bad";
        store.failCommit = "uncommitted";
        for (String tree : new String[]{"bad", "uncommitted"}) {
            assertThrows(IOException.class, () -> choice.select(tree));
            assertEquals("old", store.state.tree());
            assertEquals(Collections.singleton("old"), store.grants);
        }
    }
    @Test public void blockedReleaseBoundsGrantsAndAllowsDefault() throws Exception {
        Store store = new Store();
        DirectoryChoice choice = new DirectoryChoice(store);
        choice.select("A");
        store.stuck = "A";
        choice.select("B");
        assertFalse(store.state.pending().isEmpty());
        assertThrows(IOException.class, () -> choice.select("C"));
        assertEquals(2, store.grants.size());
        choice.select("");
        assertTrue(store.state.tree().isEmpty());
        assertEquals(Collections.singleton("A"), store.grants);
        store.stuck = "";
        assertTrue(new DirectoryChoice(store).current().pending().isEmpty());
        assertTrue(store.grants.isEmpty());
    }
}
