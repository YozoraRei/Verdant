import type { Direction } from "../game-core/drone/drone-state.ts";

export type PythonWorkerInbound =
  | Readonly<{ type: "initialize" }>
  | Readonly<{ type: "run"; runId: number; source: string }>;

export type PythonWorkerOutbound =
  | Readonly<{ type: "ready"; interruptBuffer: SharedArrayBuffer }>
  | Readonly<{ type: "initialization-error"; message: string }>
  | Readonly<{ type: "action"; runId: number; action: Readonly<{ type: "move"; direction: Direction }>; control: SharedArrayBuffer }>
  | Readonly<{ type: "stdout"; runId: number; text: string }>
  | Readonly<{ type: "completed"; runId: number }>
  | Readonly<{ type: "stopped"; runId: number }>
  | Readonly<{ type: "error"; runId: number; message: string }>;
