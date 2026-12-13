/**
 * Cooperative scheduler for resumable Drone programs.
 *
 * Programs yield at Game API boundaries. A yielded API request is handled outside the
 * interpreter; while it is pending, the scheduler advances another ready Drone.
 * The shared Pyodide worker feeds this scheduler through PythonContinuationProgram adapters.
 * API and spawn operations are dispatched to Game Core asynchronously; each scheduler turn
 * yields to the Worker event loop so cancellation and other Drone continuations can progress.
 */

export type CooperativeTaskState =
  | "ready"
  | "running"
  | "waiting-for-api"
  | "waiting-for-drone"
  | "completed"
  | "cancelled"
  | "failed";

export type CooperativeInstruction =
  | Readonly<{ type: "checkpoint" }>
  | Readonly<{ type: "api"; name: string; args: readonly unknown[] }>
  | Readonly<{ type: "spawn"; program: CooperativeProgram }>
  | Readonly<{ type: "wait-for"; droneId: number }>;

export type CooperativeProgram = Generator<CooperativeInstruction, unknown, unknown>;

export type CooperativeTaskSnapshot = Readonly<{
  id: number;
  parentId: number | null;
  state: CooperativeTaskState;
  result: unknown;
  error: string | null;
}>;

export type CooperativeApiExecutor = (
  droneId: number,
  name: string,
  args: readonly unknown[],
  signal: AbortSignal,
) => Promise<unknown>;

export type CooperativeSpawnExecutor = (
  parentDroneId: number,
  signal: AbortSignal,
) => Promise<number | null>;

export type CooperativeTaskObserver = (
  droneId: number,
  state: CooperativeTaskState,
  result: unknown,
  error: string | null,
) => void;

type ApiQueueItem =
  | Readonly<{ kind: "api"; task: TaskRecord; name: string; args: readonly unknown[] }>
  | Readonly<{ kind: "spawn"; task: TaskRecord; program: CooperativeProgram }>
  | Readonly<{ kind: "wait-for"; task: TaskRecord; droneId: number }>;

type TaskRecord = {
  id: number;
  parentId: number | null;
  program: CooperativeProgram;
  state: CooperativeTaskState;
  result: unknown;
  error: string | null;
  input: unknown;
  throwInput: unknown;
  hasThrowInput: boolean;
  waitingForId: number | null;
  abortController: AbortController;
  resolve: (value: unknown) => void;
  completion: Promise<unknown>;
  children: Set<number>;
};

const TERMINAL_STATES = new Set<CooperativeTaskState>(["completed", "cancelled", "failed"]);

// Bound each Worker turn so Python continuations stay responsive without scheduling
// one zero-delay timer for every single checkpoint.
const MAX_STEPS_PER_TURN = 32;

/**
 * Runs resumable Drone programs in deterministic round-robin order.
 *
 * The maximum includes the root Drone. A task yields one instruction at a time;
 * API work is asynchronous and never blocks the scheduler's ready queue.
 */
export class CooperativeDroneScheduler {
  readonly #maxDrones: number;
  readonly #executeApi: CooperativeApiExecutor;
  readonly #executeSpawn: CooperativeSpawnExecutor | null;
  readonly #onTaskRun: ((droneId: number) => void) | null;
  readonly #onTaskFinish: CooperativeTaskObserver | null;
  readonly #tasks = new Map<number, TaskRecord>();
  readonly #ready: number[] = [];
  readonly #waiters = new Map<number, Set<number>>();
  readonly #apiQueue: ApiQueueItem[] = [];
  #apiInFlight = false;
  #nextId = 1;
  #pumping = false;
  #pumpTimer: ReturnType<typeof setTimeout> | null = null;
  #cancelled = false;
  #settleRun: (() => void) | null = null;
  #runPromise: Promise<void> | null = null;

  constructor(
    executeApi: CooperativeApiExecutor,
    maxDrones = 8,
    executeSpawn: CooperativeSpawnExecutor | null = null,
    onTaskRun: ((droneId: number) => void) | null = null,
    onTaskFinish: CooperativeTaskObserver | null = null,
  ) {
    if (!Number.isInteger(maxDrones) || maxDrones < 1) {
      throw new RangeError("The maximum number of Drones must be a positive integer.");
    }
    this.#executeApi = executeApi;
    this.#maxDrones = maxDrones;
    this.#executeSpawn = executeSpawn;
    this.#onTaskRun = onTaskRun;
    this.#onTaskFinish = onTaskFinish;
  }

  get maxDrones(): number {
    return this.#maxDrones;
  }

  get count(): number {
    return (this.#tasks.has(0) ? 1 : 0)
      + [...this.#tasks.values()].filter(task => task.id !== 0 && !TERMINAL_STATES.has(task.state)).length;
  }

  spawnRoot(program: CooperativeProgram): number {
    if (this.#cancelled) throw new Error("The scheduler has been cancelled.");
    if (this.#runPromise) throw new Error("The scheduler has already started.");
    if (this.#tasks.has(0)) throw new Error("The root Drone has already been created.");
    this.#createTask(0, null, program);
    this.#schedulePump();
    return 0;
  }

  spawn(program: CooperativeProgram, parentId = 0): number | null {
    if (this.#cancelled || this.count >= this.#maxDrones) return null;
    const parent = this.#tasks.get(parentId);
    if (!parent || TERMINAL_STATES.has(parent.state)) {
      throw new RangeError(`Parent Drone ${parentId} is not active.`);
    }
    const id = this.#nextId++;
    this.#createTask(id, parentId, program);
    this.#tasks.get(parentId)?.children.add(id);
    this.#schedulePump();
    return id;
  }

  hasFinished(id: number): boolean {
    return TERMINAL_STATES.has(this.#require(id).state);
  }

  /** Resolves with the target task's result when it reaches a terminal state. */
  waitFor(id: number): Promise<unknown> {
    return this.#require(id).completion;
  }

  /**
   * Cancels one task and its descendants. A pending API operation receives the task's
   * AbortSignal; siblings and ancestors continue running.
   */
  cancelTask(id: number, reason = "Drone task cancelled."): void {
    const task = this.#require(id);
    this.#cancelTree(task, reason);
    this.#schedulePump();
    this.#settleIfComplete();
  }

  /** Starts pumping ready tasks and resolves when every spawned task is terminal. */
  run(): Promise<void> {
    if (!this.#tasks.has(0)) throw new Error("Create the root Drone before starting the scheduler.");
    if (this.#runPromise) return this.#runPromise;
    this.#runPromise = new Promise<void>(resolve => { this.#settleRun = resolve; });
    this.#schedulePump();
    this.#settleIfComplete();
    return this.#runPromise;
  }

  cancel(reason = "Program stopped."): void {
    if (this.#cancelled) return;
    this.#cancelled = true;
    for (const task of this.#tasks.values()) {
      if (!TERMINAL_STATES.has(task.state)) this.#cancelTree(task, reason);
    }
    if (this.#pumpTimer !== null) clearTimeout(this.#pumpTimer);
    this.#pumpTimer = null;
    this.#ready.length = 0;
    for (const request of this.#apiQueue) {
      if (request.kind === "spawn") this.#closeProgram(request.program);
    }
    this.#apiQueue.length = 0;
    this.#waiters.clear();
    this.#settleIfComplete();
  }

  snapshots(): readonly CooperativeTaskSnapshot[] {
    return [...this.#tasks.values()].map(({ id, parentId, state, result, error }) => ({
      id, parentId, state, result, error,
    }));
  }

  #createTask(id: number, parentId: number | null, program: CooperativeProgram): void {
    if (this.#tasks.has(id)) throw new RangeError("Drone task ID " + id + " already exists.");
    let resolve!: (value: unknown) => void;
    const completion = new Promise<unknown>(done => { resolve = done; });
    this.#tasks.set(id, {
      id, parentId, program, state: "ready", result: null, error: null,
      input: undefined, throwInput: undefined, hasThrowInput: false, waitingForId: null, abortController: new AbortController(),
      resolve, completion, children: new Set<number>(),
    });
    this.#ready.push(id);
  }

  #closeProgram(program: CooperativeProgram): void {
    try { program.return?.(undefined); } catch { /* Closing an unstarted Python generator is best-effort. */ }
  }

  #createChildTask(parentId: number, program: CooperativeProgram): number | null {
    if (this.#cancelled || this.count >= this.#maxDrones) return null;
    const id = this.#nextId++;
    this.#createTask(id, parentId, program);
    this.#tasks.get(parentId)?.children.add(id);
    return id;
  }

  #pumpApiQueue(): void {
    if (this.#apiInFlight || this.#cancelled) return;
    let request = this.#apiQueue.shift();
    while (request && (TERMINAL_STATES.has(request.task.state) || request.task.abortController.signal.aborted)) {
      if (request.kind === "spawn") this.#closeProgram(request.program);
      request = this.#apiQueue.shift();
    }
    if (!request) return;

    const currentRequest = request;
    this.#apiInFlight = true;
    const signal = currentRequest.task.abortController.signal;
    let operation: Promise<unknown>;
    if (currentRequest.kind === "api") {
      operation = this.#executeApi(
        currentRequest.task.id, currentRequest.name, currentRequest.args, signal,
      );
    } else if (currentRequest.kind === "wait-for") {
      operation = this.#executeApi(currentRequest.task.id, "wait_for", [currentRequest.droneId], signal);
    } else if (this.#executeSpawn) {
      const spawnRequest = currentRequest;
      operation = this.#executeSpawn(spawnRequest.task.id, signal).then(id => {
        if (id === null) {
          this.#closeProgram(spawnRequest.program);
          return null;
        }
        if (signal.aborted || this.#cancelled || TERMINAL_STATES.has(spawnRequest.task.state) || this.count >= this.#maxDrones) {
          this.#closeProgram(spawnRequest.program);
          this.#onTaskFinish?.(id, "cancelled", undefined, "Parent Drone was cancelled or the fleet is full.");
          return null;
        }
        if (this.#tasks.has(id)) {
          this.#closeProgram(spawnRequest.program);
          throw new RangeError("Drone task ID " + id + " already exists.");
        }
        this.#createTask(id, spawnRequest.task.id, spawnRequest.program);
        spawnRequest.task.children.add(id);
        this.#nextId = Math.max(this.#nextId, id + 1);
        return id;
      });
    } else {
      operation = Promise.resolve(this.#createChildTask(currentRequest.task.id, currentRequest.program));
    }

    void Promise.resolve(operation)
      .then(value => {
        if (currentRequest.kind === "wait-for") this.#beginWait(currentRequest.task, currentRequest.droneId);
        else this.#resume(currentRequest.task, value, false, undefined);
      })
      .catch(cause => {
        if (currentRequest.kind === "spawn") this.#closeProgram(currentRequest.program);
        this.#resume(currentRequest.task, undefined, true, cause);
      })
      .finally(() => {
        this.#apiInFlight = false;
        this.#pumpApiQueue();
        this.#settleIfComplete();
      });
  }

  #schedulePump(): void {
    if (this.#cancelled || this.#pumping || this.#pumpTimer !== null || this.#ready.length === 0) return;
    this.#pumpTimer = setTimeout(() => {
      this.#pumpTimer = null;
      this.#pump();
    }, 0);
  }

  #pump(): void {
    if (this.#pumping || this.#cancelled) return;
    this.#pumping = true;
    try {
      let steps = 0;
      while (this.#ready.length > 0 && steps < MAX_STEPS_PER_TURN) {
        const id = this.#ready.shift()!;
        const task = this.#tasks.get(id);
        if (!task || task.state !== "ready") continue;
        this.#advance(task);
        steps += 1;
      }
    } finally {
      this.#pumping = false;
      this.#settleIfComplete();
      this.#schedulePump();
    }
  }

  #advance(task: TaskRecord): void {
    task.state = "running";
    this.#onTaskRun?.(task.id);
    let step: IteratorResult<CooperativeInstruction, unknown>;
    try {
      step = task.hasThrowInput
        ? task.program.throw(task.throwInput)
        : task.program.next(task.input);
      task.input = undefined;
      task.throwInput = undefined;
      task.hasThrowInput = false;
    } catch (cause) {
      this.#finish(task, "failed", null, cause instanceof Error ? cause.message : String(cause));
      return;
    }

    if (step.done) {
      this.#finish(task, "completed", step.value, null);
      return;
    }

    const instruction = step.value;
    if (instruction.type === "checkpoint") {
      task.state = "ready";
      this.#ready.push(task.id);
      return;
    }

    if (instruction.type === "api") {
      task.state = "waiting-for-api";
      this.#apiQueue.push({ kind: "api", task, name: instruction.name, args: instruction.args });
      this.#pumpApiQueue();
      return;
    }

    if (instruction.type === "spawn") {
      if (this.#cancelled || this.count >= this.#maxDrones) {
        this.#closeProgram(instruction.program);
        this.#resume(task, null, false, undefined);
      } else if (this.#executeSpawn) {
        task.state = "waiting-for-api";
        this.#apiQueue.push({ kind: "spawn", task, program: instruction.program });
        this.#pumpApiQueue();
      } else {
        const childId = this.#createChildTask(task.id, instruction.program);
        if (childId === null) this.#closeProgram(instruction.program);
        this.#resume(task, childId, false, undefined);
      }
      return;
    }

    task.state = "waiting-for-api";
    this.#apiQueue.push({ kind: "wait-for", task, droneId: instruction.droneId });
    this.#pumpApiQueue();
  }

  #beginWait(task: TaskRecord, targetId: number): void {
    if (TERMINAL_STATES.has(task.state) || this.#cancelled) return;
    let target: TaskRecord;
    try { target = this.#require(targetId); }
    catch (cause) {
      this.#resume(task, undefined, true, cause);
      return;
    }
    if (TERMINAL_STATES.has(target.state)) {
      if (target.state === "failed" || target.state === "cancelled") {
        this.#resume(task, undefined, true, new Error(target.error ?? "Drone did not complete successfully."));
      } else {
        this.#resume(task, target.result, false, undefined);
      }
      return;
    }
    if (this.#wouldCreateWaitCycle(task.id, target.id)) {
      const reason = "Drone wait would create a dependency cycle.";
      if (target.id !== task.id) this.#cancelTask(target, reason);
      this.#resume(task, undefined, true, new Error(reason));
      return;
    }
    task.state = "waiting-for-drone";
    task.waitingForId = target.id;
    let waiting = this.#waiters.get(target.id);
    if (!waiting) {
      waiting = new Set<number>();
      this.#waiters.set(target.id, waiting);
    }
    waiting.add(task.id);
  }

  #resume(task: TaskRecord, input: unknown, hasError: boolean, thrown: unknown): void {
    if (this.#cancelled || TERMINAL_STATES.has(task.state)) return;
    task.input = input;
    task.throwInput = thrown;
    task.hasThrowInput = hasError;
    task.waitingForId = null;
    task.state = "ready";
    this.#ready.push(task.id);
    this.#schedulePump();
  }

  #finish(task: TaskRecord, state: "completed" | "failed", result: unknown, error: string | null): void {
    task.state = state;
    task.result = result;
    task.error = error;
    this.#onTaskFinish?.(task.id, state, result, error);
    if (state === "completed") task.resolve(result);
    else task.resolve(undefined);
    const waiting = this.#waiters.get(task.id);
    if (waiting) {
      this.#waiters.delete(task.id);
      for (const waiterId of waiting) {
        const waiter = this.#tasks.get(waiterId);
        if (!waiter || waiter.state !== "waiting-for-drone") continue;
        if (state === "failed") this.#resume(waiter, undefined, true, new Error(error ?? "Drone failed."));
        else this.#resume(waiter, result, false, undefined);
      }
    }
  }

  #cancelTree(task: TaskRecord, reason: string): void {
    if (TERMINAL_STATES.has(task.state)) return;
    for (const childId of task.children) {
      const child = this.#tasks.get(childId);
      if (child) this.#cancelTree(child, reason);
    }
    this.#cancelTask(task, reason);
  }

  /** Cancel one task without taking ownership of its independently scheduled children. */
  #cancelTask(task: TaskRecord, reason: string): void {
    if (TERMINAL_STATES.has(task.state)) return;
    task.state = "cancelled";
    task.error = reason;
    this.#onTaskFinish?.(task.id, "cancelled", undefined, reason);
    task.abortController.abort(reason);
    if (task.waitingForId !== null) {
      const targetWaiters = this.#waiters.get(task.waitingForId);
      targetWaiters?.delete(task.id);
      if (targetWaiters?.size === 0) this.#waiters.delete(task.waitingForId);
      task.waitingForId = null;
    }
    try { task.program.return?.(undefined); } catch { /* Cancellation is best-effort. */ }
    task.resolve(undefined);

    const waiting = this.#waiters.get(task.id);
    if (waiting) {
      this.#waiters.delete(task.id);
      for (const waiterId of waiting) {
        const waiter = this.#tasks.get(waiterId);
        if (!waiter || waiter.state !== "waiting-for-drone") continue;
        this.#resume(waiter, undefined, true, new Error(reason));
      }
    }
    this.#pumpApiQueue();
    this.#schedulePump();
  }

  #wouldCreateWaitCycle(waiterId: number, targetId: number): boolean {
    let current: number | null = targetId;
    const visited = new Set<number>();
    while (current !== null && !visited.has(current)) {
      if (current === waiterId) return true;
      visited.add(current);
      current = this.#tasks.get(current)?.waitingForId ?? null;
    }
    return false;
  }

  #require(id: number): TaskRecord {
    if (!Number.isInteger(id) || id < 0) throw new RangeError("A valid Drone handle is required.");
    const task = this.#tasks.get(id);
    if (!task) throw new RangeError(`Drone handle ${id} does not exist.`);
    return task;
  }

  #settleIfComplete(): void {
    if (!this.#settleRun) return;
    if (this.#apiInFlight || this.#apiQueue.length > 0) return;
    if ([...this.#tasks.values()].some(task => !TERMINAL_STATES.has(task.state))) return;
    const resolve = this.#settleRun;
    this.#settleRun = null;
    resolve();
  }
}
