# bloody.file

File-backed `bloody.Storage` plug-in for one server or local development.

## Usage

```blood
provide { std.sys.SystemFs, bloody.file.Files("runs") } {
    bloody.run<u64>("order-42") { r =>
        r.step<u64>("total") { 100 }?
    }?
}
```

Use `std.sys.MemFs` instead of `std.sys.SystemFs` in tests.

## Concurrency

Opening a log creates an `open` file with `.CreateNew`. While that file exists,
any other writer trying to open the same log fails with `bloody.Storage.Error.Busy`.
Entries are written with `.CreateNew` after checking that `n - 1` exists (for `n > 0`),
failing with `bloody.Storage.Error.Conflict` if the slot is already taken or out of order.

## Stale lock recovery

If a process dies before `close` runs, the `open` file stays on disk and future
opens fail with `Busy`. Once you are sure no writer is still running for that log,
remove the lock file with:

```blood
bloody.file.unlock("runs", "order-42")
```

Calling `unlock` when no lock file exists does nothing.

## Path safety

Log IDs are lowercase hex-encoded byte-for-byte before joining with `dir`:

- `x` becomes `<dir>/78`
- `../x` becomes `<dir>/2e2e2f78`
- `a/b` becomes `<dir>/612f62`

Distinct IDs never collide, and path separators or `..` segments cannot escape `dir`.

## Disk cost

Each log is a folder under `dir` containing:

- one file per entry: `0`, `1`, `2`, and so on
- one `open` lock file while a request holds the log open

Because every entry is its own file, long runs consume one inode per saved step
and reopening a log reads every entry file sequentially.
