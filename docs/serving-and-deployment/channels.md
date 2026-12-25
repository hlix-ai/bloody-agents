# Channels

`bloody.channels` (`packages/channels`, `caps: [.Clock, .Scheduler, .Stdio]`) provides plain-value webhook parsers and HTTP reply handlers for Slack, Discord, and Telegram. It depends only on `bloody` and `bloody.serve`, opens no sockets, and maps every incoming message to a deterministic durable run ID.

## Core types

```blood
@derive(Copy, Eq, Show, std.Json)
pub enum ChannelKind { Slack, Discord, Telegram }

@derive(Eq, Show, std.Json)
pub struct IncomingMessage {
    pub kind: ChannelKind,
    pub channel_id: str,
    pub user_id: str,
    pub thread_id: str,
    pub text: str,
}

@derive(Eq, Show, std.Json)
pub struct OutgoingReply {
    pub text: str,
    pub thread_id: str = "",
}

@derive(Eq, Show)
pub enum SlackEvent {
    UrlVerification { challenge: str },
    Message { message: IncomingMessage },
}

@derive(Eq, Show)
pub enum DiscordEvent {
    Ping,
    Message { message: IncomingMessage },
}
```

`IncomingMessage.run_id()` derives a scoped run ID from the platform, channel, and thread:

```blood
pub fn IncomingMessage.run_id(msg: IncomingMessage) -> str
// Returns: "channel/<slack|discord|telegram>/<channel_id>/<thread_id>"
```

## Parsers

```blood
pub fn parse_slack(body: str) -> Result<SlackEvent, str>
pub fn parse_discord(body: str) -> Result<DiscordEvent, str>
pub fn parse_telegram(body: str) -> Result<IncomingMessage, str>
```

| Parser | Accepted payloads | Normalization rules |
| --- | --- | --- |
| `parse_slack` | `type: "url_verification"` or `type: "event_callback"` with `event.type: "message"` | Uses `event.thread_ts` as `thread_id`, falling back to `event.ts` when absent or empty |
| `parse_discord` | `type: 1` (ping) or `type: 2` (application command interaction) | Reads `channel_id`, `id` (as `thread_id`), `member.user.id`, and text from `data.options[0].value` (falling back to top-level `content`) |
| `parse_telegram` | Bot API update with `message` object | Reads `chat.id` (as `channel_id`), `from.id` (as `user_id`), `message_id` (as `thread_id`), and `text`; converts numeric IDs to strings |

All three parsers return `.Err(message)` on invalid JSON, missing required fields, wrong field types, or unsupported event types.

## Webhook handlers

```blood
pub fn handle_slack(
    req: bloody.serve.Request,
    on_msg: (IncomingMessage) -> Result<str, bloody.Error>,
) -> bloody.serve.Response

pub fn handle_discord(
    req: bloody.serve.Request,
    on_msg: (IncomingMessage) -> Result<str, bloody.Error>,
) -> bloody.serve.Response

pub fn handle_telegram(
    req: bloody.serve.Request,
    on_msg: (IncomingMessage) -> Result<str, bloody.Error>,
) -> bloody.serve.Response
```

Each handler enforces `POST` (`405` otherwise), parses the request body (`400` on invalid payload), handles platform verification events directly, and maps `on_msg` outcomes consistently:

| Platform | Verification event | `.Ok(text)` (`200`) | `Waiting { ask, .. }` (`202`) | Other `bloody.Error` (`500`) |
| --- | --- | --- | --- | --- |
| Slack | `url_verification` → `200 {"challenge":"..."}` | `OutgoingReply { text, thread_id }` | `OutgoingReply { text: ask, thread_id }` | `{"error":"..."}` |
| Discord | `type: 1` ping → `200 {"type":1}` | `{"type":4,"data":{"content":text}}` | `{"type":4,"data":{"content":ask}}` | `{"error":"..."}` |
| Telegram | — | `{"method":"sendMessage","chat_id":"...","text":text}` | `{"method":"sendMessage","chat_id":"...","text":ask}` | `{"error":"..."}` |

```blood
let resp = bloody.channels.handle_slack(req) { msg =>
    let run_id = msg.run_id()
    let out: Result<str, bloody.Error> = try {
        bloody.run<str>(run_id) { r =>
            r.step<str>("reply") { "Received: ${msg.text}" }?
        }?
    }
    out
}
```

## Security note

Verify platform webhook signatures (such as Slack signing secrets, Discord Ed25519 signatures, or Telegram secret-token headers) at your HTTP edge before passing requests to `handle_slack`, `handle_discord`, or `handle_telegram`.

## Next steps

- [HTTP and SSE](http-and-sse.md) — Plain-value HTTP dispatch and authorization policies
- [A2A](a2a.md) — Agent-to-Agent discovery and JSON-RPC task exchange
- [Threads and Notes](../memory/threads-and-notes.md) — Multi-user `Thread.user_from` conversations
