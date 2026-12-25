# Studio

`bloody.studio` (`packages/studio`, `caps: [.Clock, .Scheduler, .Stdio]`) is a self-contained local HTTP run inspector UI and JSON API built over `bloody.Storage` and `bloody.serve`. It opens no sockets itself and serves no hosted gateway or visual no-code builder.

## Handler API

```blood
pub fn handle_studio(
    req: bloody.serve.Request,
    known_runs: [str],
) -> bloody.serve.Response needs { bloody.Storage }
```

Pass the incoming `bloody.serve.Request` and the list of run IDs you want shown in the sidebar. Users can also type any run ID into the UI directly.

## Routes

| Method & Path | Response | Behavior |
| --- | --- | --- |
| `GET /` | `200 text/html; charset=utf-8` | Serves the single-file HTML/CSS/JS run inspector UI |
| `GET /api/runs` | `200 application/json` | Returns `{"runs": [...]}` populated from `known_runs` |
| `GET /api/runs/:id/watch?from=<n>` | `200 application/json` | Reads decoded `bloody.LogRecord` entries from index `from` (default `0`) via `bloody.watch`; returns `409` on `Busy`/`Conflict` |
| `POST /api/runs/:id/answer` | `200 application/json` | Decodes `bloody.serve.AnswerInput` (`{ "step": "...", "value": "<json>" }`), validates `value` as JSON, and records it via `bloody.serve.answer_raw`; returns `400` on invalid JSON and `409` if already answered, busy, or conflicted |

Any other method or path returns `404`.

```blood
provide { bloody.Storage.Memory } {
    let resp = bloody.studio.handle_studio(req, ["order-42", "ticket-7"])
    // Return resp through your HTTP server
}
```

In the UI, select a run to view its indexed step table (`index`, `step`, `output`), poll incrementally with **Load New** (which passes `?from=<nextIndex>`), or answer a paused step using the **Submit Answer** form.

## Direct inspection alternatives

Because every run is a plain append-only JSON log, runs can also be inspected without the HTTP UI:

1. **Filesystem logs (`bloody.file`):** Each run lives at `<dir>/<hex_id>/` with one JSON file per entry (`0`, `1`, `2`, ...). Read any file directly to see `{"v":1,"step":"...","out":"..."}`.
2. **Structured JSON events (`Telemetry.Console` + `Telemetry.Trace`):** Stream every `RunStarted`, `StepSaved`, `RunFinished`, `RunFailed`, and `Observe` model event as newline-delimited JSON.
3. **In-memory test inspection (`Telemetry.Memory`):** Call `bloody.Telemetry.Read.events()` inside `blood test` to assert exact step ordering and token usage.
4. **Graph diagrams (`verify.Statechart`):** Derive `verify.Statechart` on your `Run.graph` node enum to render state transitions as a Mermaid diagram.
5. **Replay and fork (`bloody.fork`):** Copy a run's prefix before any step into a new run ID to reproduce or inspect alternative branches without mutating the original log.

## Next steps

- [Telemetry and OpenTelemetry](telemetry-and-otel.md) — Stream JSON events or export OTLP spans
- [Runs and Logs](../core-concepts/runs-and-logs.md) — Entry format (`v: 1`)
- [HTTP and SSE](../serving-and-deployment/http-and-sse.md) — Plain-value request routing
