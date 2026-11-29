import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DroneController } from "./drone-controller.ts";
import { DIRECTION_DELTAS, ORIGIN, planReturnPath, stepPosition, type Position } from "./drone-state.ts";
import { isInsideFarm, type FarmBounds } from "../farm/farm-bounds.ts";

const BOUNDS_5: FarmBounds = { width: 5, height: 5 };

function controllerAt(position: Position, bounds: FarmBounds = BOUNDS_5) {
  return new DroneController(bounds, position);
}

describe("drone state", () => {
  it("starts at [0, 0]", () => {
    assert.deepEqual(new DroneController(BOUNDS_5).position, [0, 0]);
    assert.deepEqual(ORIGIN, [0, 0]);
  });

  it("maps directions to the documented X/Y deltas", () => {
    assert.deepEqual(DIRECTION_DELTAS, { up: [0, 1], down: [0, -1], right: [1, 0], left: [-1, 0] });
    assert.deepEqual(stepPosition([2, 2], "up"), [2, 3]);
    assert.deepEqual(stepPosition([2, 2], "down"), [2, 1]);
    assert.deepEqual(stepPosition([2, 2], "right"), [3, 2]);
    assert.deepEqual(stepPosition([2, 2], "left"), [1, 2]);
  });

  it("applies valid moves and reports from/to", () => {
    const drone = controllerAt([1, 1]);
    assert.deepEqual(drone.tryMove("up"), { ok: true, from: [1, 1], to: [1, 2] });
    assert.deepEqual(drone.tryMove("right"), { ok: true, from: [1, 2], to: [2, 2] });
    assert.deepEqual(drone.position, [2, 2]);
  });

  it("detects every boundary and leaves the position unchanged", () => {
    const cases: Array<[Position, "up" | "down" | "left" | "right", Position]> = [
      [[0, 0], "left", [-1, 0]],
      [[0, 0], "down", [0, -1]],
      [[4, 0], "right", [5, 0]],
      [[0, 4], "up", [0, 5]],
    ];
    for (const [start, direction, attempted] of cases) {
      const drone = controllerAt(start);
      const result = drone.tryMove(direction);
      assert.deepEqual(result, { ok: false, reason: "out-of-bounds", from: start, attempted });
      assert.deepEqual(drone.position, start);
    }
  });

  it("derives the valid range from the configured bounds", () => {
    const drone = new DroneController({ width: 2, height: 2 }, [1, 1]);
    assert.equal(drone.tryMove("right").ok, false);
    assert.equal(drone.tryMove("up").ok, false);
    assert.equal(drone.tryMove("left").ok, true);
  });

  it("rejects invalid bounds and an out-of-bounds start", () => {
    assert.throws(() => new DroneController({ width: 0, height: 2 }), RangeError);
    assert.throws(() => new DroneController({ width: 2.5, height: 2 }), RangeError);
    assert.throws(() => new DroneController(BOUNDS_5, [5, 0]), RangeError);
  });

  it("only accepts adjacent in-bounds steps", () => {
    const drone = controllerAt([2, 2]);
    assert.throws(() => drone.stepTo([4, 2]), RangeError);
    assert.throws(() => drone.stepTo([3, 3]), RangeError);
    drone.stepTo([2, 1]);
    assert.deepEqual(drone.position, [2, 1]);
    assert.throws(() => controllerAt([0, 0]).stepTo([-1, 0]), RangeError);
  });
});

describe("automatic return path", () => {
  it("returns from [4, 0] along X", () => {
    assert.deepEqual(planReturnPath([4, 0], BOUNDS_5), [[3, 0], [2, 0], [1, 0], [0, 0]]);
  });

  it("returns from [0, 4] along Y", () => {
    assert.deepEqual(planReturnPath([0, 4], BOUNDS_5), [[0, 3], [0, 2], [0, 1], [0, 0]]);
  });

  it("returns from [3, 2] X first, then Y", () => {
    assert.deepEqual(planReturnPath([3, 2], BOUNDS_5), [[2, 2], [1, 2], [0, 2], [0, 1], [0, 0]]);
  });

  it("is empty at the origin", () => {
    assert.deepEqual(planReturnPath([0, 0], BOUNDS_5), []);
  });

  it("stays inside the farm, one tile at a time, from every tile", () => {
    for (let x = 0; x < BOUNDS_5.width; x += 1) {
      for (let y = 0; y < BOUNDS_5.height; y += 1) {
        const path = planReturnPath([x, y], BOUNDS_5);
        let previous: Position = [x, y];
        for (const step of path) {
          assert.equal(isInsideFarm(step[0], step[1], BOUNDS_5), true);
          assert.equal(Math.abs(step[0] - previous[0]) + Math.abs(step[1] - previous[1]), 1);
          previous = step;
        }
        assert.deepEqual(previous, [0, 0]);
        assert.equal(path.length, x + y);
      }
    }
  });

  it("refuses to plan from outside the farm", () => {
    assert.throws(() => planReturnPath([5, 0], BOUNDS_5), RangeError);
  });

  it("the controller plans from its current position", () => {
    assert.deepEqual(controllerAt([1, 1]).planReturn(), [[0, 1], [0, 0]]);
  });
});
