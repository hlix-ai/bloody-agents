# Evals and Scorers

`bloody.agents` includes pure deterministic scorers and an LLM-as-judge helper (`packages/agents/score.blood`), plus structured evaluation suites and head-to-head agent comparison (`packages/agents/eval.blood`). All of them run directly inside `blood test` CI gates — offline with `ai.Fake` or against live models.

## Built-in scorers (`0.1`)

All `Score` functions return a score in `0.0..=1.0`:

| Function | Signature | Behavior |
| --- | --- | --- |
| `Score.exact` | `exact(actual: str, expected: str) -> f64` | `1.0` if trimmed strings match, else `0.0` |
| `Score.contains` | `contains(actual: str, needle: str) -> f64` | `1.0` if `actual` contains `needle`, else `0.0` |
| `Score.contains_all` | `contains_all(actual: str, needles: [str]) -> f64` | Fraction of `needles` found in `actual` (`1.0` if empty) |
| `Score.length` | `length(actual: str, min_len: u64, max_len: u64) -> f64` | `1.0` if `min_len <= actual.len()` and (when `max_len > 0`) `<= max_len` |
| `Score.json_valid` | `json_valid(actual: str) -> f64` | `1.0` if `std.json.Value.parse` succeeds, else `0.0` |
| `Score.average` | `average(scores: [f64]) -> f64` | Arithmetic mean (`0.0` if empty) |
| `Score.judge` | `judge(model, question, answer, criteria) -> Verdict` | Uses `chat.ask<Verdict>(model)` and clamps `score` to `0.0..=1.0` |

```blood
@derive(Eq, Show, std.Json, ai.Schema)
pub struct Verdict {
    pub score: f64
    pub reason: str
}
```

## Example evaluation gate

From `examples/eval-suite/main.blood`:

```blood
let exact = bloody.agents.Score.exact(reply, expected)
let contains_all = bloody.agents.Score.contains_all(reply, ["status", "ok", "order-42"])
let length = bloody.agents.Score.length(reply, 10, 120)
let json_valid = bloody.agents.Score.json_valid(reply)
let average = bloody.agents.Score.average([exact, contains_all, length, json_valid])

let verdict = bloody.agents.Score.judge(
    model,
    "Summarize order-42.",
    reply,
    "Valid JSON containing status ok and order-42.",
)?
```

Combine `Score` with `Observe`, `Budget`, and `Redact` inside `blood test` to verify output quality, secret redaction, token caps, and telemetry emission in one offline pass. For multi-turn evaluations, drive the agent across turns using `Thread`.

## Evaluation datasets and comparison (`0.2`)

`packages/agents/eval.blood` defines JSON-serializable test suites and side-by-side comparison across two agents:

```blood
@derive(Eq, Show, std.Json)
pub struct Case {
    pub id: str
    pub input: str
    pub expected: str
}

@derive(Eq, Show, std.Json)
pub struct Cases {
    pub name: str
    pub items: Vec<Case> = []
}

@derive(Eq, Show, std.Json)
pub struct CaseScore {
    pub id: str
    pub output_a: str
    pub output_b: str
    pub score_a: f64
    pub score_b: f64
}

@derive(Eq, Show, std.Json)
pub struct Comparison {
    pub name: str
    pub mean_a: f64
    pub mean_b: f64
    pub winner: str
    pub cases: Vec<CaseScore>
}

pub fn Cases.from_json(text: str) -> Cases fails { std.json.Bad }
pub fn Cases.to_json(cases: Cases) -> str

pub fn compare(
    a: Agent,
    b: Agent,
    model: ai.Model,
    cases: Cases,
    score: (str, str) -> f64,
) -> Comparison needs { bloody.Storage, ai.Models } fails { bloody.Error, ai.Error }
```

- `compare` runs agents `a` and `b` on every `Case` inside isolated durable runs (`"eval/${cases.name}/a/${c.id}"` and `"eval/${cases.name}/b/${c.id}"`), computes `mean_a` and `mean_b` with `Score.average`, and sets `winner` to `"a"`, `"b"`, or `"tie"`.
- Serialize datasets with `Cases.to_json` and load them with `Cases.from_json`.

```blood
let suite = bloody.agents.Cases {
    name: "greetings",
    items: [
        bloody.agents.Case { id: "c1", input: "Hi", expected: "hello" },
        bloody.agents.Case { id: "c2", input: "Bye", expected: "goodbye" },
    ],
}
let summary = bloody.agents.compare(agent_a, agent_b, model, suite) { actual, expected =>
    bloody.agents.Score.exact(actual, expected)
}?
```

## Durable user feedback (`Feedback`)

`packages/agents/feedback.blood` stores ratings in an append-only log under `@feedback/<run_id>` in `bloody.Storage`:

```blood
@derive(Copy, Eq, Show, std.Json)
pub enum Rating {
    Up,
    Down,
    Score { value: u8 },
}

@derive(Eq, Show, std.Json)
pub struct Feedback {
    pub run_id: str
    pub step: str = ""
    pub rating: Rating
    pub comment: str = ""
}

@derive(Copy, Eq, Show, std.Json)
pub struct FeedbackSummary {
    pub total: u64
    pub positive: u64
    pub negative: u64
    pub mean_score: f64
}

pub fn Feedback.record(item: Feedback) needs { bloody.Storage } fails { bloody.Error }
pub fn Feedback.list(run_id: str) -> Vec<Feedback> needs { bloody.Storage } fails { bloody.Error }
pub fn Feedback.summarize(items: [Feedback]) -> FeedbackSummary
```

`Feedback.summarize` normalizes `Rating.Up` to `1.0`, `Rating.Down` to `0.0`, and `Rating.Score { value }` (clamped to `0..=5`) linearly to `0.0..=1.0`, counting scores `>= 4` as `positive` and `<= 2` as `negative`.

## Next steps

- [Telemetry and OpenTelemetry](telemetry-and-otel.md) — Capture step events and export OTLP spans during runs
- [Guardrails and Layers](../agents/guardrails-and-layers.md) — Combine `Budget`, `Redact`, and guards with evals
- [Studio](studio.md) — Local run inspector UI and JSON API
