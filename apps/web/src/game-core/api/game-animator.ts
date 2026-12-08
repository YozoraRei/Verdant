import { DEFAULT_MOVE_DURATION_MS } from "../runtime/execution-controller.ts";
import type { DroneAnimator } from "../runtime/execution-controller.ts";
import type { ActionEffect } from "./api-types.ts";
import type { GameAnimator } from "./game-core.ts";

/** Keep Game API moves on the same temporary maximum-speed baseline. */
export const MOVE_ANIMATION_MS = DEFAULT_MOVE_DURATION_MS;

/** A drone renderer, optionally able to play farming effects too (harvest/plant/till). */
export type EffectAnimator = DroneAnimator & {
  moveDroneTo?(
    droneId: number,
    from: import("../drone/drone-state.ts").Position,
    target: import("../drone/drone-state.ts").Position,
    durationMs: number,
    signal: AbortSignal,
    options?: Readonly<{ wrapped?: boolean }>,
  ): Promise<void>;
  playEffect?(effect: Exclude<ActionEffect, { kind: "move" }>, signal: AbortSignal): Promise<void>;
  playDroneEffect?(droneId: number, effect: Exclude<ActionEffect, { kind: "move" }>, signal: AbortSignal): Promise<void>;
};

/** Routes each committed effect to the renderer; effects the renderer cannot show complete immediately. */
export function toGameAnimator(animator: EffectAnimator): GameAnimator {
  return {
    play(effect, signal, droneId = 0) {
      if (effect.kind === "move") {
        if (droneId !== 0) {
          return animator.moveDroneTo?.(droneId, effect.from, effect.to, MOVE_ANIMATION_MS, signal, { wrapped: effect.wrapped }) ?? Promise.resolve();
        }
        return animator.moveTo(effect.to, MOVE_ANIMATION_MS, signal, { wrapped: effect.wrapped });
      }
      if (droneId !== 0) return animator.playDroneEffect?.(droneId, effect, signal) ?? Promise.resolve();
      return animator.playEffect?.(effect, signal) ?? Promise.resolve();
    },
  };
}
