import type { AbstractMesh, Observer, Scene } from "@babylonjs/core";
import type { DroneAnimator, Position } from "../game-core/index.ts";
import type { ActionEffect } from "../game-core/api/api-types.ts";

type ButcherEffect = Extract<ActionEffect, { kind: "butcher" }>;

export type TileToWorld = (tile: Position) => Readonly<{ x: number; y: number }>;

export interface DroneRenderer extends DroneAnimator {
  snapTo(tile: Position): void;
  playButcher(effect: ButcherEffect, signal: AbortSignal): Promise<void>;
  dispose(): void;
}

type ActiveAnimation = { finish: () => void };

function easeInOut(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - ((-2 * t + 2) ** 2) / 2;
}

export type DroneAnimationPoint = Readonly<{ x: number; y: number; z: number }>;

/** Uses the exact same eased point-to-point interpolation for normal and wrapped moves. */
export function interpolateDronePosition(
  start: DroneAnimationPoint,
  end: DroneAnimationPoint,
  progress: number,
): DroneAnimationPoint {
  const t = easeInOut(Math.max(0, Math.min(1, progress)));
  return {
    x: start.x + (end.x - start.x) * t,
    y: start.y + (end.y - start.y) * t,
    z: start.z + (end.z - start.z) * t,
  };
}

/** Display adapter. Wrapped moves use the same move animation, flying back to the opposite edge. */
export function createBabylonDroneRenderer(
  scene: Scene,
  mesh: AbstractMesh,
  tileToWorld: TileToWorld,
  playButcher: (effect: ButcherEffect, signal: AbortSignal) => Promise<void> = async () => undefined,
): DroneRenderer {
  let active: ActiveAnimation | null = null;

  const place = (tile: Position) => {
    const { x, y } = tileToWorld(tile);
    mesh.position.x = x;
    mesh.position.y = y;
  };

  return {
    snapTo(tile) {
      active?.finish();
      place(tile);
    },

    moveTo(target, durationMs, signal) {
      active?.finish();

      if (signal.aborted || durationMs <= 0) {
        place(target);
        return Promise.resolve();
      }

      const start = { x: mesh.position.x, y: mesh.position.y, z: mesh.position.z };
      const { x: endX, y: endY } = tileToWorld(target);
      const end = { x: endX, y: endY, z: start.z };

      return new Promise<void>(resolve => {
        let elapsed = 0;
        let observer: Observer<Scene> | null = null;
        let finished = false;

        const finish = () => {
          if (finished) return;
          finished = true;
          if (observer) scene.onBeforeRenderObservable.remove(observer);
          signal.removeEventListener("abort", finish);
          mesh.position.x = end.x;
          mesh.position.y = end.y;
          mesh.position.z = end.z;
          if (active === handle) active = null;
          resolve();
        };
        const handle: ActiveAnimation = { finish };
        active = handle;
        signal.addEventListener("abort", finish, { once: true });

        observer = scene.onBeforeRenderObservable.add(() => {
          elapsed += scene.getEngine().getDeltaTime();
          const progress = Math.min(1, elapsed / durationMs);
          const position = interpolateDronePosition(start, end, progress);
          mesh.position.x = position.x;
          mesh.position.y = position.y;
          mesh.position.z = position.z;
          if (progress >= 1) finish();
        });
      });
    },

    playButcher(effect, signal) {
      return playButcher(effect, signal);
    },

    dispose() {
      active?.finish();
    },
  };
}
