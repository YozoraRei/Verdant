import assert from "node:assert/strict";
import test from "node:test";
import { MOVE_ANIMATION_MS, toGameAnimator } from "./game-animator.ts";

test("Speed research reduces movement animation wait by the configured multiplier", async () => {
  const durations: number[] = [];
  const animator = toGameAnimator({
    moveTo: async (_target, durationMs) => { durations.push(durationMs); },
  }, () => 1.5);

  await animator.play(
    { kind: "move", from: [0, 0], to: [1, 0], wrapped: false },
    new AbortController().signal,
  );
  assert.equal(durations.length, 1);
  assert.equal(durations[0], MOVE_ANIMATION_MS / 1.5);
});

test("movement animation keeps a lower bound when a very large speed multiplier is supplied", async () => {
  const durations: number[] = [];
  const animator = toGameAnimator({
    moveTo: async (_target, durationMs) => { durations.push(durationMs); },
  }, () => 100);

  await animator.play(
    { kind: "move", from: [0, 0], to: [1, 0], wrapped: false },
    new AbortController().signal,
  );
  assert.equal(durations[0], 40);
});

test("Speed and Power multipliers are passed to non-movement action animations", async () => {
  const observed: number[] = [];
  const animator = toGameAnimator({
    moveTo: async () => undefined,
    playEffect: async (_effect, _signal, speedMultiplier) => {
      observed.push(speedMultiplier ?? 1);
    },
  }, () => 3);

  await animator.play(
    { kind: "plant", at: [0, 0], entity: "bush", success: true },
    new AbortController().signal,
  );
  assert.deepEqual(observed, [3]);
});
