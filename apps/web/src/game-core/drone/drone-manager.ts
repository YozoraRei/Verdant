import { DroneController } from "./drone-controller.ts";
import type { Position } from "./drone-state.ts";
import type { FarmBounds } from "../farm/farm-bounds.ts";

/** Maximum total fleet size, including the root drone. */
export const MAX_DRONES = 16;

export type DroneTask = Readonly<{
  functionName: string;
  functionPayload: string;
  source: string;
  args: readonly unknown[];
  globals: Readonly<Record<string, unknown>>;
  modules: Readonly<Record<string, string>>;
}>;

export type DroneSnapshot = Readonly<{
  id: number;
  position: Position;
  status: "running" | "finished";
}>;

export type ManagedDrone = {
  readonly id: number;
  readonly controller: DroneController;
  readonly task: DroneTask;
  readonly completion: Promise<unknown>;
  status: "running" | "finished";
  result: unknown;
  error: string | null;
  resolve: (value: unknown) => void;
};

/**
 * Owns logical Drone identities and their independent controllers. The farm is deliberately
 * not owned here: every Drone acts on the same FarmState through Game Core.
 */
export class DroneManager {
  readonly #bounds: FarmBounds;
  #maxDrones: number;
  readonly #records = new Map<number, ManagedDrone>();
  #activeChildren = 0;
  #nextId = 1;

  constructor(root: DroneController, maxDrones = MAX_DRONES) {
    if (!Number.isInteger(maxDrones) || maxDrones < 1) {
      throw new RangeError("The maximum number of drones must be a positive integer.");
    }
    this.#bounds = root.bounds;
    this.#maxDrones = maxDrones;
    let resolve!: (value: unknown) => void;
    const completion = new Promise<unknown>(done => { resolve = done; });
    this.#records.set(0, {
      id: 0,
      controller: root,
      task: { functionName: "", functionPayload: "", source: "", args: [], globals: {}, modules: {} },
      completion,
      status: "running",
      result: null,
      error: null,
      resolve,
    });
  }

  get maxDrones(): number { return this.#maxDrones; }

  /** Changes the logical fleet cap when switching between legacy and shared-interpreter execution. */
  setMaxDrones(maxDrones: number): void {
    if (!Number.isInteger(maxDrones) || maxDrones < 1) {
      throw new RangeError("The maximum number of drones must be a positive integer.");
    }
    if (maxDrones < this.count) {
      throw new RangeError("Cannot lower the Drone cap below the number of active Drones.");
    }
    this.#maxDrones = maxDrones;
  }

  /** Counts the root plus every currently running child toward the logical fleet cap. */
  get count(): number { return (this.#records.has(0) ? 1 : 0) + this.#activeChildren; }

  activateRoot(): void {
    const root = this.#records.get(0);
    if (root) root.status = "running";
  }

  deactivateRoot(): void {
    const root = this.#records.get(0);
    if (root) root.status = "finished";
  }

  get(id: number): ManagedDrone | undefined { return this.#records.get(id); }

  spawn(task: DroneTask, start: Position): ManagedDrone | null {
    if (this.count >= this.#maxDrones) return null;
    const copiedTask: DroneTask = {
      functionName: task.functionName,
      functionPayload: task.functionPayload,
      source: task.source,
      args: JSON.parse(JSON.stringify(task.args)) as unknown[],
      globals: JSON.parse(JSON.stringify(task.globals)) as Record<string, unknown>,
      modules: { ...task.modules },
    };
    const controller = new DroneController(this.#bounds, [start[0], start[1]]);
    let resolve!: (value: unknown) => void;
    const completion = new Promise<unknown>(done => { resolve = done; });
    const record: ManagedDrone = {
      id: this.#nextId++,
      controller,
      task: copiedTask,
      completion,
      status: "running",
      result: null,
      error: null,
      resolve,
    };
    this.#records.set(record.id, record);
    this.#activeChildren += 1;
    return record;
  }

  hasFinished(id: number): boolean { return this.#require(id).status === "finished"; }
  waitFor(id: number): Promise<unknown> { return this.#require(id).completion; }

  complete(id: number, result: unknown, error: string | null = null): void {
    const record = this.#require(id);
    if (record.status === "finished") return;
    record.status = "finished";
    record.result = result;
    record.error = error;
    this.#activeChildren = Math.max(0, this.#activeChildren - 1);
    record.resolve(result);
  }

  snapshots(): readonly DroneSnapshot[] {
    // Keep the original Drone in the scene after its script finishes. Its
    // final position remains useful context while spawned Drones keep running.
    return [...this.#records.values()]
      .filter(record => record.id === 0 || record.status === "running")
      .map(record => ({ id: record.id, position: record.controller.position, status: record.status }));
  }

  activeChildren(): readonly ManagedDrone[] {
    return [...this.#records.values()].filter(record => record.id !== 0 && record.status === "running");
  }

  /** Discard finished handles once the root program and all children have terminated. */
  pruneFinished(): void {
    for (const [id, record] of this.#records) {
      if (id !== 0 && record.status === "finished") this.#records.delete(id);
    }
  }

  #require(id: number): ManagedDrone {
    if (!Number.isInteger(id) || id <= 0) throw new RangeError("A valid spawned Drone handle is required.");
    const record = this.#records.get(id);
    if (!record) throw new RangeError(`Drone handle ${id} does not exist.`);
    return record;
  }
}
