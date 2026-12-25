# Storage Overview

Every run, thread, note, and signal in `bloody-agents` is stored through a single three-method Blood service: `bloody.Storage`.

## The `bloody.Storage` contract

From `packages/core/storage.blood`:

```blood
pub shareable service Storage {
    /// Opens a log for writing and returns its entries. Fails `Busy` while another request has it open.
    fn open(log: str) -> Vec<str> fails { Storage.Error }
    /// Adds the entry number `at`. Fails `Conflict` if that isn't the next one.
    fn append(log: str, at: u64, entry: str) fails { Storage.Error }
    /// Lets the next request open the log.
    fn close(log: str)
}

@derive(Eq, Show)
pub enum Storage.Error { Busy, Conflict, Failed { why: str } }
```

This intentionally narrow contract provides two layers of write protection:

1. **Lock (`open` / `close`):** Rejects concurrent writers on the same log with `Storage.Error.Busy`. Independent logs never contend.
2. **Sequence check (`append(log, at, entry)`):** Rejects writes whose `at` index does not match the exact next slot with `Storage.Error.Conflict`. Even if a stale writer wakes up after a lock expired or was manually unlocked, it cannot overwrite or duplicate an entry.

> **Important:** Eventually consistent key-value stores cannot enforce atomic sequence-checked appends and are **not** suitable backends for `bloody.Storage`.

## Formal verification (`pkg/verify`)

`bloody-agents` pairs exhaustive `verify` proofs with property-based and fault-injection tests:

- **Protocol safety and liveness (`packages/core/tests/order_tests.blood`):** encodes two concurrent requests, two steps, and up to two crashes across all reachable interleavings (`.Proved`). Safety checks `saved-twice`, `skipped`, and `done-again-without-a-crash`; temporal liveness checks `Eventually { Done }` and `LeadsTo { Held, Free }` under weak fairness. Mutation tests verify that disabling the lock (`Bug.NoLock`), the sequence-index check (`Bug.NoPlaceCheck`), or lock release (`Bug.NoRelease`) causes the corresponding proof to fail.
- **Model-to-implementation conformance:** `Spec.conform` proves every reachable edge of `Storage.Memory` (`packages/core/tests/formal_tests.blood`), `bloody.sql.PostgresStorage`, and `bloody.sql.D1Storage` (`packages/sql/tests/formal_tests.blood`) matches the abstract `Storage` model (`.Proved`). `packages/file/tests/formal_tests.blood` exhaustively checks every reachable state and edge of `bloody.file.Files` on `std.sys.MemFs` against the explored state space (including hostile path-like IDs).
- **Concurrent linearizability (`packages/core/tests/formal_tests.blood`):** `Spec.linearizable` proves a recorded multi-task `PoolTasks` history on `Storage.Memory` linearizes against the single-log sequential model (`.Proved`), and rejects a deliberately non-linearizable double-open history.

*Precision note:* model proofs establish `.Proved` verdicts for their modeled state spaces and recorded histories; `verify.property`, `verify.simulate_with`, and `DieAfter` suites describe tested behavior rather than exhaustive proofs.

## Conformance suite and crash injection (`bloody.testkit`)

Every storage plug-in must pass `bloody.testkit.storage()`:

```blood
test "my storage keeps every rule" {
    provide { MyStorage("runs") } { bloody.testkit.storage()? }
}
```

The suite verifies:
- Initial empty read and `Busy` rejection while open.
- Unicode/quote round-tripping (`"one\n\"☂\""`).
- `Conflict` on duplicate (`0`) or out-of-order (`2`) append indices.
- Isolation across distinct logs (`"a"` and `"b"`).
- Isolation and safety for hostile path-like IDs (`"../escape/a"`).

To test crash recovery in your own workflows or agents, wrap any storage layer with `bloody.testkit.DieAfter(appends)`:

```blood
provide { bloody.Storage.Memory, bloody.testkit.DieAfter(1) } {
    // First append succeeds; subsequent appends fail with Storage.Error.Failed { why: "died" }.
}
```

Replaying the run without `DieAfter` must finish without redoing the already-saved step.

## Next steps

- [Storage Backends](backends.md) — Compare `Storage.Memory`, `bloody.file.Files`, Durable Objects, and custom plug-ins
- [Runs and Logs](../core-concepts/runs-and-logs.md) — Log entry format (`v: 1`) and compatibility rules
- [Capabilities and Layers](../core-concepts/capabilities-and-layers.md) — Wiring storage layers with `provide`
