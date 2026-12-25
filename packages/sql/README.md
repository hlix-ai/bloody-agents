# bloody.sql

Parameterized PostgreSQL and Cloudflare D1 `bloody.Storage` plug-ins built over a
minimal `SqlDriver` service.

## Schemas

Apply the matching schema once before serving traffic.

### PostgreSQL (`bloody.sql.POSTGRES_SCHEMA`)

```sql
CREATE TABLE IF NOT EXISTS bloody_locks (
    log_id TEXT PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS bloody_entries (
    log_id TEXT NOT NULL,
    seq BIGINT NOT NULL,
    entry TEXT NOT NULL,
    PRIMARY KEY (log_id, seq)
);
```

### Cloudflare D1 / SQLite (`bloody.sql.D1_SCHEMA`)

```sql
CREATE TABLE IF NOT EXISTS bloody_locks (
    log_id TEXT PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS bloody_entries (
    log_id TEXT NOT NULL,
    seq INTEGER NOT NULL,
    entry TEXT NOT NULL,
    PRIMARY KEY (log_id, seq)
);
```

## Single-writer lock and sequence check

- `open(log)` inserts `log` into `bloody_locks`. A `SqlError.UniqueViolation` maps
  to `bloody.Storage.Error.Busy`. It then reads `bloody_entries` ordered by `seq ASC`.
  If the query fails, the lock row is deleted before the error propagates.
- `append(log, at, entry)` writes atomically:
  - When `at == 0`, it inserts `(log, 0, entry)` directly; a duplicate primary key
    maps to `bloody.Storage.Error.Conflict`.
  - When `at > 0`, it inserts via `INSERT ... SELECT ... WHERE (SELECT COUNT(*) FROM bloody_entries WHERE log_id = ?) = ?`.
    If zero rows are affected or a unique constraint triggers, it fails with
    `bloody.Storage.Error.Conflict`.
- `close(log)` deletes `log` from `bloody_locks`. Because `bloody.Storage.close`
  does not return errors, any driver failure is handled explicitly; a lock left
  behind after a failed delete or process crash reports `Busy` until removed.

## Parameterization safety

Run IDs, sequence numbers, and entry payloads are never interpolated into SQL text.
All statements are fixed constants using bound parameters (`$1`, `$2`, `$3` for
PostgreSQL and `?1`, `?2`, `?3` for D1/SQLite), passed via `params: Vec<str>`.

## Driver contract

Implement `bloody.sql.SqlDriver` in your host bridge:

- `exec(sql, params)` must map primary-key uniqueness violations to
  `SqlError.UniqueViolation` and return the number of affected rows.
- `query(sql, params)` must return rows in statement order as `Vec<Vec<str>>`.
- `InMemorySqlDriver` implements the same lock, uniqueness, and sequence semantics
  for offline testing with `bloody.testkit.storage()`.
