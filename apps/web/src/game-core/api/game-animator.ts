import { DEFAULT_MOVE_DURATION_MS } from "../runtime/execution-controller.ts";
import type { DroneAnimator } from "../runtime/execution-controller.ts";
import type { ActionEffect } from "./api-types.ts";
import type { GameAnimator } from "./game-core.ts";

/** Keep Game API moves on the same temporary maximum-speed baseline. */
export const MOVE_ANIMATION_MS = DEFAULT_MOVE_DURATION_MS;

/** A drone renderer, optionally able to play farming effects too (harvest/plant/till). */
export type EffectAnimator = DroneAnimator & {
  playEffect?(effect: Exclude<ActionEffect, { kind: "move" }>, signal: AbortSignal): Promise<void>;
};

/** Routes each committed effect to the renderer; effects the renderer cannot show complete immediately. */
export function toGameAnimator(animator: EffectAnimator): GameAnimator {
  return {
    play(effect, signal) {
      if (effect.kind === "move") return animator.moveTo(effect.to, MOVE_ANIMATION_MS, signal, { wrapped: effect.wrapped });
      return animator.playEffect?.(effect, signal) ?? Promise.resolve();
    },
  };
}
