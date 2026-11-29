import type { AbstractMesh, Observer, Scene } from "@babylonjs/core";
import type { DroneAnimator, Position } from "../game-core/index.ts";

/** Converts a logical tile to the world X/Y of its center (supplied by FarmScene). */
export type TileToWorld = (tile: Position) => Readonly<{ x: number; y: number }>;

export interface DroneRenderer extends DroneAnimator {
  /** Places the drone on a tile immediately (initial placement / re-sync only). */
  snapTo(tile: Position): void;
  dispose(): void;
}

type ActiveAnimation = { finish: () => void };

/** Smooth start and stop: ease-in-out quadratic. */
function easeInOut(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - ((-2 * t + 2) ** 2) / 2;
}

/**
 * Display-only adapter. It animates an existing mesh between tile centers and
 * keeps the mesh's own height (world Z); it never decides where the drone is.
 * Time comes from Babylon's render loop (no setInterval), so animations pause
 * with the scene and are released by the observer on dispose.
 */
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

    moveTo(target, durationMs, signal) {
      // A new request completes any animation still in flight (should not
      // happen under the ExecutionController, which awaits each move).
      active?.finish();

      if (signal.aborted || durationMs <= 0) {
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
          // Land exactly on the target; on cancel this keeps the picture
          // consistent with the already-updated logical position.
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
