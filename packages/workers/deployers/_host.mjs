const enc = new TextEncoder();
const dec = new TextDecoder();

const STORAGE_OPEN_BUSY = -1;
const STORAGE_OPEN_FAILED = -2;
const STORAGE_APPEND_OK = 0;
const STORAGE_APPEND_CONFLICT = -1;
const STORAGE_APPEND_FAILED = -2;

function hasJspi() {
  return (
    typeof WebAssembly.Suspending === "function" &&
    typeof WebAssembly.promising === "function"
  );
}

function parseHeaders(raw) {
  const headers = {};
  for (const line of raw.split("\n")) {
    const sep = line.indexOf(":");
    if (sep <= 0) continue;
    const name = line.slice(0, sep).trim();
    const value = line.slice(sep + 1).trim();
    if (name.length > 0) {
      headers[name] = value;
    }
  }
  return headers;
}

function buildRequestPayload(req, body) {
  const url = new URL(req.url);
  const headers = [];
  req.headers.forEach((value, name) => {
    headers.push({ name, value });
  });
  return JSON.stringify({
    method: req.method,
    path: `${url.pathname}${url.search}`,
    headers,
    body,
  });
}

function buildHttpResponse(rawResponse) {
  const parsed = JSON.parse(rawResponse);
  const headers = new Headers();
  for (const h of parsed.headers ?? []) {
    headers.append(h.name, h.value);
  }
  return new Response(parsed.body ?? "", { status: parsed.status, headers });
}

async function resolveModule(wasmModule) {
  const resolved = await wasmModule;
  if (resolved instanceof WebAssembly.Module) {
    return resolved;
  }
  if (ArrayBuffer.isView(resolved) || resolved instanceof ArrayBuffer) {
    return WebAssembly.compile(resolved);
  }
  throw new TypeError(
    "wasmModule must be a WebAssembly.Module, ArrayBuffer, or TypedArray"
  );
}

async function createHostInstance({ wasmModule, storage, fetchImpl, onEmit }) {
  const module = await resolveModule(wasmModule);
  const doFetch = fetchImpl ?? globalThis.fetch;
  const openLogs = new Set();
  let reader = null;
  let lastChunk = new Uint8Array();
  let openEntries = [];

  let exportsRef;
  const viewBytes = (ptr, len) => new Uint8Array(exportsRef.memory.buffer, ptr >>> 0, len >>> 0);
  const readUtf8 = (ptr, len) => dec.decode(viewBytes(ptr, len));

  const imports = {
    env: {
      bloody_fetch: new WebAssembly.Suspending(async (uPtr, uLen, hPtr, hLen, bPtr, bLen) => {
        if (reader) {
          try {
            await reader.cancel();
          } catch {
            // Ignore cancellation errors when replacing an active stream reader.
          }
          reader = null;
        }
        try {
          const res = await doFetch(readUtf8(uPtr, uLen), {
            method: "POST",
            headers: parseHeaders(readUtf8(hPtr, hLen)),
            body: readUtf8(bPtr, bLen),
          });
          reader = res.body ? res.body.getReader() : null;
          return res.status;
        } catch {
          reader = null;
          return 0;
        }
      }),

      bloody_next_len: new WebAssembly.Suspending(async () => {
        if (!reader) {
          lastChunk = new Uint8Array();
          return 0;
        }
        const { done, value } = await reader.read();
        lastChunk = done || !value ? new Uint8Array() : value;
        if (done) {
          reader = null;
        }
        return lastChunk.length;
      }),

      bloody_next_take: (ptr, len) => {
        viewBytes(ptr, len).set(lastChunk.subarray(0, len >>> 0));
      },

      bloody_emit: (ptr, len) => {
        onEmit(readUtf8(ptr, len));
      },

      bloody_storage_open: new WebAssembly.Suspending(async (logPtr, logLen) => {
        if (!storage) return STORAGE_OPEN_FAILED;
        const log = readUtf8(logPtr, logLen);
        try {
          const result = await storage.open(log);
          if (!result || typeof result.status !== "number") return STORAGE_OPEN_FAILED;
          if (result.status === STORAGE_OPEN_BUSY) return STORAGE_OPEN_BUSY;
          if (result.status < STORAGE_OPEN_BUSY || !Array.isArray(result.entries)) {
            return STORAGE_OPEN_FAILED;
          }
          openLogs.add(log);
          openEntries = result.entries.map((entry) => enc.encode(entry));
          return openEntries.length;
        } catch {
          return STORAGE_OPEN_FAILED;
        }
      }),

      bloody_storage_entry_len: (index) => {
        const idx = index >>> 0;
        return idx < openEntries.length ? openEntries[idx].length : 0;
      },

      bloody_storage_entry_take: (index, ptr, len) => {
        const idx = index >>> 0;
        if (idx >= openEntries.length) return;
        viewBytes(ptr, len).set(openEntries[idx].subarray(0, len >>> 0));
      },

      bloody_storage_append: new WebAssembly.Suspending(async (logPtr, logLen, at, entryPtr, entryLen) => {
        if (!storage) return STORAGE_APPEND_FAILED;
        const log = readUtf8(logPtr, logLen);
        const entry = readUtf8(entryPtr, entryLen);
        try {
          const rc = await storage.append(log, at >>> 0, entry);
          if (rc === STORAGE_APPEND_OK) return STORAGE_APPEND_OK;
          if (rc === STORAGE_APPEND_CONFLICT) return STORAGE_APPEND_CONFLICT;
          return STORAGE_APPEND_FAILED;
        } catch {
          return STORAGE_APPEND_FAILED;
        }
      }),

      bloody_storage_close: new WebAssembly.Suspending(async (logPtr, logLen) => {
        if (!storage) return;
        const log = readUtf8(logPtr, logLen);
        openLogs.delete(log);
        try {
          await storage.close(log);
        } catch {
          // Best-effort release during teardown.
        }
      }),

      bloody_now_ms: () => BigInt(Date.now()),
    },
  };

  const instance = new WebAssembly.Instance(module, imports);
  exportsRef = instance.exports;
  exportsRef.__wasm_call_ctors?.();

  const cleanup = async () => {
    if (reader) {
      try {
        await reader.cancel();
      } catch {
        // Ignore stream cancellation errors during cleanup.
      }
      reader = null;
    }
    for (const log of Array.from(openLogs)) {
      openLogs.delete(log);
      try {
        await storage.close(log);
      } catch {
        // Best-effort release during teardown.
      }
    }
  };

  const dispatch = async (requestJson) => {
    const payload = enc.encode(requestJson);
    const ptr = exportsRef.blood_alloc(payload.length, 16) >>> 0;
    viewBytes(ptr, payload.length).set(payload);
    try {
      return await WebAssembly.promising(exportsRef.bloody_dispatch)(ptr, payload.length);
    } finally {
      if (ptr !== 0 && payload.length > 0 && typeof exportsRef.blood_free === "function") {
        exportsRef.blood_free(ptr, payload.length, 16);
      }
      await cleanup();
    }
  };

  const probe = async () => {
    const length = await WebAssembly.promising(exportsRef.bloody_probe)();
    return { length, mem: exportsRef.memory.buffer.byteLength };
  };

  return { dispatch, probe };
}

/**
 * Builds a Web-standard `Request -> Response` handler backed by the `bloody.workers.wasm` JSPI bridge.
 *
 * @param {object} options
 * @param {WebAssembly.Module | ArrayBuffer | ArrayBufferView | Promise<WebAssembly.Module | ArrayBuffer | ArrayBufferView>} options.wasmModule
 * @param {{ open(log: string): Promise<{ status: number, entries: string[] }>, append(log: string, at: number, entry: string): Promise<number>, close(log: string): Promise<void> }} [options.storage]
 * @param {typeof fetch} [options.fetchImpl]
 */
export function createHostHandler({ wasmModule, storage, fetchImpl } = {}) {
  return async function handle(request) {
    const url = new URL(request.url);

    if (url.pathname === "/jspi") {
      return Response.json({
        suspending: typeof WebAssembly.Suspending,
        promising: typeof WebAssembly.promising,
      });
    }

    if (!hasJspi()) {
      return Response.json(
        { error: "runtime does not expose WebAssembly.Suspending and WebAssembly.promising (JSPI)" },
        { status: 501 }
      );
    }

    if (url.pathname === "/probe") {
      const host = await createHostInstance({ wasmModule, storage, fetchImpl, onEmit: () => {} });
      const result = await host.probe();
      return Response.json(result, { status: result.length > 0 ? 200 : 500 });
    }

    const body = request.method === "GET" || request.method === "HEAD" ? "" : await request.text();
    const requestJson = buildRequestPayload(request, body);

    if (url.pathname.endsWith("/stream")) {
      const { readable, writable } = new TransformStream();
      const writer = writable.getWriter();
      const host = await createHostInstance({
        wasmModule,
        storage,
        fetchImpl,
        onEmit: (chunk) => {
          writer.write(enc.encode(`data: ${chunk}\n\n`));
        },
      });
      host.dispatch(requestJson).catch(() => {}).finally(() => writer.close());
      return new Response(readable, {
        headers: {
          "content-type": "text/event-stream",
          "cache-control": "no-cache",
        },
      });
    }

    let emitted = "";
    const host = await createHostInstance({
      wasmModule,
      storage,
      fetchImpl,
      onEmit: (chunk) => {
        emitted += chunk;
      },
    });
    const status = await host.dispatch(requestJson);
    if (emitted.length === 0) {
      return Response.json({ error: "empty host response" }, { status: status || 500 });
    }
    return buildHttpResponse(emitted);
  };
}
