import type { AbstractMesh, Observer, Scene } from "@babylonjs/core";
import type { DroneAnimator, Position } from "../game-core/index.ts";

export type TileToWorld = (tile: Position) => Readonly<{ x: number; y: number }>;

export interface DroneRenderer extends DroneAnimator {
  snapTo(tile: Position): void;
  dispose(): void;
}

type ActiveAnimation = { finish: () => void };

function easeInOut(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - ((-2 * t + 2) ** 2) / 2;
}

/** Display adapter; wrapped moves snap to the opposite edge instead of crossing the farm. */
export function createBabylonDroneRenderer(scene: Scene, mesh: AbstractMesh, tileToWorld: TileToWorld): DroneRenderer {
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

    moveTo(target, durationMs, signal, options) {
      active?.finish();

      if (signal.aborted || durationMs <= 0 || options?.wrapped) {
        place(target);
        return Promise.resolve();
      }

      const startX = mesh.position.x;
      const startY = mesh.position.y;
      const { x: endX, y: endY } = tileToWorld(target);

      return new Promise<void>(resolve => {
        let elapsed = 0;
        let observer: Observer<Scene> | null = null;
        let finished = false;

        const finish = () => {
          if (finished) return;
          finished = true;
          if (observer) scene.onBeforeRenderObservable.remove(observer);
          signal.removeEventListener("abort", finish);
          mesh.position.x = endX;
          mesh.position.y = endY;
          if (active === handle) active = null;
          resolve();
        };
        const handle: ActiveAnimation = { finish };
        active = handle;
        signal.addEventListener("abort", finish, { once: true });

        observer = scene.onBeforeRenderObservable.add(() => {
          elapsed += scene.getEngine().getDeltaTime();
          const t = Math.min(1, elapsed / durationMs);
          const eased = easeInOut(t);
          mesh.position.x = startX + (endX - startX) * eased;
          mesh.position.y = startY + (endY - startY) * eased;
          if (t >= 1) finish();
        });
      });
    },

    dispose() {
      active?.finish();
    },
  };
}
