import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DroneController } from "../drone/drone-controller.ts";
import type { Position } from "../drone/drone-state.ts";
import type { FarmBounds } from "../farm/farm-bounds.ts";
import { ExecutionController, type DroneAnimator, type ExecutionState } from "./execution-controller.ts";

const BOUNDS_5: FarmBounds = { width: 5, height: 5 };
const tick = () => new Promise<void>(resolve => setImmediate(resolve));

class InstantAnimator implements DroneAnimator {
  calls: Array<{ target: Position; wrapped: boolean }> = [];
  moveTo(target: Position, _durationMs: number, _signal: AbortSignal, options?: { wrapped?: boolean }): Promise<void> {
    this.calls.push({ target, wrapped: options?.wrapped ?? false });
    return Promise.resolve();
  }
}

class ManualAnimator implements DroneAnimator {
  calls: Array<{ target: Position; wrapped: boolean }> = [];
  aborted: boolean[] = [];
  #finishCurrent: (() => void) | null = null;
  moveTo(target: Position, _durationMs: number, signal: AbortSignal, options?: { wrapped?: boolean }): Promise<void> {
    this.calls.push({ target, wrapped: options?.wrapped ?? false });
    if (options?.wrapped) return Promise.resolve();
    return new Promise(resolve => {
      const done = () => {
        signal.removeEventListener("abort", done);
        this.#finishCurrent = null;
        this.aborted.push(signal.aborted);
        resolve();
      };
      this.#finishCurrent = done;
      signal.addEventListener("abort", done);
    });
  }
  finish() { this.#finishCurrent?.(); }
  get pending() { return this.#finishCurrent !== null; }
}

function setup(animator: DroneAnimator, start: Position = [0, 0]) {
  const drone = new DroneController(BOUNDS_5, start);
  const controller = new ExecutionController({ drone, animator, moveDurationMs: 400 });
  const states: ExecutionState[] = [];
  controller.subscribe(() => {
    const { state } = controller.getSnapshot();
    if (states[states.length - 1] !== state) states.push(state);
  });
  return { drone, controller, states };
}

describe("ExecutionController", () => {
  it("starts idle at [0, 0]", () => {
    const { controller } = setup(new InstantAnimator());
    assert.equal(controller.getSnapshot().state, "idle");
    assert.deepEqual(controller.getSnapshot().position, [0, 0]);
  });

  it("executes commands sequentially", async () => {
    const animator = new InstantAnimator();
    const { controller, drone, states } = setup(animator);
    const outcome = await controller.run(`move("up")\nmove("up")\nmove("right")\nmove("down")\nmove("left")`);
    assert.equal(outcome, "completed");
    assert.deepEqual(animator.calls.map(call => call.target), [[0, 1], [0, 2], [1, 2], [1, 1], [0, 1]]);
    assert.deepEqual(drone.position, [0, 1]);
    assert.deepEqual(states, ["running", "completed"]);
  });

  it("continues executing after crossing each farm edge", async () => {
    const animator = new InstantAnimator();
    const { controller, drone, states } = setup(animator);
    const program = `${'move("right")\n'.repeat(5)}move("up")`;
    assert.equal(await controller.run(program), "completed");
    assert.deepEqual(animator.calls, [
      { target: [1, 0], wrapped: false },
      { target: [2, 0], wrapped: false },
      { target: [3, 0], wrapped: false },
      { target: [4, 0], wrapped: false },
      { target: [0, 0], wrapped: true },
      { target: [0, 1], wrapped: false },
    ]);
    assert.deepEqual(drone.position, [0, 1]);
    assert.deepEqual(states, ["running", "completed"]);
    assert.match(controller.getSnapshot().message ?? "", /Program finished/);
  });

  it("does not animate a wrapped move across the center of the farm", async () => {
    const animator = new ManualAnimator();
    const { controller, drone } = setup(animator, [0, 1]);
    const run = controller.run(`move("left")\nmove("up")`);
    await tick();
    assert.deepEqual(animator.calls, [{ target: [4, 1], wrapped: true }]);
    assert.equal(animator.pending, false, "wrap should complete immediately without a cross-farm animation");
    await tick();
    assert.deepEqual(animator.calls, [
      { target: [4, 1], wrapped: true },
      { target: [4, 2], wrapped: false },
    ]);
    assert.equal(animator.pending, true);
    animator.finish();
    assert.equal(await run, "completed");
    assert.deepEqual(drone.position, [4, 2]);
  });

  it("waits for each ordinary animation before the next command", async () => {
    const animator = new ManualAnimator();
    const { controller } = setup(animator);
    const run = controller.run(`move("up")\nmove("right")`);
    await tick();
    assert.deepEqual(animator.calls, [{ target: [0, 1], wrapped: false }]);
    animator.finish();
    await tick();
    assert.deepEqual(animator.calls, [
      { target: [0, 1], wrapped: false },
      { target: [1, 1], wrapped: false },
    ]);
    animator.finish();
    assert.equal(await run, "completed");
  });

  it("rejects invalid programs before any movement", async () => {
    const animator = new InstantAnimator();
    const { controller, drone } = setup(animator);
    assert.equal(await controller.run(`move("up")\nmove("forward")`), "invalid");
    assert.deepEqual(animator.calls, []);
    assert.deepEqual(drone.position, [0, 0]);
    assert.equal(controller.getSnapshot().state, "error");
    assert.match(controller.getSnapshot().message ?? "", /Line 2/);
    assert.equal(controller.getSnapshot().errors.length, 1);
  });

  it("refuses to start a second run while running", async () => {
    const animator = new ManualAnimator();
    const { controller, drone } = setup(animator);
    const first = controller.run(`move("up")`);
    await tick();
    assert.equal(controller.isBusy, true);
    assert.equal(await controller.run(`move("right")`), "busy");
    assert.deepEqual(drone.position, [0, 1]);
    animator.finish();
    assert.equal(await first, "completed");
    assert.equal(controller.isBusy, false);
  });

  it("keeps the drone position between runs", async () => {
    const { controller, drone } = setup(new InstantAnimator());
    await controller.run(`move("up")\nmove("right")`);
    await controller.run(`move("up")`);
    assert.deepEqual(drone.position, [1, 2]);
  });

  it("stops during a movement without resetting the position", async () => {
    const animator = new ManualAnimator();
    const { controller, drone, states } = setup(animator);
    const run = controller.run(`move("up")\nmove("up")\nmove("up")`);
    await tick();
    animator.finish();
    await tick();
    controller.stop();
    assert.equal(await run, "stopped");
    assert.deepEqual(animator.calls.map(call => call.target), [[0, 1], [0, 2]]);
    assert.deepEqual(drone.position, [0, 2]);
    assert.equal(controller.getSnapshot().state, "stopped");
    assert.deepEqual(states, ["running", "stopped"]);
    assert.equal(controller.isBusy, false);
  });

  it("supports moving repeatedly across a one-tile-wide dimension", async () => {
    const drone = new DroneController({ width: 1, height: 2 }, [0, 0]);
    const controller = new ExecutionController({ drone, animator: new InstantAnimator() });
    assert.equal(await controller.run(`move("left")\nmove("right")\nmove("up")\nmove("up")`), "completed");
    assert.deepEqual(drone.position, [0, 0]);
  });

  it("reports an animator failure as an error state and frees the controller", async () => {
    const failing: DroneAnimator = { moveTo: () => Promise.reject(new Error("renderer lost")) };
    const { controller } = setup(failing);
    assert.equal(await controller.run(`move("up")`), "error");
    assert.match(controller.getSnapshot().message ?? "", /renderer lost/);
    assert.equal(controller.isBusy, false);
  });

  it("allows a new run from inside a completion listener", async () => {
    const animator = new InstantAnimator();
    const { controller, drone } = setup(animator);
    let chained: Promise<unknown> | null = null;
    controller.subscribe(() => {
      if (controller.getSnapshot().state === "completed" && chained === null) chained = controller.run(`move("right")`);
    });
    await controller.run(`move("up")`);
    await chained;
    assert.deepEqual(drone.position, [1, 1]);
  });

  it("reports nothing-to-run for an empty program", async () => {
    const { controller } = setup(new InstantAnimator());
    assert.equal(await controller.run("# nothing\n"), "completed");
    assert.match(controller.getSnapshot().message ?? "", /no commands/);
  });
});
