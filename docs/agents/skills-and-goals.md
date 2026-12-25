# Skills and Goals

`bloody.agents` includes reusable prompt `Skill` selection (`packages/agents/skill.blood`) and durable goal-directed evaluation loops via `Agent.pursue` (`packages/agents/goal.blood`).

## Skills (`Skill`, `Skill.select`, `Agent.with_skills`)

A `Skill` packages domain-specific instructions and matching metadata that you attach only when relevant to a query, keeping base system prompts focused:

```blood
@derive(Eq, Show, std.Json)
pub struct Skill {
    pub name: str
    pub summary: str
    pub instructions: str
    pub keywords: Vec<str> = []
}

pub fn Skill.select(skills: [Skill], query: str, max_skills: u64) -> Vec<Skill>

pub fn Agent.with_skills(
    agent: Agent,
    skills: [Skill],
    query: str,
    max_skills: u64,
) -> Agent
```

- `Skill.select` performs case-insensitive ASCII matching and ranks each skill by adding `+3` per matching keyword, `+2` per matching term (length `>= 2`) from `name`, and `+1` per matching term (length `>= 3`) from `summary`. It returns up to `max_skills` skills with score `> 0`, sorted highest to lowest.
- `Agent.with_skills` calls `Skill.select` and appends the chosen skills under a `Skills:` heading (`### <name>\n<instructions>`). If no skills match, it returns `agent.clone()` unchanged.

```blood
let skills = [
    bloody.agents.Skill {
        name: "refunds",
        summary: "Order refund eligibility and approval rules",
        instructions: "Always check order age before requesting refund approval.",
        keywords: ["refund", "return"],
    },
    bloody.agents.Skill {
        name: "billing",
        summary: "Invoice formatting and currency rules",
        instructions: "Quote invoice totals in cents and currency code.",
        keywords: ["invoice", "charge"],
    },
]

let tuned = agent.with_skills(skills, "customer wants a refund", 1)
```

## Goals (`Goal`, `GoalOutcome`, `Agent.pursue`)

`Agent.pursue` repeatedly asks the model to answer `goal.objective` and grades each reply with `Score.judge` until `verdict.score >= goal.target_score` or `goal.max_rounds` finishes:

```blood
@derive(Eq, Show, std.Json)
pub struct Goal {
    pub objective: str
    pub criteria: str
    pub target_score: f64 = 0.8
    pub max_rounds: u64 = 3
}

@derive(Eq, Show, std.Json)
pub struct GoalOutcome {
    pub answer: str
    pub verdict: Verdict
    pub rounds: u64
    pub achieved: bool
}

pub fn Agent.pursue(
    agent: Agent,
    r: bloody.Run,
    model: ai.Model,
    judge_model: ai.Model,
    goal: Goal,
) -> GoalOutcome needs { bloody.Storage, ai.Models } fails { bloody.Error, ai.Error }
```

- Each round checkpoints the candidate answer at `"${agent.name}/goal-$round"` and the judge verdict at `"${agent.name}/judge-$round"`, so replaying after a crash resumes from the last saved step.
- When `verdict.score >= goal.target_score`, `pursue` returns immediately with `achieved: true`.
- Otherwise, it feeds `verdict.reason` into the next round's prompt as revision feedback. If all rounds end below `target_score`, it returns the highest-scoring attempt with `achieved: false`.
- When `goal.max_rounds == 0`, it returns an empty answer with `rounds: 0`, `achieved: false`, and `reason: "no rounds configured"`.

```blood
let goal = bloody.agents.Goal {
    objective: "Explain why durable step logs prevent duplicate side effects.",
    criteria: "Mention idempotency keys and replay from saved entries.",
    target_score: 0.8,
    max_rounds: 3,
}

let outcome = bloody.run<bloody.agents.GoalOutcome>("goal-1") { r =>
    agent.pursue(r, model, judge_model, goal)?
}?
```

For compiler-gated code generation instead of model-based judging, wrap `bloody.verified.verify_default` inside an explicit bounded loop as shown in `examples/verified-coder/main.blood`.

## Next steps

- [Verified Code](../verified-code/overview.md) — Compiler-gated self-repair loops and `bloody.sandbox`
- [Evals and Scorers](../quality-and-observability/evals-and-scorers.md) — Deterministic checks, `Score.judge`, and `compare`
- [Feature Matrix](../features.md) — Full feature matrix
