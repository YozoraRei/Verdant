import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { interpolateDronePosition } from "./babylon-drone-renderer.ts";

describe("drone move interpolation", () => {
  const start = { x: 3.5, y: 0.5, z: -1.35 };
  const wrappedTarget = { x: 0.5, y: 0.5, z: -1.35 };

  it("moves continuously from the current edge tile to the wrapped destination", () => {
    assert.deepEqual(interpolateDronePosition(start, wrappedTarget, 0), start);
    assert.deepEqual(interpolateDronePosition(start, wrappedTarget, 1), wrappedTarget);
    const middle = interpolateDronePosition(start, wrappedTarget, 0.5);
    assert.equal(middle.x, 2);
    assert.equal(middle.y, 0.5);
    assert.equal(middle.z, start.z);
  });

  it("uses the same easing and interpolation for ordinary and wrapped moves", () => {
    const ordinary = interpolateDronePosition(start, { x: 2.5, y: 0.5, z: start.z }, 0.25);
    const wrapped = interpolateDronePosition(start, wrappedTarget, 0.25);
    const easedProgress = (ordinary.x - start.x) / (2.5 - start.x);
    assert.ok(Math.abs((wrapped.x - start.x) / (0.5 - start.x) - easedProgress) < 1e-9);
  });

  it("clamps progress outside the animation interval", () => {
    assert.deepEqual(interpolateDronePosition(start, wrappedTarget, -1), start);
    assert.deepEqual(interpolateDronePosition(start, wrappedTarget, 2), wrappedTarget);
  });
});
