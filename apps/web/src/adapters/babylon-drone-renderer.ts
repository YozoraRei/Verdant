import type { AbstractMesh, Observer, Scene } from "@babylonjs/core";
import type { DroneAnimator, Position } from "../game-core/index.ts";
import type { DroneSnapshot } from "../game-core/drone/drone-manager.ts";
import type { ActionEffect } from "../game-core/api/api-types.ts";

type ButcherEffect = Extract<ActionEffect, { kind: "butcher" }>;

export type TileToWorld = (tile: Position) => Readonly<{ x: number; y: number }>;

export interface DroneRenderer extends DroneAnimator {
  snapTo(tile: Position): void;
  syncDrones(drones: readonly DroneSnapshot[]): void;
  moveDroneTo(droneId: number, from: Position, target: Position, durationMs: number, signal: AbortSignal, options?: Readonly<{ wrapped?: boolean }>): Promise<void>;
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
  const childMeshes = new Map<number, AbstractMesh>();
  const childAnimations = new Map<number, ActiveAnimation>();

  const place = (targetMesh: AbstractMesh, tile: Position) => {
    const { x, y } = tileToWorld(tile);
    targetMesh.position.x = x;
    targetMesh.position.y = y;
  };

  const ensureChildMesh = (id: number, start: Position): AbstractMesh | null => {
    let child = childMeshes.get(id);
    if (!child) {
      child = mesh.clone("drone-" + id) ?? undefined;
      if (!child) return null;
      child.isVisible = true;
      child.isPickable = false;
      childMeshes.set(id, child);
    }
    place(child, start);
    child.position.z = mesh.position.z;
    return child;
  };

  return {
    snapTo(tile) {
      active?.finish();
      place(mesh, tile);
    },

    syncDrones(drones) {
      // The original Drone remains visible at its final position after its Run ends.
      mesh.isVisible = drones.some(drone => drone.id === 0);
      const liveIds = new Set(drones.filter(drone => drone.id !== 0 && drone.status === "running").map(drone => drone.id));
      for (const [id, child] of childMeshes) {
        if (!liveIds.has(id)) { child.dispose(); childMeshes.delete(id); }
      }
      for (const drone of drones) {
        if (drone.id === 0 || drone.status !== "running") continue;
        if (childAnimations.has(drone.id)) continue;
        ensureChildMesh(drone.id, drone.position);
      }
    },

    moveDroneTo(droneId, from, target, durationMs, signal) {
      const child = ensureChildMesh(droneId, from);
      if (!child) return Promise.resolve();
      childAnimations.get(droneId)?.finish();
      const { x: endX, y: endY } = tileToWorld(target);
      const end = { x: endX, y: endY, z: child.position.z };
      if (signal.aborted || durationMs <= 0) {
        child.position.x = end.x;
        child.position.y = end.y;
        return Promise.resolve();
      }
      const start = { x: child.position.x, y: child.position.y, z: child.position.z };
      return new Promise<void>(resolve => {
        let elapsed = 0;
        let observer: Observer<Scene> | null = null;
        let finished = false;
        const finish = () => {
          if (finished) return;
          finished = true;
          if (observer) scene.onBeforeRenderObservable.remove(observer);
          signal.removeEventListener("abort", finish);
          child.position.x = end.x;
          child.position.y = end.y;
          child.position.z = end.z;
          if (childAnimations.get(droneId) === handle) childAnimations.delete(droneId);
          resolve();
        };
        const handle: ActiveAnimation = { finish };
        childAnimations.set(droneId, handle);
        signal.addEventListener("abort", finish, { once: true });
        observer = scene.onBeforeRenderObservable.add(() => {
          elapsed += scene.getEngine().getDeltaTime();
          const progress = Math.min(1, elapsed / durationMs);
          const position = interpolateDronePosition(start, end, progress);
          child.position.x = position.x;
          child.position.y = position.y;
          child.position.z = position.z;
          if (progress >= 1) finish();
        });
      });
    },
    moveTo(target, durationMs, signal) {
      active?.finish();

      if (signal.aborted || durationMs <= 0) {
        place(mesh, target);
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
      childAnimations.forEach(animation => animation.finish());
      childAnimations.clear();
      childMeshes.forEach(child => child.dispose());
      childMeshes.clear();
    },
  };
}
