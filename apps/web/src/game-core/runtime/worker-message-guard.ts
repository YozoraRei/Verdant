import type { PythonWorkerOutbound } from "./python-runtime-protocol.ts";

/** The main thread treats the Worker as untrusted: anything not matching the protocol exactly enough is dropped. */
const MAX_TEXT = 20_000;
const MAX_PAYLOAD = 2_000_000;
const int = (value: unknown) => Number.isSafeInteger(value) && (value as number) >= 0;
const text = (value: unknown, max = MAX_TEXT) => typeof value === "string" && value.length <= max;
const args = (value: unknown) => Array.isArray(value) && value.length <= 16
  && value.every(item => item === null || typeof item === "boolean" || typeof item === "number" || text(item, MAX_PAYLOAD));
const shared = (value: unknown) => typeof SharedArrayBuffer !== "undefined" && value instanceof SharedArrayBuffer;

export function isWorkerMessage(value: unknown): value is PythonWorkerOutbound {
  if (typeof value !== "object" || value === null) return false;
  const m = value as Record<string, unknown>;
  const run = () => int(m.runId) && (m.droneId === undefined || int(m.droneId));
  switch (m.type) {
    case "ready": return shared(m.interruptBuffer);
    case "initialization-error": return text(m.message, MAX_PAYLOAD);
    case "initialization-progress": return typeof m.progress === "number" && text(m.stage);
    case "call": return run() && text(m.name, 64) && args(m.args) && shared(m.control);
    case "cooperative-call": return run() && int(m.requestId) && text(m.name, 64) && args(m.args);
    case "cooperative-spawn": return int(m.runId) && int(m.requestId) && int(m.parentDroneId);
    case "cooperative-task-finished": return run() && ["completed", "cancelled", "failed"].includes(m.state as string)
      && (m.error === null || m.error === undefined || text(m.error, MAX_PAYLOAD));
    case "stdout": return run() && text(m.text);
    case "step-paused": case "stopped": return run();
    case "completed": return run() && (m.resultJson === undefined || text(m.resultJson, MAX_PAYLOAD));
    case "error": return run() && text(m.message, MAX_PAYLOAD) && (m.line === null || m.line === undefined || typeof m.line === "number");
    default: return false;
  }
}
