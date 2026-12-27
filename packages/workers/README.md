# bloody.workers

Cloudflare Workers host bridge for durable `bloody` runs, `bloody.agents` loops, and `bloody.serve` HTTP/SSE dispatch.

## Architecture

- **`bridge.blood`** defines the `bloody.workers.Bridge` service (`fetch`, `next_chunk`, `emit`, `storage_open`, `storage_append`, `storage_close`, `now_ms`) along with the `WorkerStorage` (`bloody.Storage`) and `WorkerModels` (`ai.Models`) layers.
- **`wasm/`** is a standalone `bloody.workers.wasm` package that binds `Bridge` to byte-slice `extern service Js` imports and exports `bloody_probe` and `bloody_dispatch`.
- **`worker.mjs`** is the Cloudflare Workers ES module hosting the compiled Wasm module and the `RunDurableObject` class.
- **`d1.mjs`** provides a Cloudflare D1 storage adapter (`D1_SCHEMA`, `createD1Storage(db)`) with parameterized SQL queries and exclusive run locking.
- **`deployers/`** adapts the same Wasm JSPI bridge (`bloody_probe`, `bloody_dispatch`, `blood_alloc`, `blood_free`, `bloody_*`) to Vercel (`vercel.mjs`), Netlify (`netlify.mjs`), and Deno (`deno.mjs`) via a shared `_host.mjs` helper.
- **`wrangler.jsonc`** configures Wrangler with the `RUNS` Durable Object binding and SQLite migration.
- **`config.capnp`** provides a minimal local `workerd` runtime configuration backed by in-memory Durable Object storage.

## Build & Test

Run unit and integration tests in the workspace (uses an in-memory `FakeBridge`, no network or API key required):

```sh
blood test packages/workers
blood lint packages/workers
```

Build the standalone WebAssembly module:

```sh
cd packages/workers/wasm
blood pkg fetch
blood build --target wasm32-unknown-unknown --emit cdylib --opt z -o ../worker.wasm
```

Run locally with `workerd` or Wrangler after building `worker.wasm`:

```sh
workerd serve packages/workers/config.capnp
# or
cd packages/workers && wrangler dev
```

## Endpoints

| Route | Description |
| --- | --- |
| `GET /jspi` | Reports whether `WebAssembly.Suspending` and `WebAssembly.promising` are available. |
| `GET /probe` | Calls `bloody_probe` to execute an offline durable agent turn and verify replay parity. |
| `GET /health` | Dispatches through `bloody_dispatch` to `bloody.serve.dispatch`. |
| `POST /runs/:id` | Starts or resumes a durable run by ID. |
| `POST /runs/:id/answer` | Records an answer for a waiting step. |
| `POST /runs/:id/stream` | Streams emitted payloads over Server-Sent Events (`text/event-stream`). |

## JSPI Compatibility

The Wasm bridge relies on WebAssembly JavaScript Promise Integration (`WebAssembly.Suspending` and `WebAssembly.promising`) so synchronous Blood service calls can suspend while awaiting asynchronous `fetch`, stream reader, and Durable Object operations. Target a `workerd` or Cloudflare Workers runtime with JSPI enabled (verify via `GET /jspi`).

## Durable Object Concurrency Guarantees

Each log name maps deterministically to one `RunDurableObject` instance via `env.RUNS.idFromName(log)`. Every state transition executes inside `ctx.storage.transaction`:

- **`/open`**: Grants an exclusive lock lease (`DEFAULT_LEASE_MS = 30_000`) to the caller UUID and returns stored entries in order. Concurrent callers receive `busy` (`409`) while an unexpired lease is held by another owner. If a request terminates without closing, lease expiry allows recovery.
- **`/append`**: Verifies both active lock ownership and exact sequential index match (`meta.count === at`) before writing `e:<at>` and advancing `meta.count` and `meta.lockUntil`. Any mismatch fails with `conflict` (`409`).
- **`/close`**: Clears the lock lease only when held by the closing owner.

## D1 Storage Adapter

`d1.mjs` exports `D1_SCHEMA` and `createD1Storage(db)` for deployments backed by Cloudflare D1 instead of Durable Objects:

- **`D1_SCHEMA`**: Creates `bloody_locks (log_id TEXT PRIMARY KEY)` and `bloody_entries (log_id TEXT NOT NULL, seq INTEGER NOT NULL, entry TEXT NOT NULL, PRIMARY KEY (log_id, seq))`.
- **`initSchema()`**: Applies both `CREATE TABLE IF NOT EXISTS` statements using `db.batch` (falling back to sequential `db.prepare().run()`).
- **`open(log)`**: Inserts the lock row and returns stored entries ordered by `seq`. Unique constraint violations return `{ status: -1, entries: [] }` (`Busy`).
- **`append(log, at, entry)`**: Atomically verifies lock ownership and exact sequential index match (`COALESCE(MAX(seq) + 1, 0) = at`) in a single parameterized `INSERT ... SELECT`. Sequence mismatches and duplicates return `-1` (`Conflict`).
- **`close(log)`**: Deletes the lock row for `log`.

All queries use `.prepare(...).bind(...)`; run identifiers are never interpolated into SQL.

## Additional Host Deployers

Each deployer under `deployers/` delegates to `deployers/_host.mjs`, which reuses the same Wasm export contract and JSPI import bridge as `worker.mjs` (including `/jspi`, `/probe`, `/stream` SSE, and `bloody_dispatch`). Pass a `WebAssembly.Module`, raw bytes (`ArrayBuffer` / typed array), or a Promise resolving to one as `wasmModule`:

- **`deployers/vercel.mjs`**: `createVercelHandler({ wasmModule, storage, fetchImpl })` returns `(request) => Promise<Response>` for Vercel Edge Functions and Serverless Functions.
- **`deployers/netlify.mjs`**: `createNetlifyHandler({ wasmModule, storage, fetchImpl })` returns `(request, context) => Promise<Response>` for Netlify Edge Functions.
- **`deployers/deno.mjs`**: `createDenoHandler({ wasmModule, storage, fetchImpl })` returns `(request) => Promise<Response>` for `Deno.serve` / Deno Deploy, and `createInMemoryStorage()` provides an in-memory `{ open, append, close }` adapter for local testing.

When JSPI (`WebAssembly.Suspending` and `WebAssembly.promising`) is not exposed by the host runtime, handlers return HTTP `501` for `/probe` and dispatch routes while `GET /jspi` still reports availability.
