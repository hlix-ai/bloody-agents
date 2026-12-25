# Storage Backends

Choose a `bloody.Storage` implementation matching your deployment target.

| Backend | Package | Capabilities | Best for | Status |
| --- | --- | --- | --- | --- |
| `Storage.Memory` | `bloody` | `caps: [.Clock, .Scheduler, .Stdio]` | Unit tests, offline examples, ephemeral demos | `0.1` |
| `bloody.file.Files(dir)` | `bloody.file` | `.Fs` | Local development or a single server | `0.1` |
| `WorkerStorage` (Durable Objects) | `bloody.workers` | JS host | Cloudflare Workers edge deployments | `0.1` |
| `bloody.sql.PostgresStorage` | `bloody.sql` | `caps: [.Clock, .Scheduler, .Stdio]` (`SqlDriver`) | Shared PostgreSQL deployments | `0.3` |
| `bloody.sql.D1Storage` | `bloody.sql` | `caps: [.Clock, .Scheduler, .Stdio]` (`SqlDriver`) | Shared Cloudflare D1 / SQLite deployments | `0.3` |
| `createD1Storage(db)` | `packages/workers/d1.mjs` | JS host (`D1Database`) | Workers using Cloudflare D1 instead of Durable Objects | `0.3` |

## `Storage.Memory` (`0.1`)

Built into `packages/core/storage.blood`. Keeps all logs and open-lock sets inside an in-memory `std.sync.Mutex<Logs>`. Ideal for `blood test` suites and fast offline iteration; state vanishes when the process exits.

## `bloody.file.Files(dir)` (`0.1`)

Single-node filesystem plug-in ([`packages/file/README.md`](../../packages/file/README.md)):

```blood
provide { std.sys.SystemFs, bloody.file.Files("runs") } {
    bloody.run<u64>("order-42") { r =>
        r.step<u64>("total") { 100 }?
    }?
}
```

Use `std.sys.MemFs` in place of `std.sys.SystemFs` in tests.

- **Concurrency:** `open` creates `<dir>/<hex_id>/open` with `.CreateNew` (failing `Busy` if present). `append` checks that entry `n - 1` exists (for `n > 0`) and writes `<n>` with `.CreateNew` (failing `Conflict` if out of order or taken).
- **Path safety:** Log IDs are lowercase hex-encoded byte-for-byte (`../x` becomes `<dir>/2e2e2f78`, `a/b` becomes `<dir>/612f62`), so untrusted IDs cannot collide or traverse outside `dir`.
- **Stale lock recovery:** If a process crashes before `close`, remove the leftover lock file once you are certain no writer is active:
  ```blood
  bloody.file.unlock("runs", "order-42")
  ```
- **Disk cost:** Each entry is its own file (`0`, `1`, `2`, ...), so long logs consume one inode per step and reopen sequentially.

## Cloudflare Durable Objects (`0.1`)

`bloody.workers.WorkerStorage` delegates to `RunDurableObject` in `packages/workers/worker.mjs`. Each log name maps deterministically to one Durable Object via `env.RUNS.idFromName(log)`, running every transition inside `ctx.storage.transaction`:

- **`/open`:** Grants an exclusive lock lease (`DEFAULT_LEASE_MS = 30_000`) to a caller UUID and returns stored entries in order. Concurrent callers fail with `Busy` (`409`). If a worker dies without closing, lease expiry enables recovery.
- **`/append`:** Checks active lock ownership and exact index match (`meta.count === at`) before writing `e:<at>` and advancing `meta.count` and `meta.lockUntil`.
- **`/close`:** Clears the lease only if held by the closing owner.

See [Cloudflare and Edge](../serving-and-deployment/cloudflare-and-edge.md) for deployment setup.

## PostgreSQL and D1 (`bloody.sql`)

`bloody.sql` ([`packages/sql/README.md`](../../packages/sql/README.md)) implements parameterized `bloody.Storage` layers over a minimal `SqlDriver` service (`caps: [.Clock, .Scheduler, .Stdio]`):

```blood
@derive(Eq, Show)
pub enum SqlError {
    UniqueViolation,
    Failed { why: str },
}

pub shareable service SqlDriver {
    fn exec(sql: str, params: Vec<str>) -> u64 fails { SqlError }
    fn query(sql: str, params: Vec<str>) -> Vec<Vec<str>> fails { SqlError }
}
```

| Item | Description |
| --- | --- |
| `POSTGRES_SCHEMA` | PostgreSQL DDL for `bloody_locks (log_id TEXT PRIMARY KEY)` and `bloody_entries (log_id TEXT NOT NULL, seq BIGINT NOT NULL, entry TEXT NOT NULL, PRIMARY KEY (log_id, seq))` |
| `D1_SCHEMA` | SQLite / D1 DDL using `seq INTEGER NOT NULL` with the same tables and primary keys |
| `PostgresStorage` | `bloody.Storage` layer using `$1`/`$2`/`$3` bound parameters |
| `D1Storage` | `bloody.Storage` layer using `?1`/`?2`/`?3` bound parameters |
| `InMemorySqlDriver` | In-memory `SqlDriver` enforcing lock primary keys, entry uniqueness, and sequence checks for offline testing |

- **Locking:** `open` inserts `log` into `bloody_locks` (mapping `UniqueViolation` to `Busy`), selects entries ordered by `seq ASC`, and releases the lock if the query fails. `close` deletes the lock row best-effort.
- **Atomic `append`:** For `at == 0`, inserts directly (duplicate key -> `Conflict`). For `at > 0`, runs `INSERT ... SELECT ... WHERE (SELECT COUNT(*) FROM bloody_entries WHERE log_id = ...) = ...` (zero rows affected or duplicate key -> `Conflict`).
- **Parameterization:** Run IDs, sequence numbers, and entry payloads are always passed via `params: Vec<str>`, never interpolated into SQL.

### Workers D1 host adapter (`packages/workers/d1.mjs`)

For Cloudflare Workers deployments backed by D1, `packages/workers/d1.mjs` exports `D1_SCHEMA` and `createD1Storage(db)`:

- `initSchema()` applies both `CREATE TABLE IF NOT EXISTS` statements via `db.batch` (falling back to sequential `db.prepare().run()`).
- `open(log)` inserts the lock row and loads entries ordered by `seq ASC`, returning `{ status: -1, entries: [] }` (`Busy`) on unique constraint violations.
- `append(log, at, entry)` checks both `EXISTS (SELECT 1 FROM bloody_locks WHERE log_id = ?)` and `COALESCE((SELECT MAX(seq) + 1 FROM bloody_entries WHERE log_id = ?), 0) = ?` in one parameterized `INSERT ... SELECT`, returning `0` (OK), `-1` (Conflict), or `-2` (Failed).
- `close(log)` deletes the lock row for `log`.

## Writing a custom storage plug-in

1. Create `packages/<name>` with a `package.blood` declaring only the capabilities the backend needs.
2. Implement a `layer` for `bloody.Storage` (`open`, `append`, `close`).
3. Ensure:
   - `append` checks the expected index and writes **atomically** (not read-then-write).
   - Stale locks can be recovered safely (lease expiry or explicit unlock).
   - Run IDs are treated as untrusted input and encoded or parameterised.
4. Pass `bloody.testkit.storage()` in `packages/<name>/tests/*_tests.blood`.
5. Document concurrency, recovery, and storage cost in `packages/<name>/README.md`.

## Next steps

- [Storage Overview](overview.md) — Contract, `verify.Model` proof, and `DieAfter`
- [Cloudflare and Edge](../serving-and-deployment/cloudflare-and-edge.md) — Deploying Durable Objects and D1
- [Feature Matrix](../features.md) — Full feature matrix
