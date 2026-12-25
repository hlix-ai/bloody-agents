# Telemetry and OpenTelemetry

`bloody.Telemetry` receives structured events from runs, storage wrappers, and model layers. It defaults to `Telemetry.Noop`, so programs that do not need tracing pay nothing and need no extra `provide` entry.

## Event enum

From `packages/core/telemetry.blood`:

```blood
@derive(Eq, Show, std.Json)
pub enum Event {
    RunStarted { id: str },
    RunFinished { id: str },
    RunWaiting { id: str, step: str, ask: str },
    RunFailed { id: str, why: str },
    StepSaved { run_id: str, step: str, at: u64 },
    Custom { run_id: str, kind: str, data: str },
}
```

## Built-in `bloody.Telemetry` layers (`0.1`)

| Layer | Implements | Needs | Purpose |
| --- | --- | --- | --- |
| `Telemetry.Noop` | `Telemetry` | — | Default; discards every event |
| `Telemetry.Memory` | `Telemetry`, `Telemetry.Read` | — | Records events in memory; read with `Telemetry.Read.events()` and reset with `clear()` |
| `Telemetry.Console` | `Telemetry` | `std.sys.Stdio` | Writes one JSON line per event to stdout |
| `Telemetry.Trace` | `bloody.Storage` | `bloody.Storage`, `Telemetry` | Wraps any `Storage` layer to emit `RunStarted`, `StepSaved`, `RunFinished`, and `RunFailed` automatically |

### Tracing storage and model calls together

Wrap your storage layer with `Telemetry.Trace` and your model layer with `bloody.agents.Observe`:

```blood
provide {
    bloody.Telemetry.Memory,
    bloody.Storage.Memory,
    bloody.Telemetry.Trace,
    ai.Fake(move script),
    bloody.agents.Observe,
} {
    let out = bloody.run<str>("trace-1") { r =>
        agent.ask(r, model, "Ping")?
    }?
    let events = bloody.Telemetry.Read.events()
}
```

- `Telemetry.Trace` decodes each saved entry's `"step"` field to emit `StepSaved { run_id, step, at }`.
- `bloody.agents.Observe` emits `Custom { run_id: model.name, kind: "model.call", data: "messages=..." }` and `Custom { run_id: model.name, kind: "model.done", data: "input=...,output=..." }`.
- Swap `Telemetry.Memory` for `Telemetry.Console` (plus `std.sys.SystemStdio`) to stream JSON lines to stdout in local development or log collectors.

## OpenTelemetry exporter (`bloody.otel`)

`bloody.otel` (`packages/otel`, `caps: [.Clock, .Scheduler, .Stdio]`) converts `bloody.Event` streams into OpenTelemetry spans and encodes OTLP/HTTP JSON `ExportTraceServiceRequest` payloads:

```blood
@derive(Eq, Show, std.Json)
pub struct SpanAttr {
    pub key: str
    pub value: str
}

@derive(Eq, Show, std.Json)
pub struct OtelSpan {
    pub trace_id: str
    pub span_id: str
    pub name: str
    pub status: str = "OK"
    pub attrs: Vec<SpanAttr> = []
}

pub shareable service SpanExporter {
    fn export(span: OtelSpan)
}

pub shareable service OtelRead {
    fn spans() -> Vec<OtelSpan>
    fn clear()
}
```

| Item | Implements / Signature | Behavior |
| --- | --- | --- |
| `OtelMemory` | `SpanExporter, OtelRead` | Records exported spans in memory; read with `OtelRead.spans()` and reset with `clear()` |
| `OtelTelemetry(service_name: str)` | `bloody.Telemetry` (needs `SpanExporter`) | Converts each `bloody.Event` into an `OtelSpan` and forwards it to `SpanExporter.export` |
| `encode_otlp_json` | `encode_otlp_json(service_name: str, spans: [OtelSpan]) -> str` | Serializes spans into an OTLP JSON `resourceSpans` payload (`OK` -> code `1`, `ERROR` -> code `2`) |

### Event-to-span mapping

Each `bloody.Event` receives a deterministic hex `trace_id` derived from `run_id` / `id` and a deterministic hex `span_id` derived from the event detail (using `std.hash.xxh64`), along with `service.name` and `run.id` attributes:

- `RunStarted` -> `name: "run.started"`, `status: "OK"`
- `RunFinished` -> `name: "run.finished"`, `status: "OK"`
- `RunWaiting` -> `name: "run.waiting"`, `status: "OK"`, plus `step` and `ask`
- `RunFailed` -> `name: "run.failed"`, `status: "ERROR"`, plus `error.message`
- `StepSaved` -> `name: "step.saved"`, `status: "OK"`, plus `step` and `step.at`
- `Custom` -> `name: kind` (or `"custom"` if empty), `status: "OK"`, plus `event.kind` and `event.data`

```blood
provide {
    bloody.otel.OtelMemory,
    bloody.otel.OtelTelemetry("support-api"),
    bloody.Storage.Memory,
    bloody.Telemetry.Trace,
} {
    let _ = bloody.run<str>("trace-1") { r =>
        r.step<str>("greet") { "ok" }?
    }?
    let spans = bloody.otel.OtelRead.spans()
    let payload = bloody.otel.encode_otlp_json("support-api", spans)
}
```

To forward spans to an OTLP collector, implement `SpanExporter` as a `layer` that sends `encode_otlp_json` output over HTTP or queues it in batches.

## Next steps

- [Evals and Scorers](evals-and-scorers.md) — Grade outputs and assert telemetry counts in tests
- [Studio](studio.md) — Local run inspector UI and JSON API
- [Capabilities and Layers](../core-concepts/capabilities-and-layers.md) — How `provide` stacks `Telemetry.Trace`
