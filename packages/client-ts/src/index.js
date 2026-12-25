const TERMINAL_EVENTS = new Set(["done", "waiting", "error"]);
const DEFAULT_MAX_RECONNECTS = 3;

export class BloodyClientError extends Error {
  constructor(message, status, body = "") {
    super(message);
    this.name = "BloodyClientError";
    this.status = status;
    this.body = body;
  }
}

async function* readChunks(readable) {
  if (readable && typeof readable.getReader === "function") {
    const reader = readable.getReader();
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          return;
        }
        if (value !== undefined) {
          yield value;
        }
      }
    } finally {
      reader.releaseLock();
    }
  }
  for await (const chunk of readable) {
    yield chunk;
  }
}

export async function* parseSse(readable) {
  const decoder = new TextDecoder("utf-8");
  let buffer = "";
  let eventName = "";
  let eventId;
  let dataLines = [];

  const processLine = (line) => {
    if (line === "") {
      if (dataLines.length === 0) {
        eventName = "";
        eventId = undefined;
        return null;
      }
      const ev = {
        event: eventName || "message",
        data: dataLines.join("\n"),
      };
      if (eventId !== undefined) {
        ev.id = eventId;
      }
      eventName = "";
      eventId = undefined;
      dataLines = [];
      return ev;
    }

    if (line.startsWith(":")) {
      return null;
    }

    const colon = line.indexOf(":");
    let field;
    let value;
    if (colon === -1) {
      field = line;
      value = "";
    } else {
      field = line.slice(0, colon);
      value = line.slice(colon + 1);
      if (value.startsWith(" ")) {
        value = value.slice(1);
      }
    }

    if (field === "data") {
      dataLines.push(value);
    } else if (field === "event") {
      eventName = value;
    } else if (field === "id") {
      if (!value.includes("\0")) {
        eventId = value;
      }
    }

    return null;
  };

  const drainLines = (flush) => {
    const events = [];
    let start = 0;

    while (start < buffer.length) {
      let newlineIdx = -1;
      let skip = 0;

      for (let i = start; i < buffer.length; i += 1) {
        const ch = buffer.charCodeAt(i);
        if (ch === 10) {
          newlineIdx = i;
          skip = 1;
          break;
        }
        if (ch === 13) {
          if (i + 1 === buffer.length && !flush) {
            // Wait for the next chunk to distinguish lone CR from CRLF.
            buffer = buffer.slice(start);
            return events;
          }
          newlineIdx = i;
          skip = i + 1 < buffer.length && buffer.charCodeAt(i + 1) === 10 ? 2 : 1;
          break;
        }
      }

      if (newlineIdx === -1) {
        break;
      }

      const ev = processLine(buffer.slice(start, newlineIdx));
      if (ev !== null) {
        events.push(ev);
      }
      start = newlineIdx + skip;
    }

    buffer = buffer.slice(start);
    if (flush && buffer.length > 0) {
      const ev = processLine(buffer);
      if (ev !== null) {
        events.push(ev);
      }
      buffer = "";
    }

    return events;
  };

  for await (const chunk of readChunks(readable)) {
    buffer += typeof chunk === "string" ? chunk : decoder.decode(chunk, { stream: true });
    for (const ev of drainLines(false)) {
      yield ev;
    }
  }

  buffer += decoder.decode();
  for (const ev of drainLines(true)) {
    yield ev;
  }
}

function formatErrorMessage(status, body) {
  if (body) {
    try {
      const parsed = JSON.parse(body);
      if (parsed && typeof parsed.error === "string" && parsed.error.length > 0) {
        return `HTTP ${status}: ${parsed.error}`;
      }
    } catch {
      // Fall back to the raw response body.
    }
    return `HTTP ${status}: ${body}`;
  }
  return `HTTP ${status}`;
}

export class BloodyClient {
  #baseUrl;
  #token;
  #fetch;

  constructor(options) {
    this.#baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.#token = options.token;
    this.#fetch = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
  }

  #headers(extra = {}) {
    const headers = { ...extra };
    if (this.#token) {
      headers.Authorization = `Bearer ${this.#token}`;
    }
    return headers;
  }

  async #assertOk(res) {
    if (res.status >= 400 || !res.ok) {
      const body = await res.text();
      throw new BloodyClientError(formatErrorMessage(res.status, body), res.status, body);
    }
  }

  async health() {
    const res = await this.#fetch(`${this.#baseUrl}/health`, {
      method: "GET",
      headers: this.#headers(),
    });
    await this.#assertOk(res);
    return res.json();
  }

  async run(id, body) {
    const res = await this.#fetch(`${this.#baseUrl}/runs/${encodeURIComponent(id)}`, {
      method: "POST",
      headers: this.#headers({ "Content-Type": "text/plain; charset=utf-8" }),
      body: body ?? "",
    });
    await this.#assertOk(res);
    return res.json();
  }

  async answer(id, step, value) {
    const res = await this.#fetch(`${this.#baseUrl}/runs/${encodeURIComponent(id)}/answer`, {
      method: "POST",
      headers: this.#headers({ "Content-Type": "application/json" }),
      body: JSON.stringify({ step, value: JSON.stringify(value) }),
    });
    await this.#assertOk(res);
    return res.json();
  }

  async *#openWatch(id, from, options) {
    const headers = this.#headers({ Accept: "text/event-stream" });
    let url = `${this.#baseUrl}/runs/${encodeURIComponent(id)}/watch`;
    if (from !== undefined) {
      const value = String(from);
      url += `?from=${encodeURIComponent(value)}`;
      headers["Last-Event-ID"] = value;
    }
    const res = await this.#fetch(url, {
      method: "GET",
      headers,
      signal: options?.signal,
    });
    await this.#assertOk(res);
    if (!res.body) {
      throw new BloodyClientError("SSE response contained no body", res.status, "");
    }
    yield* parseSse(res.body);
  }

  async *watch(id, from, options) {
    yield* this.#openWatch(id, from, options);
  }

  async *stream(id, body, options) {
    const maxReconnects = options?.maxReconnects ?? DEFAULT_MAX_RECONNECTS;
    const signal = options?.signal;
    let lastEventId;
    let terminal = false;
    let reconnects = 0;

    const consume = async function* (source) {
      for await (const ev of source) {
        if (ev.id !== undefined && ev.id !== "") {
          lastEventId = ev.id;
        }
        yield ev;
        if (TERMINAL_EVENTS.has(ev.event)) {
          terminal = true;
          return;
        }
      }
    };

    let lastError;
    try {
      const res = await this.#fetch(`${this.#baseUrl}/runs/${encodeURIComponent(id)}/stream`, {
        method: "POST",
        headers: this.#headers({
          Accept: "text/event-stream",
          "Content-Type": "text/plain; charset=utf-8",
        }),
        body: body ?? "",
        signal,
      });
      await this.#assertOk(res);
      if (!res.body) {
        throw new BloodyClientError("SSE response contained no body", res.status, "");
      }
      yield* consume(parseSse(res.body));
    } catch (err) {
      if (err instanceof BloodyClientError || signal?.aborted) {
        throw err;
      }
      lastError = err;
    }

    while (!terminal && !signal?.aborted && lastEventId !== undefined && reconnects < maxReconnects) {
      reconnects += 1;
      lastError = undefined;
      try {
        yield* consume(this.#openWatch(id, lastEventId, { signal }));
      } catch (err) {
        if (err instanceof BloodyClientError || signal?.aborted) {
          throw err;
        }
        lastError = err;
      }
    }

    if (!terminal && lastError !== undefined) {
      throw lastError;
    }
  }
}
