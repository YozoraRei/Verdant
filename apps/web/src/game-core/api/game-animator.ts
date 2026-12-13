import { DEFAULT_MOVE_DURATION_MS } from "../runtime/execution-controller.ts";
import type { DroneAnimator } from "../runtime/execution-controller.ts";
import type { ActionEffect } from "./api-types.ts";
import type { GameAnimator } from "./game-core.ts";

/** Base movement animation duration before any progression speed multiplier. */
export const MOVE_ANIMATION_MS = DEFAULT_MOVE_DURATION_MS;

/** A drone renderer, optionally able to play farming and construction effects too. */
type ButcherEffect = Extract<ActionEffect, { kind: "butcher" }>;

export type EffectAnimator = DroneAnimator & {
  playDroneButcher?(droneId: number, effect: ButcherEffect, signal: AbortSignal, speedMultiplier?: number): Promise<void>;
  moveDroneTo?(
    droneId: number,
    from: import("../drone/drone-state.ts").Position,
    target: import("../drone/drone-state.ts").Position,
    durationMs: number,
    signal: AbortSignal,
    options?: Readonly<{ wrapped?: boolean }>,
  ): Promise<void>;
  playEffect?(effect: Exclude<ActionEffect, { kind: "move" }>, signal: AbortSignal, speedMultiplier?: number): Promise<void>;
  playDroneEffect?(droneId: number, effect: Exclude<ActionEffect, { kind: "move" }>, signal: AbortSignal, speedMultiplier?: number): Promise<void>;
};

/** Routes each committed effect to the renderer; effects the renderer cannot show complete immediately. */
export function toGameAnimator(animator: EffectAnimator, speedMultiplier: () => number = () => 1): GameAnimator {
  const movementDuration = () => Math.max(40, MOVE_ANIMATION_MS / Math.max(1, speedMultiplier()));
  return {
    play(effect, signal, droneId = 0) {
      if (effect.kind === "move") {
        if (droneId !== 0) {
          return animator.moveDroneTo?.(droneId, effect.from, effect.to, movementDuration(), signal, { wrapped: effect.wrapped }) ?? Promise.resolve();
        }
        return animator.moveTo(effect.to, movementDuration(), signal, { wrapped: effect.wrapped });
      }
      const speed = Math.max(1, speedMultiplier());
      if (effect.kind === "butcher" && droneId !== 0) {
        return animator.playDroneButcher?.(droneId, effect, signal, speed) ?? Promise.resolve();
      }
      if (droneId !== 0) return animator.playDroneEffect?.(droneId, effect, signal, speed) ?? Promise.resolve();
      return animator.playEffect?.(effect, signal, speed) ?? Promise.resolve();
    },
  };
}
