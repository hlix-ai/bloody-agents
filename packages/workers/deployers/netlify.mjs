import { createHostHandler } from "./_host.mjs";

/**
 * Creates a `(request, context) => Promise<Response>` handler for Netlify Edge Functions.
 *
 * @param {object} options
 * @param {WebAssembly.Module | ArrayBuffer | ArrayBufferView | Promise<WebAssembly.Module | ArrayBuffer | ArrayBufferView>} options.wasmModule
 * @param {{ open(log: string): Promise<{ status: number, entries: string[] }>, append(log: string, at: number, entry: string): Promise<number>, close(log: string): Promise<void> }} [options.storage]
 * @param {typeof fetch} [options.fetchImpl]
 */
export function createNetlifyHandler({ wasmModule, storage, fetchImpl } = {}) {
  const handle = createHostHandler({ wasmModule, storage, fetchImpl });
  return async function netlifyHandler(request, _context) {
    return handle(request);
  };
}
