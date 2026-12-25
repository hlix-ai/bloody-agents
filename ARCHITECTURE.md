# Architecture

bloody-agents gives any Blood project agents, workflows and graphs. The same code runs in a normal Blood program and in Cloudflare Workers.

> **Status: design.** The framework isn't in this repository yet. "Tried" below means it ran in a small test project on Blood 0.0.20. "Planned" means nobody has run it.

## The one idea

**A run is a log.** Every model answer, tool result and human answer is one entry, saved before the next thing starts.

To go on with a run, you call the same code again. Steps that are in the log return their saved result. The first step that isn't there does its work.

Everything else follows from that:

- An agent can wait three days for a person, and nothing stays running.
- A machine can die at any point, and the next request goes on from the last entry.
- A workflow, a graph and an agent are the same thing: code that adds entries to a log.
- A server needs no memory of its own, so you can add as many as you like.

```blood
let receipt = bloody.run<Receipt>("refund-42") { r =>
    let order = r.step<Order>("load") { load_order(42)? }?
    if r.wait_for<bool>("approve", "Pay back ${order.cents} cents?")? {
        r.step<Receipt>("pay") { pay(order, r.key("pay"))? }?
    } else {
        Receipt.refused()
    }
}?
```

The first request fails with `bloody.Error.Waiting { name, ask }`. The compiler makes the caller handle it. Later, `bloody.answer("refund-42", "approve", true)` saves the answer, and the same `bloody.run` goes on to `pay`.

## The parts

```
   your project                      your project
   a Blood program                   a Cloudflare Worker
        │                                 │
        │                          bloody.workers            the hosts: network,
        │                          (JS file + Wasm)          storage and clock
        ▼                                 ▼
 ┌────────────────────────────────────────────────┐
 │  bloody.serve       HTTP/JSON and live streams │
 ├────────────────────────────────────────────────┤
 │  bloody.agents      agents, tools, threads,    │ ──▶ Type O (`ai`): models
 │                     scores                     │
 ├────────────────────────────────────────────────┤
 │  bloody             run, step, graph, wait_for │     no dependencies,
 │                     Storage, Telemetry         │     no powers
 └────────────────────────────────────────────────┘
        ▲                  ▲                ▲
   bloody.file      Durable Objects     your storage         plug-ins
```

| Package | Folder | What it holds | Powers it needs |
| --- | --- | --- | --- |
| `bloody` | `packages/core` | Runs, steps, graphs, `Storage`, `Telemetry` | None |
| `bloody.agents` | `packages/agents` | Agents, tools, threads, scores | What Type O needs |
| `bloody.verified` | `packages/verified` | The gate for code a model wrote | `.Clock .Env .Fs .Process .Random` |
| `bloody.serve` | `packages/serve` | Requests in, JSON or a live stream out | None |
| `bloody.file` | `packages/file` | Storage in files, for one server | `.Fs` |
| `bloody.workers` | `packages/workers` | The Cloudflare host | None in Blood: JavaScript does it |
| `bloody.testkit` | `packages/testkit` | The tests every plug-in must pass | None |

A dependency only points down. `bloody` never knows about models, files or Cloudflare.

A project that only wants workflows adds `bloody` and approves no powers (tried). A project that wants agents adds `bloody.agents`, and Blood lists the powers to approve (tried).

## Agents

An `Agent` is plain data: a name, instructions and a step limit. Its tools are one enum. Each variant is a tool, its fields are the input, and its `///` comment is what the model reads.

```blood
@derive(std.Json, ai.Toolset)
enum Tool {
    /// Look up an order.
    Order { id: u64 },
    /// Pay money back.
    Refund { id: u64, cents: u64 },
}

let support = bloody.agents.Agent { name: "support", instructions: "You help customers." }
let said = bloody.run<str>("chat-7") { r =>
    support.generate<Tool>(r, model, question) { move tool =>
        match tool {
            .Order { id } => ai.Output { text: describe(id)? },
            .Refund { id, cents } => {
                if r.wait_for<bool>("refund-$id", "Pay back $cents cents?")? { refund(id, cents)? } else { ai.Output { text: "refused", failed: true } }
            },
        }
    }?
}?
```

Forget to handle a tool and it doesn't compile. Approval isn't a feature of its own: it is `wait_for` inside a tool.

## Workflows and graphs

A workflow is ordinary code with steps. There is no builder to learn: a branch is `if`, a loop is `loop`.

Use a graph when the path matters: when people want to see it, or when a step can go back. The nodes are one enum, and one `match` says where each node goes next. Every move is saved.

```blood
r.graph<Refund>("refund", .Check { cents }, 10) { node =>
    match node {
        .Check { cents } => if cents < 1000 { .Some(.Paid { cents }) } else { .Some(.Ask { cents }) },
        .Ask { cents } => if r.wait_for<bool>("ok", "Pay $cents?")? { .Some(.Paid { cents }) } else { .Some(.Refused) },
        .Paid { .. } | .Refused => .None,
    }
}?
```

`max_moves` (the `10`) stops a graph that goes round forever. With `@derive(verify.Statechart)` on the enum, the graph draws itself as a Mermaid diagram (tried).

## Plug-ins

A plug-in is a Blood `layer`. You choose it in one place, `provide`, and the compiler refuses a program that forgot one.

| You want to change | Service | Comes with |
| --- | --- | --- |
| Where runs are kept | `bloody.Storage` | `Storage.Memory`, `bloody.file`, Durable Objects |
| Which model answers | `ai.Models` | `ai.Live`, `ai.Fake`, `ai.Retry` |
| Who sees what happens | `bloody.Telemetry` | Off, console, memory |

```blood
pub shareable service Storage {
    /// Opens a log for writing and returns its entries. Fails `Busy` while another request has it open.
    fn open(log: str) -> Vec<str> fails { Storage.Error }
    /// Adds the entry number `at`. Fails `Conflict` if that isn't the next one.
    fn append(log: str, at: u64, entry: str) fails { Storage.Error }
    /// Lets the next request open the log.
    fn close(log: str)
}
```

Three functions is the whole job of a storage. A new one is right when `bloody.testkit.storage()` passes with it. Two different storages pass the same tests today (tried).

A layer can also wrap another one. Spending limits, caching and privacy filters are layers around `ai.Models`, not hooks inside the agent.

## Verified by default

Models write a lot of code now, both in this repository and inside the agents people build. We treat both the same: **code counts when a machine has checked it, not when a model says it is done.**

### Code that your agent writes

`bloody.verified.verify(files)` is a gate. What passes becomes a `Verified` value. Its fields are private, so nothing else can make one: a hand-made `Verified` doesn't compile (tried). Write your function as `deploy(code: Verified)`, and unchecked code can't reach it.

| The gate asks | What it catches |
| --- | --- |
| Does it compile? | Wrong types, unhandled errors, memory mistakes |
| Does the linter accept it? | Swallowed errors, dead code |
| Does it have tests, and do they pass? | Wrong results, broken `requires` and `ensures` |

The gate writes `package.blood` itself, with `caps: []`. The code can say in its signature that it needs files or the network, but it can't take them. A test that tried to read a file was refused (tried).

When the gate says no, the answer is the compiler's own message, so the model can read it and try again.

### Code in this repository

The order of events is where systems like this break, and tests rarely hit the bad order. So `bloody` has a model of a run: two requests, two steps, and up to two crashes, in every possible order. Blood's `verify` library walks all of them and proves:

- No entry is written twice.
- No step is skipped.
- Work is done again only after a crash.

The same test plants two bugs, no lock and no place check, and fails unless the proof catches both (tried).

### What this doesn't promise

- A proof is about the model of the code, not about every line of it.
- `requires` and `ensures` are checked while the code runs, not for all inputs.
- No check knows what the person really wanted. Someone still reads the code.
- Blood is pre-alpha. For code from someone you don't trust, run the gate in a sandbox too.
- Workers can't run the Blood compiler. There, the gate has to call a machine that can (planned).

## How it scales

- **No shared memory.** A request opens one log, works, and closes it. Any server can take the next one.
- **No shared lock.** Each run has its own log. On Cloudflare, each run is its own Durable Object, so a million runs don't wait for each other.
- **One request drives a run.** Of eight requests at once, one does the work and the others get `Busy` (tried).
- **Waiting is free.** A run that waits is only rows in storage.

Two guards protect a log. The lock makes sure work isn't done twice. A lock can expire while its owner is only slow, so `append` also checks the entry number, and the late one gets `Conflict`.

**The limit:** opening a run reads its whole log. Keep a run to one piece of work and start a new one for the next. A long conversation is a `Thread`, which gives each run only the messages it needs.

**The other limit:** if a machine dies after a payment and before the save, the step runs again. No framework can prevent that alone. `r.key("pay")` is the same on every try, so the payment service can refuse the copy.

## Cloudflare Workers

`bloody.workers` is one small JavaScript file and one Wasm file. JavaScript does the network, the storage and the clock. Blood does the rest.

- **A new Wasm instance for each request.** Requests can't see each other's memory. It costs about 1.1 MB each while the request runs.
- **Cloudflare does the TLS**, through `fetch`.
- **An alarm wakes a run** that waits for a time. Nothing polls.
- **Tools run one after another.** Wasm has no threads. In a normal Blood program they run at the same time.

| Question | Answer |
| --- | --- |
| Does the core run as Wasm? | Yes: run, agent and tool loop, 84 KB zipped, no imports (tried) |
| Does it run in Cloudflare's engine? | Yes, on a laptop with a fake model: 200 of 200 requests at once (tried) |
| Does it run on Cloudflare itself? | Not tried |
| Does the Durable Object storage work? | Planned |

Blood code waits for JavaScript through JSPI. It works in Cloudflare's engine without a flag, but we found no Cloudflare page that promises it.

## Seven rules

Each rule has a check. A rule without a check is only a wish.

| Rule | Check |
| --- | --- |
| 1. The log is the truth | Every run test repeats with a crash after each save, and must end the same way |
| 2. A request is born, works and ends | No timers and no background tasks in `packages/core` |
| 3. One winner | Every storage passes `bloody.testkit.storage()` |
| 4. Workers is home | The core builds to Wasm and runs in Cloudflare's engine on every commit |
| 5. The core has no powers | `caps: []` and no dependencies in `packages/core/package.blood` |
| 6. Small on purpose | The build fails when the zipped Wasm is over 200 KB |
| 7. Don't build what exists | A new dependency needs a written reason in its pull request |

## Order of work

| Version | What | Done when |
| --- | --- | --- |
| 0.1 | Core, agents, the gate, files, the Cloudflare host, three examples | All tests pass with no API key, and a real deploy answers |
| 0.2 | Sleep and schedules, reconnecting to a stream, retelling old runs, OpenTelemetry, a TypeScript client | A TypeScript app can use a Blood agent |
| 0.3 | Search over documents, MCP server, Postgres and D1, a local page to look at runs | A run can be debugged without reading its log |

[docs/features.md](docs/features.md) has every Mastra feature, our name for it, and its version.

## Why these choices

| We chose | Not | Because |
| --- | --- | --- |
| A log | Snapshots of the whole state | An entry is never changed, so two writers can't mix their states |
| Ordinary code for workflows | A builder with `.then()` | The compiler already checks `if` and `match` |
| Tools as one enum | A list of tool objects | Blood can't store functions in a list, and `match` finds a forgotten tool |
| `Waiting` as an error | A special result | Nobody can forget it: the compiler lists it |
| Type O | Our own model library | It works on Blood 0.0.20 and all 37 of its tests pass |
| `bloody` without agents | One big package | Its rules stay enforced, and workflow users approve no powers |
