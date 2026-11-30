import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { interpolateDronePosition } from "./babylon-drone-renderer.ts";

describe("wrapped drone flight interpolation", () => {
  const start = { x: 3.5, y: 0.5, z: -1.35 };
  const end = { x: 0.5, y: 0.5, z: -1.35 };

  it("starts and ends at the logical edge tiles", () => {
    assert.deepEqual(interpolateDronePosition(start, end, 0, 1.35), start);
    assert.deepEqual(interpolateDronePosition(start, end, 1, 1.35), end);
  });

  it("flies above the farm midway instead of snapping across the boundary", () => {
    const middle = interpolateDronePosition(start, end, 0.5, 1.35);
    assert.equal(middle.x, 2);
    assert.equal(middle.y, 0.5);
    assert.ok(middle.z < start.z, "negative Z is upward in the scene");
    assert.ok(Math.abs(middle.z - (start.z - 1.35)) < 1e-9);
  });

  it("keeps ordinary moves on their original altitude", () => {
    const middle = interpolateDronePosition(start, { x: 1.5, y: 0.5, z: start.z }, 0.5);
    assert.equal(middle.z, start.z);
  });

  it("clamps progress outside the animation interval", () => {
    assert.deepEqual(interpolateDronePosition(start, end, -1, 1.35), start);
    assert.deepEqual(interpolateDronePosition(start, end, 2, 1.35), end);
  });
});
