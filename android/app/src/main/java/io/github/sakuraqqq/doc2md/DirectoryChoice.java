package io.github.sakuraqqq.doc2md;

import java.io.IOException;
import java.util.Collections;
import java.util.HashSet;
import java.util.Set;

// 只管理保存目录取得的授权。申请前先登记，进程中断后也能回收未提交的授权。
final class DirectoryChoice {
    record State(String tree, String name, Set<String> pending) {}

    interface Store {
        State read();
        void persist(State state) throws IOException;
        String acquire(String tree) throws IOException;
        boolean release(String tree);
    }

    private final Store store;

    DirectoryChoice(Store store) {
        this.store = store;
    }

    State current() {
        State state = store.read();
        if (state.pending().isEmpty()) return state;
        Set<String> pending = new HashSet<>(state.pending());
        pending.remove(state.tree());
        pending.removeIf(store::release);
        if (!pending.equals(state.pending())) {
            try {
                store.persist(new State(state.tree(), state.name(), pending));
            } catch (IOException ignored) {
                // 回收记录仍在，下次重试。已提交的当前目录不受影响。
            }
        }
        return store.read();
    }

    State select(String tree) throws IOException {
        State old = current();
        boolean takeNew = !tree.isEmpty() && !tree.equals(old.tree());
        if (takeNew) {
            if (!old.pending().isEmpty()) throw new IOException("release pending");
            store.persist(new State(old.tree(), old.name(), Collections.singleton(tree)));
        }
        try {
            String name = tree.isEmpty() ? "" : store.acquire(tree);
            Set<String> pending = new HashSet<>(old.pending());
            if (!old.tree().isEmpty() && !old.tree().equals(tree)) pending.add(old.tree());
            store.persist(new State(tree, name, pending));
        } finally {
            current();
        }
        return store.read();
    }
}
