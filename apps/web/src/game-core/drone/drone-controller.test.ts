import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DroneController } from "./drone-controller.ts";
import { DIRECTION_DELTAS, ORIGIN, planReturnPath, stepPosition, type Position } from "./drone-state.ts";
import { isInsideFarm, type FarmBounds } from "../farm/farm-bounds.ts";

const BOUNDS_5: FarmBounds = { width: 5, height: 5 };

function controllerAt(position: Position, bounds: FarmBounds = BOUNDS_5) {
  return new DroneController(bounds, position);
}

describe("drone movement", () => {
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

  it("applies ordinary moves and reports that they did not wrap", () => {
    const drone = controllerAt([1, 1]);
    assert.deepEqual(drone.tryMove("up"), { ok: true, from: [1, 1], to: [1, 2], wrapped: false });
    assert.deepEqual(drone.tryMove("right"), { ok: true, from: [1, 2], to: [2, 2], wrapped: false });
    assert.deepEqual(drone.position, [2, 2]);
  });

  it("wraps over all four edges to the opposite tile", () => {
    const cases: Array<[Position, "up" | "down" | "left" | "right", Position]> = [
      [[0, 4], "up", [0, 0]],
      [[0, 0], "down", [0, 4]],
      [[0, 0], "left", [4, 0]],
      [[4, 0], "right", [0, 0]],
    ];
    for (const [start, direction, destination] of cases) {
      const drone = controllerAt(start);
      assert.deepEqual(drone.tryMove(direction), { ok: true, from: start, to: destination, wrapped: true });
      assert.deepEqual(drone.position, destination);
    }
  });

  it("matches the requested 2x2 examples", () => {
    const bounds = { width: 2, height: 2 };
    const up = new DroneController(bounds, [0, 1]);
    const left = new DroneController(bounds, [0, 1]);
    assert.deepEqual(up.tryMove("up").to, [0, 0]);
    assert.deepEqual(left.tryMove("left").to, [1, 1]);
  });

  it("supports rectangular farms and single-tile dimensions", () => {
    const rectangle = new DroneController({ width: 3, height: 2 }, [2, 1]);
    assert.deepEqual(rectangle.tryMove("right").to, [0, 1]);
    assert.deepEqual(rectangle.tryMove("up").to, [0, 0]);
    const narrow = new DroneController({ width: 1, height: 3 }, [0, 2]);
    assert.deepEqual(narrow.tryMove("left").to, [0, 2]);
    assert.equal(narrow.tryMove("left").wrapped, true);
  });

  it("rejects invalid bounds and an out-of-bounds start", () => {
    assert.throws(() => new DroneController({ width: 0, height: 2 }), RangeError);
    assert.throws(() => new DroneController({ width: 2.5, height: 2 }), RangeError);
    assert.throws(() => new DroneController(BOUNDS_5, [5, 0]), RangeError);
  });

  it("only accepts adjacent in-bounds explicit steps", () => {
    const drone = controllerAt([2, 2]);
    assert.throws(() => drone.stepTo([4, 2]), RangeError);
    assert.throws(() => drone.stepTo([3, 3]), RangeError);
    drone.stepTo([2, 1]);
    assert.deepEqual(drone.position, [2, 1]);
    assert.throws(() => controllerAt([0, 0]).stepTo([-1, 0]), RangeError);
  });
});

describe("legacy return-path helper", () => {
  it("still calculates an in-bounds route to origin when explicitly requested", () => {
    assert.deepEqual(planReturnPath([3, 2], BOUNDS_5), [[2, 2], [1, 2], [0, 2], [0, 1], [0, 0]]);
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
      }
    }
  });
});
