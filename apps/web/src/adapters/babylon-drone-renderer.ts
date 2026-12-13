import type { AbstractMesh, Observer, Scene } from "@babylonjs/core";
import type { DroneAnimator, Position } from "../game-core/index.ts";
import type { DroneSnapshot } from "../game-core/drone/drone-manager.ts";
import type { ActionEffect } from "../game-core/api/api-types.ts";

type ButcherEffect = Extract<ActionEffect, { kind: "butcher" }>;
type DroneActionEffect = Exclude<ActionEffect, { kind: "move" | "butcher" }>;

export type TileToWorld = (tile: Position) => Readonly<{ x: number; y: number }>;

export interface DroneRenderer extends DroneAnimator {
  snapTo(tile: Position): void;
  syncDrones(drones: readonly DroneSnapshot[]): void;
  moveDroneTo(droneId: number, from: Position, target: Position, durationMs: number, signal: AbortSignal, options?: Readonly<{ wrapped?: boolean }>): Promise<void>;
  playButcher(effect: ButcherEffect, signal: AbortSignal): Promise<void>;
  playDroneButcher?(droneId: number, effect: ButcherEffect, signal: AbortSignal, speedMultiplier?: number): Promise<void>;
  playEffect?(effect: DroneActionEffect, signal: AbortSignal, speedMultiplier?: number): Promise<void>;
  playDroneEffect?(droneId: number, effect: DroneActionEffect, signal: AbortSignal, speedMultiplier?: number): Promise<void>;
  dispose(): void;
}

type ActiveAnimation = { finish: () => void };

function smoothStep(value: number): number {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
}

export type DroneAnimationPoint = Readonly<{ x: number; y: number; z: number }>;

/** Uses constant-speed linear interpolation; easing each tile separately caused visible stop-start motion. */
export function interpolateDronePosition(
  start: DroneAnimationPoint,
  end: DroneAnimationPoint,
  progress: number,
): DroneAnimationPoint {
  const t = Math.max(0, Math.min(1, progress));
  return {
    x: start.x + (end.x - start.x) * t,
    y: start.y + (end.y - start.y) * t,
    z: start.z + (end.z - start.z) * t,
  };
}

/** Display adapter. Each Drone owns a serialized, frame-time-based movement queue. */
export function createBabylonDroneRenderer(
  scene: Scene,
  mesh: AbstractMesh,
  tileToWorld: TileToWorld,
  playButcher: (droneId: number, targetMesh: AbstractMesh, effect: ButcherEffect, signal: AbortSignal) => Promise<void> = async () => undefined,
): DroneRenderer {
  let disposed = false;
  const childMeshes = new Map<number, AbstractMesh>();
  const moveQueues = new Map<number, Promise<void>>();
  const moveGenerations = new Map<number, number>();
  const activeAnimations = new Map<number, ActiveAnimation>();
  const activeActionAnimations = new Map<number, () => void>();

  const place = (targetMesh: AbstractMesh, tile: Position) => {
    const { x, y } = tileToWorld(tile);
    targetMesh.position.x = x;
    targetMesh.position.y = y;
  };

  const ensureChildMesh = (id: number, start: Position): AbstractMesh | null => {
    let child = childMeshes.get(id);
    if (!child) {
      child = mesh.clone("drone-" + id, null) ?? undefined;
      if (!child) return null;
      child.isVisible = true;
      child.isPickable = false;
      place(child, start);
      child.position.z = mesh.position.z;
      childMeshes.set(id, child);
    }
    return child;
  };

  const animateAction = (id: number, targetMesh: AbstractMesh, signal: AbortSignal, speedMultiplier = 1): Promise<void> => {
    if (signal.aborted || disposed) return Promise.resolve();
    const startZ = targetMesh.position.z;
    const diveZ = -0.38;
    // Keep the same 200ms action pacing used before the dedicated visual animation.
    const speed = Math.max(1, speedMultiplier);
    const downDuration = 65 / speed;
    const holdDuration = 25 / speed;
    const upDuration = 110 / speed;
    return new Promise<void>(resolve => {
      let elapsed = 0;
      let observer: Observer<Scene> | null = null;
      let finished = false;
      const finish = (restore = true) => {
        if (finished) return;
        finished = true;
        if (observer) scene.onBeforeRenderObservable.remove(observer);
        signal.removeEventListener("abort", onAbort);
        if (activeActionAnimations.get(id) === finish) activeActionAnimations.delete(id);
        if (restore) targetMesh.position.z = startZ;
        resolve();
      };
      activeActionAnimations.set(id, finish);
      const onAbort = () => finish(true);
      signal.addEventListener("abort", onAbort, { once: true });
      observer = scene.onBeforeRenderObservable.add(() => {
        elapsed += Math.max(0, Math.min(scene.getEngine().getDeltaTime(), 50));
        if (elapsed <= downDuration) {
          const progress = elapsed / downDuration;
          targetMesh.position.z = startZ + (diveZ - startZ) * smoothStep(progress);
        } else if (elapsed <= downDuration + holdDuration) {
          targetMesh.position.z = diveZ;
        } else if (elapsed <= downDuration + holdDuration + upDuration) {
          const progress = (elapsed - downDuration - holdDuration) / upDuration;
          targetMesh.position.z = diveZ + (startZ - diveZ) * smoothStep(progress);
        } else {
          finish(true);
        }
      });
    });
  };

  const animateTo = (id: number, targetMesh: AbstractMesh, target: Position, durationMs: number, signal: AbortSignal): Promise<void> => {
    const generation = moveGenerations.get(id) ?? 0;
    const previous = moveQueues.get(id) ?? Promise.resolve();
    const queued = previous.catch(() => undefined).then(() => {
      if (disposed || generation !== (moveGenerations.get(id) ?? 0)) return;
      const { x: endX, y: endY } = tileToWorld(target);
      const end = { x: endX, y: endY, z: targetMesh.position.z };
      if (signal.aborted || durationMs <= 0) {
        targetMesh.position.x = end.x;
        targetMesh.position.y = end.y;
        targetMesh.position.z = end.z;
        return;
      }

      // Capture the actual visual position only when this queued segment starts.
      const start = { x: targetMesh.position.x, y: targetMesh.position.y, z: targetMesh.position.z };
      return new Promise<void>(resolve => {
        let elapsed = 0;
        let observer: Observer<Scene> | null = null;
        let finished = false;
        const finish = () => {
          if (finished) return;
          finished = true;
          if (observer) scene.onBeforeRenderObservable.remove(observer);
          signal.removeEventListener("abort", finish);
          // Game Core has already committed the destination; cancellation reconciles to it.
          targetMesh.position.x = end.x;
          targetMesh.position.y = end.y;
          targetMesh.position.z = end.z;
          if (activeAnimations.get(id) === handle) activeAnimations.delete(id);
          resolve();
        };
        const handle: ActiveAnimation = { finish };
        activeAnimations.set(id, handle);
        signal.addEventListener("abort", finish, { once: true });

        observer = scene.onBeforeRenderObservable.add(() => {
          // Clamp long background-tab frames so returning to the scene cannot cause a visible jump.
          elapsed += Math.max(0, Math.min(scene.getEngine().getDeltaTime(), 50));
          const progress = Math.min(1, elapsed / durationMs);
          const position = interpolateDronePosition(start, end, progress);
          targetMesh.position.x = position.x;
          targetMesh.position.y = position.y;
          targetMesh.position.z = position.z;
          if (progress >= 1) finish();
        });
      });
    }).finally(() => {
      if (moveQueues.get(id) === queued) moveQueues.delete(id);
    });
    moveQueues.set(id, queued);
    return queued;
  };

  return {
    snapTo(tile) {
      activeActionAnimations.get(0)?.();
      moveGenerations.set(0, (moveGenerations.get(0) ?? 0) + 1);
      activeAnimations.get(0)?.finish();
      place(mesh, tile);
    },

    syncDrones(drones) {
      // The original Drone remains visible at its final position after its Run ends.
      mesh.isVisible = drones.some(drone => drone.id === 0);
      const liveIds = new Set(drones.filter(drone => drone.id !== 0 && drone.status === "running").map(drone => drone.id));
      for (const [id, child] of childMeshes) {
        if (!liveIds.has(id)) {
          moveGenerations.set(id, (moveGenerations.get(id) ?? 0) + 1);
          activeActionAnimations.get(id)?.();
          activeAnimations.get(id)?.finish();
          child.dispose();
          childMeshes.delete(id);
        }
      }
      for (const drone of drones) {
        if (drone.id === 0 || drone.status !== "running") continue;
        if (moveQueues.has(drone.id)) continue;
        ensureChildMesh(drone.id, drone.position);
      }
    },

    moveDroneTo(droneId, from, target, durationMs, signal) {
      const child = ensureChildMesh(droneId, from);
      if (!child) return Promise.resolve();
      // Consecutive commands for one Drone queue; other Drones continue independently.
      return animateTo(droneId, child, target, durationMs, signal);
    },

    moveTo(target, durationMs, signal) {
      return animateTo(0, mesh, target, durationMs, signal);
    },

    playButcher(effect, signal) {
      return playButcher(0, mesh, effect, signal);
    },

    playDroneButcher(droneId, effect, signal) {
      const child = ensureChildMesh(droneId, effect.returnTo);
      return child ? playButcher(droneId, child, effect, signal) : Promise.resolve();
    },

    playEffect(effect, signal, speedMultiplier = 1) {
      if (effect.kind === "butcher") return Promise.resolve();
      return animateAction(0, mesh, signal, speedMultiplier);
    },

    playDroneEffect(droneId, effect, signal, speedMultiplier = 1) {
      if (effect.kind === "butcher") return Promise.resolve();
      const child = ensureChildMesh(droneId, "at" in effect ? effect.at : [0, 0]);
      return child ? animateAction(droneId, child, signal, speedMultiplier) : Promise.resolve();
    },

    dispose() {
      disposed = true;
      activeAnimations.forEach(animation => animation.finish());
      activeActionAnimations.forEach(finish => finish());
      activeAnimations.clear();
      activeActionAnimations.clear();
      moveQueues.clear();
      moveGenerations.clear();
      childMeshes.forEach(child => child.dispose());
      childMeshes.clear();
    },
  };
}
