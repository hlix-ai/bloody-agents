# Scheduling and Signals

Durable runs can wait for external input, pause until a timestamp, coordinate with recurring schedules, and branch logs without holding open a thread, socket, or timer.

## Durable signals (`0.1`)

Send structured messages to a run on a named channel and sequence number, and read them inside the run:

```blood
pub fn send<T: std.Json>(id: str, channel: str, seq: u64, value: T) -> bool
    needs { Storage } fails { Error }

pub fn Run.receive<T: std.Json>(r: Run, channel: str, seq: u64) -> Option<T>
    fails { Error }
```

- Signals are stored as ordinary log entries under `"@signal/$channel/$seq"`.
- `bloody.send` returns `true` the first time a signal is recorded at `(channel, seq)` and `false` if one already exists (idempotent delivery).
- `r.receive<T>(channel, seq)` returns `.Some(value)` if present, or `.None` if not yet delivered.

```blood
// Producer (any request holding Storage)
let delivered = bloody.send("order-42", "shipment", 0, "dispatched")?

// Consumer (inside bloody.run)
let status = bloody.run<str>("order-42") { r =>
    match r.receive<str>("shipment", 0)? {
        .Some(msg) => "shipped: $msg",
        .None => "pending",
    }
}?
```

## Pausing for human answers (`0.1`)

Use `r.wait_for<T>(name, ask)` when the run cannot proceed without an answer:

- Stops immediately with `bloody.Error.Waiting { name, ask }`.
- Closes the log cleanly — zero active runtime cost while waiting.
- Resumes from the exact point once `bloody.answer(id, name, value)` writes the entry and the caller invokes `bloody.run` again.

## Elapsed-time limits (`0.1`)

Bound total retry duration on a step using `Run.step_with` and `StepOptions`:

```blood
let out = r.step_with<str, str>("call-api", bloody.StepOptions { tries: 3, timeout_ms: 5000 }) {
    call_api()
}?
```

`step_with` requires `std.sys.Clock` and fails with `bloody.Error.TimedOut { step, elapsed_ms, limit_ms }` if elapsed wall time exceeds `timeout_ms`. Set `timeout_ms: 0` to disable the timeout check.

## Durable sleep (`0.2`)

Pause a run until a target Unix epoch timestamp (in milliseconds) without keeping a worker or thread alive:

```blood
pub fn Run.sleep_until_at(r: Run, name: str, wake_at_ms: u64, now_ms: u64)
    needs { Storage } fails { Error }

pub fn Run.sleep_until(r: Run, name: str, wake_at_ms: u64)
    needs { Storage, std.sys.Clock } fails { Error }
```

- While `now_ms < wake_at_ms`, both methods fail with `bloody.Error.Sleeping { name, until_ms }` (using the scoped step name) and close the log cleanly.
- Once `now_ms >= wake_at_ms`, the step saves `true` so subsequent replays return immediately even if the clock moves back.
- `Run.sleep_until` reads `std.sys.Clock.now() / 1_000_000u64`; use `Run.sleep_until_at` in deterministic tests or hosts that supply their own clock (such as `Bridge.now_ms` on Workers).

```blood
bloody.run<str>("reminder-42") { r =>
    r.sleep_until("cooldown", wake_at_ms)?
    r.step<str>("notify") { "sent" }?
}?
```

In `bloody.serve`, `dispatch` and `dispatch_stream` map `bloody.Error.Sleeping` to HTTP `202` with `status: "sleeping"` / `wake_at_ms` and the `"sleeping"` SSE event.

## Deterministic child run IDs (`0.2`)

Reserve a durable ID for a detached or background child run with `Run.spawn_id`:

```blood
pub fn Run.spawn_id(r: Run, name: str) -> str
    needs { Storage } fails { Error }
```

The first call mints `"${r.id}/${scoped_name(r, name)}"` and saves it under `name`. Replays always return the same saved ID so the host can enqueue or resume the child idempotently.

## Forking a run log (`0.1`)

Copy a run's prefix strictly before a given step into a new run log with `bloody.fork`:

```blood
pub fn fork(from_id: str, to_id: str, before_step: str) -> u64
    needs { Storage } fails { Error }
```

`fork` reads entries from `from_id` until it encounters `entry.step == before_step`, appends the preceding entries to `to_id`, and returns the number of entries copied. The original log is never modified.

## Schedules and cadences (`0.2`)

`packages/core/schedule.blood` provides plain-value interval and UTC cron schedules that compute due timestamps and deterministic run IDs without running background timers inside `packages/core`:

```blood
@derive(Copy, Eq, Show, std.Json)
pub enum Cadence {
    EveryMs { interval_ms: u64 },
    Cron {
        minute: Option<u8>,
        hour: Option<u8>,
        day_of_month: Option<u8>,
        month: Option<u8>,
        day_of_week: Option<u8>,
    },
}

@derive(Eq, Show, std.Json)
pub struct Schedule { pub name: str, pub cadence: Cadence }

@derive(Eq, Show)
pub enum ScheduleError {
    InvalidExpr { expr: str, why: str },
}
```

| Function | Signature | Behavior |
| --- | --- | --- |
| `Schedule.every_ms` | `every_ms(name: str, interval_ms: u64) -> Schedule` | Fixed interval schedule (`requires interval_ms > 0u64`) |
| `Schedule.parse_cron` | `parse_cron(name: str, expr: str) -> Schedule fails { ScheduleError }` | Parses a 5-field UTC cron expression (`minute hour day_of_month month day_of_week`), where each field is `*` or an exact integer in range |
| `Schedule.next_run_ms` | `next_run_ms(s: Schedule, after_ms: u64) -> u64` | Returns the next scheduled tick strictly after `after_ms` (epoch ms) |
| `Schedule.is_due` | `is_due(s: Schedule, last_run_ms: u64, now_ms: u64) -> bool` | True when `now_ms >= s.next_run_ms(last_run_ms)` |
| `Schedule.run_id` | `run_id(s: Schedule, tick_ms: u64) -> str` | Returns the deterministic run ID `"schedule/${s.name}/$tick_ms"` |

```blood
let daily = bloody.Schedule.parse_cron("digest", "30 9 * * *")?
let next_ms = daily.next_run_ms(last_tick_ms)
if daily.is_due(last_tick_ms, now_ms) {
    let id = daily.run_id(next_ms)
    let _ = bloody.run<str>(id) { r =>
        r.step<str>("send") { "sent" }?
    }?
}
```

Because `packages/core` never starts timers of its own (it only reads `std.sys.Clock` for timeouts and `sleep_until`), your host (for example a Cloudflare Cron trigger, Durable Object alarm, or system cron) calls `is_due` / `next_run_ms` and invokes `bloody.run`.

## Next steps

- [Workflows Overview](overview.md) — Steps, retries, `each`, `all`, and `child`
- [Cloudflare and Edge](../serving-and-deployment/cloudflare-and-edge.md) — Edge host bridge and deployers
- [HTTP and SSE](../serving-and-deployment/http-and-sse.md) — HTTP `202` waiting and sleeping contract
