# Every Mastra feature, and our name for it

Taken from the [Mastra docs](https://mastra.ai/docs) as they were on 23 December 2026 (version 1.92 alpha). Names can still change before 0.1.

**When** means:

| Mark | Meaning |
| --- | --- |
| **Tried** | Ran in our test project. Comes in 0.1 |
| 0.1, 0.2, 0.3 | The version we plan it for |
| Later | We want it, but it has no date |
| Not needed | Plain Blood or another part already does it |
| No | We won't build it |

How we name things: a plain word, no `create`, no `Bloody` in front. If Blood or Type O has a word for it, we use that word.

## Agents

| Mastra | What it does | In bloody-agents | When |
| --- | --- | --- | --- |
| `new Agent()` | Says what an agent is | `Agent { name, instructions }` | **Tried** |
| `agent.generate()` | Asks, uses tools, answers | `agent.generate<Tool>(r, model, input)` | **Tried** |
| `createTool()` | A function the model can call | One variant of your `Tool` enum | **Tried** |
| `maxSteps` | Stops an agent that goes on forever | `Agent.max_steps` | **Tried** |
| Tool approval | A person says yes first | `r.wait_for<bool>()` in the tool | **Tried** |
| Durable agents | Goes on after a crash | Every agent | **Tried** |
| `agent.stream()` | Sends the answer in pieces | `agent.stream<Tool>()` | 0.1 |
| Structured output | Returns a typed value | `agent.generate_object<T>()` | 0.1 |
| Parallel tool calls | Runs tools at the same time | Automatic. One by one on Workers | 0.1 |
| Dynamic configuration | Other instructions or model per request | Not needed: an `Agent` is data, so build it per request | 0.1 |
| Subagents, agents as tools | One agent asks another | `helper.generate()` in a tool, inside `r.child()` | 0.1 |
| Agent networks | Old way to route between agents | No: Mastra dropped it too | No |
| Classifier | Picks one of a few answers | `agent.generate_object<YourEnum>()` | 0.1 |
| Processors | Change messages on the way in or out | A layer around `ai.Models` | 0.1 |
| Guardrails | Block attacks, private data, bad words | `Guard.Injection`, `Guard.Private`, `Guard.Moderate` | 0.2 |
| Cost limits | Stop at a budget | `Budget(cents)` | 0.2 |
| Response caching | Don't pay twice for the same question | `Cached` | 0.2 |
| Model fallback | Try another model | `ai.Retry` (0.1), `Fallback` | 0.2 |
| Skills | Instructions an agent loads when needed | `Skill` | 0.2 |
| Goals | Works until a judge is happy | `agent.pursue(goal)` | 0.2 |
| Code mode | The model writes one program that calls tools | `Program`, checked by the gate first | 0.3 |
| Voice | Speaks and listens | `bloody.voice` | Later |
| Browser | Uses web pages | `bloody.browser` | Later |
| Channels | Slack, Discord, Telegram, Teams | `bloody.slack` and so on | Later |

## Workflows and graphs

| Mastra | What it does | In bloody-agents | When |
| --- | --- | --- | --- |
| `createWorkflow()` | A piece of work with steps | `bloody.run(id) { r => ... }` | **Tried** |
| `createStep()`, `.then()` | One saved step | `r.step("name") { ... }` | **Tried** |
| `.branch()` | Picks a path | `if` and `match` | **Tried** |
| `.dowhile()`, `.dountil()` | Repeats | `loop` | **Tried** |
| `.map()` | Changes data between steps | Not needed: a line of Blood | **Tried** |
| The workflow graph | Shows and follows a path | `r.graph("name", start) { node => ... }` | **Tried** |
| `suspend()`, `resume()` | Waits for a person | `r.wait_for<T>()`, `bloody.answer()` | **Tried** |
| Snapshots | Keep the state of a run | The log | **Tried** |
| Restart after a crash | Goes on with a broken run | `bloody.run` with the same ID | **Tried** |
| `bail()` | Stops early with a result | `return` | **Tried** |
| Workflow state | Values all steps can see | Not needed: variables, or the data in a node | **Tried** |
| `.parallel()` | Different steps at once | `r.all { ... }` | 0.1 |
| `.foreach()` | One step for each item | `r.each(items) { ... }` | 0.1 |
| Retries | Tries again after an error | `r.step_with("name", .{ tries: 3 })` | 0.1 |
| Timeouts | Gives up after some time | `r.step_with("name", .{ timeout })` | 0.1 |
| Nested workflows | A workflow in a workflow | `r.child("name") { r => ... }` | 0.1 |
| `onFinish`, `onError` | Do something at the end | Not needed: the next line, or `catch` | 0.1 |
| Workflow streaming | Shows steps as they happen | `bloody.Telemetry` | 0.1 |
| `sleep()` | Waits for a time | `r.sleep_until("name", time)` | 0.2 |
| Schedules | Starts at fixed times | `Schedule`, with Cloudflare Cron or your own cron | 0.2 |
| Time travel | Runs again from an old step | `bloody.fork(id, step)` | 0.2 |
| Background tasks | A slow tool that doesn't block | `r.child` that goes on in its own request | 0.2 |
| Signals | Sends news to a run that works | `bloody.send(id, message)` | 0.2 |
| Workflows from JSON | Makes a workflow without code | Later | Later |
| Inngest and Temporal runners | Another service keeps the run safe | Not needed: the log does it | No |

## Memory and knowledge

| Mastra | What it does | In bloody-agents | When |
| --- | --- | --- | --- |
| Storage | Keeps everything | `bloody.Storage` | **Tried** |
| Threads, message history | Remembers a conversation | `Thread` | 0.1 |
| Working memory | Facts about a user | `Notes<T>` | 0.1 |
| Memory processors | Keep only what fits | `Window` | 0.1 |
| Observational memory | Makes old messages short | `Thread.shorten()` | 0.2 |
| Shared threads | Many people in one conversation | `Thread`, with a name on each message | 0.2 |
| Semantic recall | Finds old messages by meaning | `Recall` | 0.3 |
| Vector stores | Search by meaning | `Vectors` service | 0.3 |
| RAG: split, embed, search, rank | Answers from your documents | `bloody.search` | 0.3 |
| Knowledge | Shared pages for agents | `bloody.search` first | Later |
| About 30 storage packages | Work with your database | `bloody.file`, Durable Objects (0.1), Postgres, D1 (0.3). `testkit` helps others add more | 0.1 |

## Serving and connecting

| Mastra | What it does | In bloody-agents | When |
| --- | --- | --- | --- |
| Server | Agents over HTTP | `bloody.serve` | 0.1 |
| Cloudflare deployer | Runs on Workers | `bloody.workers` | 0.1 |
| Other deployers | Vercel, Netlify | One host file for each | 0.3 |
| Server adapters | Hono, Express and so on | Not needed: a request is a value, so any server fits | 0.1 |
| MCP client | Uses tools from MCP servers | `ai.Mcp` on a normal machine (0.1), over the network | 0.3 |
| MCP server | Gives your tools to others | `bloody.mcp` | 0.3 |
| Resumable streams | A client comes back after a lost connection | `bloody.watch(id, from)` | 0.2 |
| Client SDK | Calls agents from a web app | An npm package | 0.2 |
| Authentication | Who is asking? | `Auth` service | 0.2 |
| Roles and permissions | Who may do what? A paid license in Mastra | A check in your code first, then `Auth` | Later |
| Agent identity | An agent proves who it is. A paid license in Mastra | Later | Later |
| A2A, ACP | Talks to other agents | `bloody.a2a`, `bloody.acp` | Later |

## Quality

| Mastra | What it does | In bloody-agents | When |
| --- | --- | --- | --- |
| Quick checks | Looks for words and tool calls | `assert` in `blood test` | **Tried** |
| Scorers | Give an answer a mark | `Score`, a function from 0 to 1 | 0.1 |
| A model as judge | Another model gives the mark | `Score.judge(model, question)` | 0.1 |
| Gates | Fail the build on a low mark | `blood test` | 0.1 |
| Conversations as tests | Scores many turns | A test with a `Thread` | 0.1 |
| Datasets | Saved questions and answers | `Cases<T>`, a JSON file | 0.2 |
| Experiments | Is version B better than A? | `bloody.agents.compare(a, b, cases)` | 0.2 |
| Tracing | Shows what happened | `bloody.Telemetry` | 0.1 |
| Exporters | Send traces to other tools | `bloody.otel` | 0.2 |
| Logging | Writes lines | Not needed: `std.Log` | 0.1 |
| Token use and cost | What did it cost? | `ai.Usage` in `Telemetry` | 0.1 |
| Feedback | People give a thumb up or down | Later | Later |

## Computers and code

| Mastra | What it does | In bloody-agents | When |
| --- | --- | --- | --- |
| Coding agent | An agent that writes code | `bloody.verified` writes, checks and tries again | 0.1 |
| Sandbox | A safe computer for an agent | `Sandbox` service | 0.3 |
| Files | An agent reads and writes files | A tool with `std.sys.Fs` | 0.3 |
| Language server | An agent looks up code | Not needed: `blood show` and `blood map` | 0.1 |
| Computer use | Mouse, keyboard and screen | Later | Later |

## Tools for people

| Mastra | What it does | In bloody-agents | When |
| --- | --- | --- | --- |
| `mastra dev` | Runs it on your computer | `blood run` | 0.1 |
| Templates | A start for your project | `examples/` | 0.1 |
| Studio | A page to try agents and see runs | A small page that reads logs | 0.3 |
| Editor, Agent Builder | Changes agents without code | No | No |
| Mastra platform, Gateway | A paid service that runs it for you | No: this is a library | No |

## What Mastra's docs don't offer

| What | In bloody-agents | When |
| --- | --- | --- |
| Code from a model can't be used before it is checked | `Verified`, made only by the gate | **Tried** |
| Code from a model can't take files or the network | `caps: []`, written by the gate | **Tried** |
| Every order of two requests and two crashes is checked | A `verify` model of a run | **Tried** |
| Every new storage proves that only one request wins | `bloody.testkit.storage()` | **Tried** |
| A forgotten tool or graph node doesn't compile | `match` on your enum | **Tried** |
| You see which powers a package wants before you install it | Blood's `caps` and `grants` | **Tried** |
| Schedules fire on Workers without another service | Cloudflare alarms and Cron | 0.2 |

Mastra's own docs say its built-in scheduler [doesn't fire on Cloudflare Workers](https://mastra.ai/docs/workflows/scheduled-workflows), and that one winner for `resume()` [isn't enforced](https://mastra.ai/reference/workflows/run-methods/resume) on Cloudflare D1, KV and Durable Objects.

Mastra still does far more today. It has years of work, about 30 storages and a studio. We are smaller on purpose, and safer where it matters.
