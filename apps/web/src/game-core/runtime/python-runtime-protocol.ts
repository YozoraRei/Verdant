import type { GameApiResponse, PythonApiManifest } from "../api/api-types.ts";

export type PythonWorkerInbound =
  | Readonly<{ type: "initialize" }>
  | Readonly<{ type: "run"; runId: number; source: string; modules?: Readonly<Record<string, string>>; manifest: PythonApiManifest; stepControl: SharedArrayBuffer | null; cooperative?: boolean; droneId?: number; entryFunction?: string; entryCodeJson?: string; entryArgsJson?: string; entryGlobalsJson?: string }>
  | Readonly<{ type: "cooperative-response"; runId: number; requestId: number; response: GameApiResponse }>
  | Readonly<{ type: "cooperative-stop"; runId: number; reason?: string }>;

export type PythonWorkerOutbound =
  | Readonly<{ type: "ready"; interruptBuffer: SharedArrayBuffer; workerCrossOriginIsolated?: boolean }>
  | Readonly<{ type: "initialization-error"; message: string }>
  | Readonly<{ type: "initialization-progress"; progress: number; stage: string }>
  /** A Game API call. The worker blocks on `control` until the main thread answers (see rpc-channel.ts). */
  | Readonly<{ type: "call"; runId: number; droneId?: number; name: string; args: readonly unknown[]; control: SharedArrayBuffer }>
  | Readonly<{ type: "cooperative-call"; runId: number; requestId: number; droneId: number; name: string; args: readonly unknown[] }>
  | Readonly<{ type: "cooperative-spawn"; runId: number; requestId: number; parentDroneId: number }>
  | Readonly<{ type: "cooperative-task-finished"; runId: number; droneId: number; state: "completed" | "cancelled" | "failed"; error: string | null }>
  | Readonly<{ type: "stdout"; runId: number; droneId?: number; text: string }>
  | Readonly<{ type: "step-paused"; runId: number; droneId?: number }>
  | Readonly<{ type: "completed"; runId: number; droneId?: number; resultJson?: string }>
  | Readonly<{ type: "stopped"; runId: number; droneId?: number }>
  | Readonly<{ type: "error"; runId: number; droneId?: number; message: string; line: number | null }>;
