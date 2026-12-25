# Threads and Notes

Keep individual runs small and scoped to one task. For multi-turn conversations and persistent facts across runs, `bloody.agents` provides `Thread`, `Window`, and `Notes` — all backed by the same `bloody.Storage` service.

## `Thread`: durable conversation history

A `Thread` stores JSON-encoded `ai.Message` entries in an append-only log under `@thread/<id>`:

```blood
@derive(Eq, Show, std.Json)
pub struct Thread { pub id: str, pub messages: Vec<ai.Message> = [] }
```

| Function / Method | Signature | Behavior |
| --- | --- | --- |
| `Thread.new` | `new(id: str) -> Thread` | Creates an empty in-memory handle for thread `id` |
| `Thread.load` | `load(id: str) -> Thread` | Reads all saved `ai.Message` entries from `@thread/<id>` |
| `t.append` | `append(mut t, move msg)` | Appends `msg` to `@thread/<id>` and `t.messages` |
| `t.user` | `user(mut t, text: str)` | Appends `.User { text, files: [] }` |
| `t.user_from` | `user_from(mut t, speaker: str, text: str)` | Appends `.User { text: "[$speaker] $text", files: [] }` |
| `parse_speaker` | `parse_speaker(text: str) -> Option<(str, str)>` | Parses a leading `[name] rest` prefix into `(name, rest)`, or `.None` |
| `t.assistant` | `assistant(mut t, text: str)` | Appends `.Assistant { parts: [.Text { text }] }` |
| `t.shorten` | `shorten(mut t, model: ai.Model, keep_recent: u64) -> str` | Summarizes older messages with `model`, saves the summary to `Notes` under `"summary/${t.id}"`, and replaces `t.messages` in memory with the summary plus kept tail |
| `t.apply_window` | `apply_window(t, w: Window) -> Vec<ai.Message>` | Returns a bounded trailing slice via `w.apply` |

### Running an agent against a `Thread`

`Agent.generate_in` and `Agent.stream_in` seed the chat from `thread.messages`, append the user message once (guarded by `"${agent.name}/thread_user"`), run the durable tool loop, and append the final assistant reply once (guarded by `"${agent.name}/thread_assistant"`):

```blood
let thread = bloody.agents.Thread.load("thread-7")?
let reply = bloody.run<str>("ticket-7") { r =>
    agent.generate_in<SupportTool>(r, mut thread, model, message) { move tool =>
        match tool {
            .LookupOrder { id } => ai.Output { text: "order $id: 2500 cents" },
            .RefundOrder { id, cents } => {
                if r.wait_for<bool>("refund-$id", "Approve $cents cents?")? {
                    ai.Output { text: "refunded" }
                } else {
                    ai.Output { text: "refused", failed: true }
                }
            },
        }
    }?
}?
```

Because both thread writes are guarded by saved steps inside the run log, replaying after a crash or `wait_for` pause will **not** duplicate the user prompt or assistant answer in the thread.

### Shared threads and speaker attribution (`0.2`)

Use `Thread.user_from` to tag messages from different participants and `parse_speaker` to extract the speaker name later:

```blood
thread.user_from("alice", "Can we extend the trial?")?
if bloody.agents.parse_speaker("[alice] Can we extend the trial?") is .Some((who, body)) {
    // who == "alice", body == "Can we extend the trial?"
}
```

### Observational compaction (`Thread.shorten`)

`Thread.shorten` summarizes older turns while preserving the trailing `keep_recent` messages and advancing the cut point past any orphaned `.Tools` message:

```blood
let summary = thread.shorten(model, 4)?
```

- Returns `""` without calling the model if `t.messages.len() <= keep_recent`.
- Saves the generated summary with `Notes.save("summary/${t.id}", summary)`.
- Replaces `t.messages` in memory with `[.User { text: "Earlier conversation summary:\n$summary", files: [] }, ...tail]`; the append-only `@thread/<id>` log remains intact.

## `Window`: bounding context safely

`Window` trims conversation history to fit message-count and character limits while **never starting on an orphaned `.Tools` message** (which model providers reject when the preceding tool-call message was dropped):

```blood
let win = bloody.agents.Window { max_messages: 12, max_chars: 8000 }
let recent = thread.apply_window(win)
```

Set `max_chars: 0` (the default) to bound by message count alone. `Window` counts characters across user text, assistant text/sealed/tool-call parts, and tool result outputs.

## `Notes`: durable key-value facts

`Notes` stores typed JSON values in append-only logs under `@notes/<id>`. `Notes.load` reads the latest entry, so updates are always non-destructive appends:

```blood
@derive(Eq, Show, std.Json)
struct CustomerNote { tier: str, preferred_contact: str }

// Save
bloody.agents.Notes.save("cust-7", CustomerNote {
    tier: "gold",
    preferred_contact: "email",
})?

// Load
let note = bloody.agents.Notes.load<CustomerNote>("cust-7")?
```

In `examples/support-agent/main.blood`, `Notes.load` enriches `Agent.instructions` before each run starts.

## Next steps

- [Search and RAG](search-and-rag.md) — Semantic `Recall`, embeddings, and vector search
- [Storage Overview](../storage/overview.md) — How `@thread/` and `@notes/` logs share `bloody.Storage`
- [Agents Overview](../agents/overview.md) — Complete `Agent` API reference
