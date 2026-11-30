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

/** Display adapter. A wrapped move flies in a visible arc to the opposite edge. */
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

      if (signal.aborted || durationMs <= 0) {
        place(target);
        return Promise.resolve();
      }

      const startX = mesh.position.x;
      const startY = mesh.position.y;
      const startZ = mesh.position.z;
      const { x: endX, y: endY } = tileToWorld(target);
      // A boundary wrap is still one logical step, but visually the drone flies
      // back across the farm instead of snapping/teleporting to the opposite edge.
      const wrapped = options?.wrapped === true;
      const flightHeight = wrapped ? 1.35 : 0;
      const animationDuration = wrapped ? Math.max(durationMs, 700) : durationMs;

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
          mesh.position.z = startZ;
          if (active === handle) active = null;
          resolve();
        };
        const handle: ActiveAnimation = { finish };
        active = handle;
        signal.addEventListener("abort", finish, { once: true });

        observer = scene.onBeforeRenderObservable.add(() => {
          elapsed += scene.getEngine().getDeltaTime();
          const t = Math.min(1, elapsed / animationDuration);
          const eased = easeInOut(t);
          mesh.position.x = startX + (endX - startX) * eased;
          mesh.position.y = startY + (endY - startY) * eased;
          // Negative Z is up in Verdant's Babylon world.
          mesh.position.z = startZ - Math.sin(Math.PI * eased) * flightHeight;
          if (t >= 1) finish();
        });
      });
    },

    dispose() {
      active?.finish();
    },
  };
}
