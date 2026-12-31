# Cloudflare and Edge

`bloody.workers` runs the same durable `bloody` runs, `bloody.agents` loops, and `bloody.serve` routing inside Cloudflare Workers (via Durable Objects or D1) as well as Vercel, Netlify, and Deno runtimes using a thin JavaScript host and a WebAssembly build (`packages/workers/wasm`).

See [`packages/workers/README.md`](../../packages/workers/README.md) for the package README.

## Architecture

| File | Role |
| --- | --- |
| `packages/workers/bridge.blood` | Defines `Bridge` service (`fetch`, `next_chunk`, `emit`, `storage_open`, `storage_append`, `storage_close`, `now_ms`), `WorkerStorage` (`bloody.Storage`), and `WorkerModels` (`ai.Models`) |
| `packages/workers/wasm/wasm.blood` | Standalone package binding `Bridge` to byte-slice `extern service Js` imports and exporting `bloody_probe` and `bloody_dispatch` |
| `packages/workers/worker.mjs` | Thin Workers entrypoint re-exporting `RunDurableObject` and `createWorkerApp(mod)` |
| `packages/workers/runtime.mjs` | Shared Workers runtime exporting `RunDurableObject` (with `/schedule-alarm` and `alarm()`) and `createWorkerApp` (`fetch` and `scheduled`) |
| `packages/workers/d1.mjs` | Cloudflare D1 storage adapter (`D1_SCHEMA`, `createD1Storage(db)`) with parameterized SQL queries and exclusive run locking |
| `packages/workers/tests/worker_host.test.mjs` | Node test suite covering `RunDurableObject` (locking and alarms), `createD1Storage`, Vercel/Netlify/Deno deployers, `scheduled`, and optional `GET /probe` via `BLOOD_WASM_PATH` |
| `packages/workers/deployers/_host.mjs` | Shared JSPI host helper exposing `createHostHandler` for non-Cloudflare runtimes |
| `packages/workers/deployers/vercel.mjs` | `createVercelHandler({ wasmModule, storage, fetchImpl })` for Vercel Edge and Serverless Functions |
| `packages/workers/deployers/netlify.mjs` | `createNetlifyHandler({ wasmModule, storage, fetchImpl })` for Netlify Edge Functions |
| `packages/workers/deployers/deno.mjs` | `createDenoHandler({ wasmModule, storage, fetchImpl })` and `createInMemoryStorage()` for `Deno.serve` / Deno Deploy |
| `packages/workers/wrangler.jsonc` | Wrangler config with `CompiledWasm` rule, `RUNS` Durable Object binding, and SQLite migration |
| `packages/workers/config.capnp` | Minimal local `workerd` config backed by in-memory Durable Object storage |

Each request gets an isolated Wasm instance — requests never share linear memory.

## Building and running locally

Test the Blood bridge offline using an in-memory `FakeBridge` (no network or API key required):

```sh
blood test packages/workers
blood lint packages/workers
```

Compile the standalone WebAssembly module:

```sh
cd packages/workers/wasm
blood pkg fetch
blood build --target wasm32-unknown-unknown --emit cdylib --opt z -o ../worker.wasm
```

- Set `BLOOD_WASM_LD` to point at `wasm-ld` if it is not on `PATH` when building `worker.wasm`.
- With Blood 0.0.28, the optimized module is about 87 KiB gzipped. Run `./scripts/verify.sh` from the repository root to measure the current build and check the 200 KiB limit.

Serve locally with `workerd` or Wrangler:

```sh
workerd serve packages/workers/config.capnp
# or
cd packages/workers && wrangler dev
```

## Endpoints

| Route | Description |
| --- | --- |
| `GET /jspi` | Reports whether `WebAssembly.Suspending` and `WebAssembly.promising` are enabled |
| `GET /probe` | Invokes `bloody_probe` to execute an offline agent turn and verify replay parity |
| `GET /health` | Dispatches through `bloody_dispatch` to `bloody.serve.dispatch` |
| `POST /runs/:id` | Starts or resumes a durable run by ID |
| `POST /runs/:id/answer` | Records an answer for a waiting step |
| `POST /runs/:id/stream` | Streams emitted payloads over Server-Sent Events |

## JSPI requirement

`WorkerStorage` and `WorkerModels` present synchronous Blood service signatures while awaiting asynchronous `fetch`, stream readers, and storage RPCs. The host bridge relies on WebAssembly JavaScript Promise Integration (`WebAssembly.Suspending` and `WebAssembly.promising`). Target a runtime with JSPI enabled and verify via `GET /jspi`. On runtimes without JSPI, `deployers/_host.mjs` returns HTTP `501` for `/probe` and dispatch routes while `GET /jspi` still reports availability.

## Durable Object concurrency guarantees

Each log name maps deterministically to one `RunDurableObject` instance (`env.RUNS.idFromName(log)`). Every state transition executes inside `ctx.storage.transaction`:

- **`/open`:** Grants an exclusive lock lease (`DEFAULT_LEASE_MS = 30_000`) to a caller UUID and returns stored entries. Concurrent callers receive `busy` (`409`). If a worker dies without closing, lease expiry enables recovery.
- **`/append`:** Checks active lock ownership and exact sequential index (`meta.count === at`) before writing `e:<at>` and advancing `meta.count` and `meta.lockUntil`. Any mismatch returns `conflict` (`409`).
- **`/close`:** Clears the lease only when held by the closing owner.
- **`/schedule-alarm` and `alarm()`:** `POST /schedule-alarm` persists `{ wakeAtMs, requestJson }` under `"alarm"` and calls `ctx.storage.setAlarm?.(wakeAtMs)`. When the alarm fires, `alarm()` atomically deletes `"alarm"`, records `"lastAlarm"`, and invokes `options.onAlarm(saved)` (or `env.ALARM_CALLBACK(saved)`). When a dispatch returns HTTP `202` with `status: "sleeping"` and a finite `wake_at_ms`, `createWorkerApp` automatically posts to `/schedule-alarm` on that run's Durable Object.

## Cron triggers (`scheduled`) and host tests

`createWorkerApp(wasmModule, options)` returns `{ fetch, scheduled }`:

- `scheduled(controller, env, ctx)` calls `options.onScheduled(controller, env, ctx)` when provided, or dispatches `POST https://scheduled.internal/runs/schedule-${scheduledTime}` with `{ scheduledTime, cron }`, registering the promise with `ctx.waitUntil`.
- Uncomment `"triggers": { "crons": ["0 * * * *"] }` in `packages/workers/wrangler.jsonc` to enable Cron Triggers.
- Run the Node host test suite (pass `BLOOD_WASM_PATH` to also run `GET /probe` against a built `worker.wasm`, as `./scripts/verify.sh` does):

```sh
node --test packages/workers/tests/worker_host.test.mjs
```

## Cloudflare D1 adapter (`packages/workers/d1.mjs`)

Use `createD1Storage(db)` with `env.DB` when deploying with D1 instead of Durable Objects:

- **`D1_SCHEMA`** defines `bloody_locks (log_id TEXT PRIMARY KEY)` and `bloody_entries (log_id TEXT NOT NULL, seq INTEGER NOT NULL, entry TEXT NOT NULL, PRIMARY KEY (log_id, seq))`.
- **`initSchema()`** creates both tables via `db.batch` (falling back to sequential `db.prepare().run()`).
- **`open(log)`**, **`append(log, at, entry)`**, and **`close(log)`** execute parameterized `.prepare(...).bind(...)` queries; run IDs are never interpolated into SQL. `append` verifies both lock existence and sequential index match (`COALESCE(MAX(seq) + 1, 0) = at`) in one statement.

## Additional edge deployers (`packages/workers/deployers/`)

All three deployers delegate to `deployers/_host.mjs`, accepting a `WebAssembly.Module`, `ArrayBuffer`/typed array, or a Promise resolving to one as `wasmModule`, plus `{ storage, fetchImpl }`:

- **`deployers/vercel.mjs`:** `createVercelHandler({ wasmModule, storage, fetchImpl })` returns `(request) => Promise<Response>`.
- **`deployers/netlify.mjs`:** `createNetlifyHandler({ wasmModule, storage, fetchImpl })` returns `(request, context) => Promise<Response>`.
- **`deployers/deno.mjs`:** `createDenoHandler({ wasmModule, storage, fetchImpl })` returns `(request) => Promise<Response>` for `Deno.serve` / Deno Deploy. `createInMemoryStorage()` provides a matching `{ open, append, close }` adapter for local testing.

## Platform differences and security

- **TLS:** Outbound HTTPS terminates TLS through the host runtime's `fetch` rather than Blood's pre-alpha native TLS stack.
- **Sequential tools:** Wasm runs tool calls sequentially (`generate` / `stream`). Native builds can use `generate_parallel` and `Run.all`.
- **Verification gate:** Workers cannot invoke the Blood compiler subprocess, so run `bloody.verified` natively or via a remote build service.
- **Sleep and schedules:** `Run.sleep_until`, `Run.sleep_until_at`, and `Schedule` are implemented in `bloody` (see [Scheduling and Signals](../workflows/scheduling-and-signals.md)); `RunDurableObject` handles `/schedule-alarm` and `alarm()` for sleeping runs, and `createWorkerApp` exports `scheduled()` for Cron Triggers.

## Next steps

- [HTTP and SSE](http-and-sse.md) — Plain-value request routing and response formats
- [Storage Backends](../storage/backends.md) — Compare Durable Objects, D1, `bloody.sql`, and `bloody.file`
- [TypeScript Client](typescript-client.md) — Call your Worker from Node.js or browsers
