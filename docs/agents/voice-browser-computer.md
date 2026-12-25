# Voice, Browser, and Computer Use

Three packages declaring only `caps: [.Clock, .Scheduler, .Stdio]` provide durable service abstractions for audio I/O, web automation, and GUI actions. Each package depends only on `bloody`, ships deterministic in-memory layers for offline testing, and checkpoints operations as `bloody.Run` steps so replays never repeat side effects.

## Voice (`bloody.voice`)

`bloody.voice` (`packages/voice`, `caps: [.Clock, .Scheduler, .Stdio]`) defines speech-to-text and text-to-speech behind the `Voice` service, paired with `Voice.Fake` and durable step helpers.

```blood
@derive(Copy, Eq, Show, std.Json)
pub enum AudioFormat {
    Wav,
    Mp3,
    Opus,
    Pcm16,
}

@derive(Eq, Show, std.Json)
pub struct AudioClip {
    pub format: AudioFormat,
    pub sample_rate: u32 = 16000,
    pub base64_data: str,
}

@derive(Eq, Show, std.Json)
pub struct Transcript {
    pub text: str,
    pub language: str = "en",
    pub duration_ms: u64 = 0,
}

@derive(Eq, Show, std.Json)
pub struct SpeechOptions {
    pub format: AudioFormat = .Mp3,
    pub speed_pct: u16 = 100,
    pub voice: str = "default",
}

@derive(Eq, Show)
pub enum VoiceError {
    EmptyInput,
    UnsupportedFormat { format: AudioFormat },
    Provider { why: str },
}

pub shareable service Voice {
    fn listen(audio: AudioClip) -> Transcript fails { VoiceError }
    fn speak(text: str, opts: SpeechOptions) -> AudioClip fails { VoiceError }
}

pub shareable service Voice.Stats {
    fn listen_calls() -> u64
    fn speak_calls() -> u64
}
```

### Offline testing and durable steps

- `Voice.Fake(move transcripts: Vec<Transcript>)` implements `Voice` and `Voice.Stats`. It returns scripted transcripts in order, emits synthetic `AudioClip` values (`sample_rate: 16000`, `base64_data: "audio:${opts.voice}:${text.len()}"`), rejects empty audio/text with `VoiceError.EmptyInput`, and fails with `VoiceError.Provider` once transcripts are exhausted.
- `listen_step` and `speak_step` check `r.saved<T>(name)?` before calling `Voice`, save the result with `r.save`, and return the saved value on replay:

```blood
pub fn listen_step(
    r: bloody.Run,
    name: str,
    audio: AudioClip,
) -> Transcript needs { bloody.Storage, Voice } fails { bloody.Error, VoiceError }

pub fn speak_step(
    r: bloody.Run,
    name: str,
    text: str,
    opts: SpeechOptions,
) -> AudioClip needs { bloody.Storage, Voice } fails { bloody.Error, VoiceError }
```

```blood
let heard = bloody.run<bloody.voice.Transcript>("call-1") { r =>
    let clip = bloody.voice.AudioClip { format: .Wav, base64_data: "UklGRg==" }
    let t = bloody.voice.listen_step(r, "listen", clip)?
    let _reply = bloody.voice.speak_step(r, "speak", "You said: ${t.text}", bloody.voice.SpeechOptions {})?
    t
}?
```

## Browser (`bloody.browser`)

`bloody.browser` (`packages/browser`, `caps: [.Clock, .Scheduler, .Stdio]`) defines web automation actions behind `Browser`, an offline fixture layer `Browser.Memory`, an SSRF and host-allowlist guard `Browser.Restrict`, and a durable `step` helper.

```blood
@derive(Eq, Show, std.Json)
pub enum BrowserAction {
    Navigate { url: str },
    Click { selector: str },
    Fill { selector: str, value: str },
    ExtractText { selector: str = "body" },
    Snapshot,
    Screenshot,
}

@derive(Eq, Show, std.Json)
pub struct PageState {
    pub url: str
    pub title: str
    pub text: str
    pub html: str = ""
}

@derive(Eq, Show, std.Json)
pub struct ActionResult {
    pub url: str
    pub output: str
}

@derive(Eq, Show)
pub enum BrowserError {
    BlockedUrl { url: str, why: str },
    NotFound { selector: str },
    NavigationFailed { url: str, why: str },
}

pub shareable service Browser {
    fn run(action: BrowserAction) -> ActionResult fails { BrowserError }
}

pub shareable service Browser.Stats {
    fn action_count() -> u64
}
```

### SSRF and allowlist guard (`Browser.Restrict`)

`Browser.Restrict(allowed_hosts: Vec<str>)` wraps an inner `Browser` and validates every `.Navigate { url }` action before forwarding it:

- Allows `https://` URLs only; rejects all other schemes with `BrowserError.BlockedUrl`.
- Rejects backslashes, control or whitespace bytes (`<= 32` or `127`), and `@` userinfo in the authority.
- Rejects empty hosts, malformed IPv6 bracket literals, and non-numeric or empty ports.
- Blocks loopback and private host patterns (ASCII case-insensitive): `localhost`, `*.localhost`, `127.*`, `169.254.*`, `10.*`, `192.168.*`, `::1`, and `[::1]`.
- Requires an ASCII case-insensitive match against `allowed_hosts`.

Non-navigation actions (`Click`, `Fill`, `ExtractText`, `Snapshot`, `Screenshot`) pass straight through to the wrapped `Browser`.

```blood
pub layer Browser.Memory(pages: Map<str, PageState>): Browser, Browser.Stats
pub layer Browser.Restrict(allowed_hosts: Vec<str>): Browser needs { Browser }

pub fn step(
    r: bloody.Run,
    name: str,
    action: BrowserAction,
) -> ActionResult needs { bloody.Storage, Browser } fails { bloody.Error, BrowserError }
```

Compose `Browser.Restrict` over `Browser.Memory` (or a production browser driver) and run actions via `bloody.browser.step`:

```blood
provide {
    bloody.Storage.Memory(),
    bloody.browser.Browser.Memory(pages),
    bloody.browser.Browser.Restrict(["docs.example.com"]),
} {
    let page = bloody.run<bloody.browser.ActionResult>("browse-1") { r =>
        bloody.browser.step(r, "open", .Navigate { url: "https://docs.example.com/start" })?
    }?
}
```

## Computer Use (`bloody.computer`)

`bloody.computer` (`packages/computer`, `caps: [.Clock, .Scheduler, .Stdio]`) defines GUI automation behind `Computer`, an in-memory recording layer `Computer.Memory`, a bounds and key-block guard `Computer.Bounded`, and durable step helpers including human approval.

```blood
@derive(Copy, Eq, Show, std.Json)
pub enum MouseButton {
    Left,
    Right,
    Middle,
}

@derive(Copy, Eq, Show, std.Json)
pub struct DisplaySize {
    pub width: u32
    pub height: u32
}

@derive(Eq, Show, std.Json)
pub enum GuiAction {
    Screenshot,
    Move { x: u32, y: u32 },
    Click { x: u32, y: u32, button: MouseButton = .Left },
    DoubleClick { x: u32, y: u32 },
    Drag { from_x: u32, from_y: u32, to_x: u32, to_y: u32 },
    TypeText { text: str },
    KeyPress { key: str },
    Scroll { x: u32, y: u32, delta_y: i32 },
}

@derive(Eq, Show, std.Json)
pub struct GuiResult {
    pub ok: bool = true
    pub screenshot_base64: Option<str> = .None
    pub note: str = ""
}

@derive(Eq, Show)
pub enum ComputerError {
    OutOfBounds { x: u32, y: u32, width: u32, height: u32 },
    BlockedKey { key: str },
    Failed { why: str },
}

pub shareable service Computer {
    fn size() -> DisplaySize
    fn perform(action: GuiAction) -> GuiResult fails { ComputerError }
}

pub shareable service Computer.Log {
    fn actions() -> Vec<GuiAction>
}
```

### Bounds guard (`Computer.Bounded`) and `approved_step`

- `Computer.Memory(screen: DisplaySize)` implements `Computer` and `Computer.Log`, records every performed action in order, and returns `screenshot_base64: .Some("AAAA")` for `.Screenshot`.
- `Computer.Bounded(blocked_keys: Vec<str>)` wraps an inner `Computer` and validates actions against `Computer.size()`:
  - Fails with `ComputerError.OutOfBounds` when `x >= screen.width` or `y >= screen.height` on `Move`, `Click`, `DoubleClick`, `Scroll`, or either endpoint of `Drag`.
  - Fails with `ComputerError.BlockedKey` when a `KeyPress` matches any non-empty entry in `blocked_keys` (ASCII case-insensitive).
  - Passes `Screenshot` and `TypeText` directly to the wrapped `Computer`.
- `step` saves and replays a `GuiResult` under `name`.
- `approved_step` waits for a boolean answer at `"$name/approve"` via `r.wait_for<bool>`. If approved, it delegates to `step(r, name, action)?`; if refused, it returns `GuiResult { ok: false, note: "refused" }` without calling `Computer.perform`.

```blood
pub layer Computer.Memory(screen: DisplaySize): Computer, Computer.Log
pub layer Computer.Bounded(blocked_keys: Vec<str>): Computer needs { Computer }

pub fn step(
    r: bloody.Run,
    name: str,
    action: GuiAction,
) -> GuiResult needs { bloody.Storage, Computer } fails { bloody.Error, ComputerError }

pub fn approved_step(
    r: bloody.Run,
    name: str,
    prompt: str,
    action: GuiAction,
) -> GuiResult needs { bloody.Storage, Computer } fails { bloody.Error, ComputerError }
```

## Next steps

- [Tools and Approvals](tools-and-approvals.md) — Enum toolsets and `wait_for` sign-off
- [Guardrails and Layers](guardrails-and-layers.md) — Model middleware and guardrail layers
- [Verified Code](../verified-code/overview.md) — Code gating and `bloody.sandbox`
