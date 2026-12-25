import { createHostHandler } from "./_host.mjs";

/**
 * Creates a `(request) => Promise<Response>` handler for Vercel Edge Functions and Serverless Functions.
 *
 * @param {object} options
 * @param {WebAssembly.Module | ArrayBuffer | ArrayBufferView | Promise<WebAssembly.Module | ArrayBuffer | ArrayBufferView>} options.wasmModule
 * @param {{ open(log: string): Promise<{ status: number, entries: string[] }>, append(log: string, at: number, entry: string): Promise<number>, close(log: string): Promise<void> }} [options.storage]
 * @param {typeof fetch} [options.fetchImpl]
 */
export function createVercelHandler({ wasmModule, storage, fetchImpl } = {}) {
  const handle = createHostHandler({ wasmModule, storage, fetchImpl });
  return async function vercelHandler(request) {
    return handle(request);
  };
}
