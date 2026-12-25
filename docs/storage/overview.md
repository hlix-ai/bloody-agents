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

## Exhaustive interleaving proof (`verify.Model`)

`packages/core/tests/order_tests.blood` encodes the run protocol as a `verify.Model` state machine covering two concurrent requests, two steps, and up to two crashes across all possible interleavings (up to `100_000` states). It checks three invariants:

- No entry is saved twice (`saved-twice`).
- No step is skipped (`skipped`).
- Step work repeats only after a crash (`done-again-without-a-crash`).

The test suite also proves the proof is load-bearing: disabling either the lock (`Bug.NoLock`) or the sequence-index check (`Bug.NoPlaceCheck`) causes `verify` to find a counterexample and fail.

*Precision note:* the `verify` model proves the state-machine protocol, not every line of implementation code or external filesystem semantics.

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
