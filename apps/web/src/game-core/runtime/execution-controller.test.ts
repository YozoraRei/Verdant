import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DroneController } from "../drone/drone-controller.ts";
import type { Position } from "../drone/drone-state.ts";
import type { FarmBounds } from "../farm/farm-bounds.ts";
import { ExecutionController, type DroneAnimator, type ExecutionState } from "./execution-controller.ts";

const BOUNDS_5: FarmBounds = { width: 5, height: 5 };
const tick = () => new Promise<void>(resolve => setImmediate(resolve));

/** Resolves immediately; records every animated target. */
class InstantAnimator implements DroneAnimator {
  calls: Position[] = [];
  moveTo(target: Position): Promise<void> {
    this.calls.push(target);
    return Promise.resolve();
  }
}

/** Each moveTo waits until `finish()` is called or the signal aborts (like the real renderer). */
class ManualAnimator implements DroneAnimator {
  calls: Position[] = [];
  aborted: boolean[] = [];
  #finishCurrent: (() => void) | null = null;
  moveTo(target: Position, _durationMs: number, signal: AbortSignal): Promise<void> {
    this.calls.push(target);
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

  it("executes commands sequentially, one tile each", async () => {
    const animator = new InstantAnimator();
    const { controller, drone, states } = setup(animator);
    const outcome = await controller.run(`move("up")\nmove("up")\nmove("right")\nmove("down")\nmove("left")`);
    assert.equal(outcome, "completed");
    assert.deepEqual(animator.calls, [[0, 1], [0, 2], [1, 2], [1, 1], [0, 1]]);
    assert.deepEqual(drone.position, [0, 1]);
    assert.deepEqual(states, ["running", "completed"]);
    assert.equal(controller.getSnapshot().boundaryViolation, false);
  });

  it("waits for each animation to finish before the next command", async () => {
    const animator = new ManualAnimator();
    const { controller } = setup(animator);
    const run = controller.run(`move("up")\nmove("right")`);
    await tick();
    assert.deepEqual(animator.calls, [[0, 1]]);
    await tick();
    assert.deepEqual(animator.calls, [[0, 1]], "must not start the next move early");
    animator.finish();
    await tick();
    assert.deepEqual(animator.calls, [[0, 1], [1, 1]]);
    animator.finish();
    assert.equal(await run, "completed");
  });

  it("rejects invalid programs before any movement", async () => {
    const animator = new InstantAnimator();
    const { controller, drone } = setup(animator);
    const outcome = await controller.run(`move("up")\nmove("forward")`);
    assert.equal(outcome, "invalid");
    assert.deepEqual(animator.calls, []);
    assert.deepEqual(drone.position, [0, 0]);
    const snapshot = controller.getSnapshot();
    assert.equal(snapshot.state, "error");
    assert.match(snapshot.message ?? "", /Line 2/);
    assert.equal(snapshot.errors.length, 1);
  });

  it("refuses to start a second run while running", async () => {
    const animator = new ManualAnimator();
    const { controller, drone } = setup(animator);
    const first = controller.run(`move("up")`);
    await tick();
    assert.equal(controller.isBusy, true);
    assert.equal(await controller.run(`move("right")`), "busy");
    assert.deepEqual(drone.position, [0, 1], "second run must not touch the drone");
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
    assert.equal(animator.pending, true);
    controller.stop();
    assert.equal(await run, "stopped");
    assert.deepEqual(animator.aborted, [false, true], "the in-flight animation receives the abort");
    assert.deepEqual(animator.calls, [[0, 1], [0, 2]], "no command after the stop is executed");
    assert.deepEqual(drone.position, [0, 2]);
    assert.equal(controller.getSnapshot().state, "stopped");
    assert.deepEqual(states, ["running", "stopped"]);
    assert.equal(controller.isBusy, false);
  });

  it("stop is a no-op when nothing is running, and a stopped program can be run again", async () => {
    const animator = new ManualAnimator();
    const { controller, drone } = setup(animator);
    controller.stop();
    assert.equal(controller.getSnapshot().state, "idle");
    const run = controller.run(`move("up")`);
    await tick();
    controller.stop();
    assert.equal(await run, "stopped");
    const again = new InstantAnimator();
    const second = new ExecutionController({ drone, animator: again });
    assert.equal(await second.run(`move("right")`), "completed");
    assert.deepEqual(drone.position, [1, 1]);
  });

  it("auto-returns to [0, 0] after leaving the farm and does not run later commands", async () => {
    const animator = new InstantAnimator();
    const { controller, drone, states } = setup(animator);
    const program = `${'move("right")\n'.repeat(5)}move("up")`;
    const outcome = await controller.run(program);
    assert.equal(outcome, "completed");
    assert.deepEqual(animator.calls, [
      [1, 0], [2, 0], [3, 0], [4, 0], // five moves requested: four succeed
      [3, 0], [2, 0], [1, 0], [0, 0], // animated return, one tile at a time
    ]);
    assert.deepEqual(drone.position, [0, 0]);
    assert.deepEqual(states, ["running", "returning", "completed"]);
    const snapshot = controller.getSnapshot();
    assert.equal(snapshot.boundaryViolation, true);
    assert.match(snapshot.message ?? "", /Boundary warning/);
  });

  it("never lets the drone enter the invalid tile", async () => {
    const animator = new InstantAnimator();
    const { controller } = setup(animator);
    await controller.run(`${'move("left")\n'.repeat(2)}`);
    assert.deepEqual(animator.calls, [], "no animation toward x = -1");
    assert.deepEqual(controller.getSnapshot().position, [0, 0]);
    assert.equal(controller.getSnapshot().state, "completed");
  });

  it("returns X first, then Y, from [3, 2]", async () => {
    const animator = new InstantAnimator();
    const { controller, drone } = setup(animator, [3, 2]);
    await controller.run(`move("down")\nmove("down")\nmove("down")\nmove("up")`);
    // [3,2] -> [3,1] -> [3,0] -> boundary at [3,-1]
    assert.deepEqual(animator.calls, [[3, 1], [3, 0], [2, 0], [1, 0], [0, 0]]);
    assert.deepEqual(drone.position, [0, 0]);
  });

  it("animates a return that starts from the top edge", async () => {
    const animator = new InstantAnimator();
    const { controller } = setup(animator, [0, 4]);
    await controller.run(`move("up")`);
    assert.deepEqual(animator.calls, [[0, 3], [0, 2], [0, 1], [0, 0]]);
  });

  it("the return animation is awaited step by step (no teleport)", async () => {
    const animator = new ManualAnimator();
    const { controller, states } = setup(animator, [2, 1]);
    const run = controller.run(`move("down")\nmove("down")`);
    await tick(); animator.finish(); await tick();   // [2,0] reached; next move hits the boundary
    assert.deepEqual(controller.getSnapshot().state, "returning");
    assert.deepEqual(animator.calls, [[2, 0], [1, 0]]);
    animator.finish(); await tick();
    assert.deepEqual(animator.calls, [[2, 0], [1, 0], [0, 0]]);
    assert.equal(controller.getSnapshot().state, "returning");
    animator.finish();
    assert.equal(await run, "completed");
    assert.deepEqual(states, ["running", "returning", "completed"]);
  });

  it("can be stopped while returning, keeping the drone where it is", async () => {
    const animator = new ManualAnimator();
    const { controller, drone } = setup(animator, [3, 0]);
    const run = controller.run(`move("down")`);
    await tick();
    assert.equal(controller.getSnapshot().state, "returning");
    controller.stop();
    assert.equal(await run, "stopped");
    assert.deepEqual(drone.position, [2, 0]);
    assert.equal(controller.getSnapshot().state, "stopped");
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
