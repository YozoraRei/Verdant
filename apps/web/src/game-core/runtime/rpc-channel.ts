import type { GameApiResponse } from "../api/api-types.ts";

/**
 * Blocking reply channel between the main thread (Game Core) and the Python worker.
 * Layout: Int32[0] = status, Int32[1] = payload byte length, payload bytes from offset 8.
 * The worker blocks on Atomics.wait(status); the main thread writes the payload, then the
 * status, then notifies, so the worker never reads a half-written reply.
 */
export const RPC_PENDING = 0;
export const RPC_RESPONSE = 1;
export const RPC_STOPPED = -1;

const HEADER_BYTES = 8;
export const RPC_PAYLOAD_CAPACITY = 64 * 1024;

export function createRpcBuffer(): SharedArrayBuffer {
  return new SharedArrayBuffer(HEADER_BYTES + RPC_PAYLOAD_CAPACITY);
}

export function writeRpcResponse(buffer: SharedArrayBuffer, response: GameApiResponse): void {
  const header = new Int32Array(buffer, 0, 2);
  let json = JSON.stringify(response);
  let bytes = new TextEncoder().encode(json);
  if (bytes.byteLength > RPC_PAYLOAD_CAPACITY) {
    // Only error messages can be long; keep the reply valid JSON by shortening the message.
    const message = response.ok ? "Game API reply was too large." : response.error.message.slice(0, 500);
    json = JSON.stringify({ ok: false, error: { code: response.ok ? "internal" : response.error.code, message } });
    bytes = new TextEncoder().encode(json);
  }
  new Uint8Array(buffer, HEADER_BYTES, bytes.byteLength).set(bytes);
  Atomics.store(header, 1, bytes.byteLength);
  Atomics.store(header, 0, RPC_RESPONSE);
  Atomics.notify(header, 0);
}

export function signalRpcStopped(buffer: SharedArrayBuffer): void {
  const header = new Int32Array(buffer, 0, 2);
  Atomics.store(header, 1, 0);
  Atomics.store(header, 0, RPC_STOPPED);
  Atomics.notify(header, 0);
}

export type RpcWaitResult =
  | Readonly<{ kind: "response"; response: GameApiResponse }>
  | Readonly<{ kind: "stopped" }>
  | Readonly<{ kind: "timeout" }>;

/** Worker side: blocks the calling thread until the main thread answers. */
export function waitForRpcResponse(buffer: SharedArrayBuffer, timeoutMs: number): RpcWaitResult {
  const header = new Int32Array(buffer, 0, 2);
  const waited = Atomics.wait(header, 0, RPC_PENDING, timeoutMs);
  if (waited === "timed-out") return { kind: "timeout" };
  const status = Atomics.load(header, 0);
  if (status === RPC_STOPPED) return { kind: "stopped" };
  if (status !== RPC_RESPONSE) return { kind: "timeout" };
  const length = Atomics.load(header, 1);
  // TextDecoder rejects views over shared memory, so copy into a private buffer first.
  const copy = new Uint8Array(length);
  copy.set(new Uint8Array(buffer, HEADER_BYTES, length));
  return { kind: "response", response: JSON.parse(new TextDecoder().decode(copy)) as GameApiResponse };
}

/** Non-blocking peek used by tests and the controller. */
export function peekRpcStatus(buffer: SharedArrayBuffer): number {
  return Atomics.load(new Int32Array(buffer, 0, 2), 0);
}
