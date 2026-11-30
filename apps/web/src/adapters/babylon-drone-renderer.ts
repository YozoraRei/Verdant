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

export type DroneAnimationPoint = Readonly<{ x: number; y: number; z: number }>;

/** Pure flight interpolation; wrapped moves rise (negative Z) over the farm. */
export function interpolateDronePosition(
  start: DroneAnimationPoint,
  end: DroneAnimationPoint,
  progress: number,
  flightHeight = 0,
): DroneAnimationPoint {
  const t = Math.max(0, Math.min(1, progress));
  const eased = easeInOut(t);
  // Keep the endpoints bit-for-bit stable (sin(PI) is not exactly zero).
  const lift = t === 0 || t === 1 ? 0 : Math.sin(Math.PI * eased) * flightHeight;
  return {
    x: start.x + (end.x - start.x) * eased,
    y: start.y + (end.y - start.y) * eased,
    z: start.z - lift,
  };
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
          // Negative Z is up in Verdant's Babylon world.
          const point = interpolateDronePosition(
            { x: startX, y: startY, z: startZ },
            { x: endX, y: endY, z: startZ },
            t,
            flightHeight,
          );
          mesh.position.x = point.x;
          mesh.position.y = point.y;
          mesh.position.z = point.z;
          if (t >= 1) finish();
        });
      });
    },

    dispose() {
      active?.finish();
    },
  };
}
