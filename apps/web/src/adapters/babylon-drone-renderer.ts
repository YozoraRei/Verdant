import { Color3, MeshBuilder, StandardMaterial, type AbstractMesh, type Observer, type Scene } from "@babylonjs/core";
import type { DroneAnimator, Position } from "../game-core/index.ts";
import type { DroneSnapshot } from "../game-core/drone/drone-manager.ts";
import type { ActionEffect } from "../game-core/api/api-types.ts";

type DroneActionEffect = Exclude<ActionEffect, { kind: "move" }>;

export type TileToWorld = (tile: Position) => Readonly<{ x: number; y: number }>;

export interface DroneRenderer extends DroneAnimator {
  snapTo(tile: Position): void;
  syncDrones(drones: readonly DroneSnapshot[]): void;
  moveDroneTo(droneId: number, from: Position, target: Position, durationMs: number, signal: AbortSignal, options?: Readonly<{ wrapped?: boolean }>): Promise<void>;
  playEffect?(effect: DroneActionEffect, signal: AbortSignal): Promise<void>;
  playDroneEffect?(droneId: number, effect: DroneActionEffect, signal: AbortSignal): Promise<void>;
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
): DroneRenderer {
  let disposed = false;
  const childMeshes = new Map<number, AbstractMesh>();
  const moveQueues = new Map<number, Promise<void>>();
  const moveGenerations = new Map<number, number>();
  const activeAnimations = new Map<number, ActiveAnimation>();
  const activeActionAnimations = new Map<number, () => void>();
  const hatMeshes = new Map<number, AbstractMesh[]>();

  const setHat = (id: number, target: AbstractMesh, hat: "straw-hat" | "dinosaur-hat") => {
    hatMeshes.get(id)?.forEach(part => { part.material?.dispose(); part.dispose(); });
    const parts: AbstractMesh[] = [];
    const scene = target.getScene();
    const make = (name: string, diameter: number, height: number, z: number, color: string) => {
      const part = MeshBuilder.CreateCylinder(name, { diameter, height, tessellation: 8 }, scene);
      const surface = new StandardMaterial(name + "-material", scene);
      surface.diffuseColor = Color3.FromHexString(color);
      surface.emissiveColor = Color3.FromHexString(color).scale(0.12);
      surface.specularColor = Color3.Black();
      part.material = surface;
      part.parent = target;
      part.position.y = z;
      part.isPickable = false;
      parts.push(part);
    };
    if (hat === "straw-hat") {
      make("drone-hat-straw-brim-" + id, 0.66, 0.055, -0.16, "#d9ad4f");
      make("drone-hat-straw-crown-" + id, 0.34, 0.22, -0.29, "#efcf78");
    } else {
      make("drone-hat-dinosaur-cap-" + id, 0.58, 0.11, -0.17, "#398d55");
      for (let spike = 0; spike < 3; spike += 1) {
        const part = MeshBuilder.CreateCylinder("drone-hat-dinosaur-spike-" + id + "-" + spike, { diameterTop: 0, diameterBottom: 0.16, height: 0.22, tessellation: 5 }, scene);
        const surface = new StandardMaterial("drone-hat-dinosaur-spike-material-" + id + "-" + spike, scene);
        surface.diffuseColor = Color3.FromHexString("#b6d66c");
        surface.emissiveColor = Color3.FromHexString("#b6d66c").scale(0.12);
        surface.specularColor = Color3.Black();
        part.material = surface;
        part.parent = target;
        part.position.set((spike - 1) * 0.16, -0.31, 0);
        part.isPickable = false;
        parts.push(part);
      }
    }
    hatMeshes.set(id, parts);
  };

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
      // Every newly spawned Drone starts with the default straw hat.
      setHat(id, child, "straw-hat");
    }
    return child;
  };

  // The root Drone also starts with a straw hat before any change-hat action runs.
  setHat(0, mesh, "straw-hat");

  const animateAction = (id: number, targetMesh: AbstractMesh, signal: AbortSignal): Promise<void> => {
    if (signal.aborted || disposed) return Promise.resolve();
    const startZ = targetMesh.position.z;
    const diveZ = -0.38;
    // Keep the same 200ms action pacing used before the dedicated visual animation.
    const downDuration = 65;
    const holdDuration = 25;
    const upDuration = 110;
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

  const animateTo = (id: number, targetMesh: AbstractMesh, target: Position, durationMs: number, signal: AbortSignal, wrappedFrom?: Position): Promise<void> => {
    const generation = moveGenerations.get(id) ?? 0;
    const previous = moveQueues.get(id) ?? Promise.resolve();
    let queued!: Promise<void>;
    queued = previous.catch(() => undefined).then(() => {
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

        const wrappedDelta = wrappedFrom
          ? {
              x: target[0] - wrappedFrom[0] > 1 ? -1 : wrappedFrom[0] - target[0] > 1 ? 1 : 0,
              y: target[1] - wrappedFrom[1] > 1 ? -1 : wrappedFrom[1] - target[1] > 1 ? 1 : 0,
            }
          : { x: 0, y: 0 };
        const isWrapped = wrappedDelta.x !== 0 || wrappedDelta.y !== 0;
        const edgeOut = isWrapped
          ? tileToWorld([wrappedFrom![0] + wrappedDelta.x * 0.5, wrappedFrom![1] + wrappedDelta.y * 0.5])
          : null;
        const edgeIn = isWrapped
          ? tileToWorld([target[0] - wrappedDelta.x * 0.5, target[1] - wrappedDelta.y * 0.5])
          : null;
        observer = scene.onBeforeRenderObservable.add(() => {
          // Clamp long background-tab frames so returning to the scene cannot cause a visible jump.
          elapsed += Math.max(0, Math.min(scene.getEngine().getDeltaTime(), 50));
          const progress = Math.min(1, elapsed / durationMs);
          let position: DroneAnimationPoint;
          if (isWrapped && edgeOut && edgeIn) {
            if (progress < 0.5) {
              position = interpolateDronePosition(start, { ...edgeOut, z: start.z }, progress * 2);
            } else {
              // Cross the farm boundary at the midpoint: never fly across the entire board.
              position = interpolateDronePosition({ ...edgeIn, z: start.z }, end, (progress - 0.5) * 2);
            }
          } else {
            position = interpolateDronePosition(start, end, progress);
          }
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
          hatMeshes.get(id)?.forEach(part => { part.material?.dispose(); part.dispose(); });
          hatMeshes.delete(id);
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

    moveDroneTo(droneId, from, target, durationMs, signal, options) {
      const child = ensureChildMesh(droneId, from);
      if (!child) return Promise.resolve();
      // Consecutive commands for one Drone queue; other Drones continue independently.
      return animateTo(droneId, child, target, durationMs, signal, options?.wrapped ? from : undefined);
    },

    moveTo(target, durationMs, signal, options) {
      // The root Drone receives the same wrapped flag as child Drones. Its current
      // world position is centered on a tile, so recover the logical source tile.
      const from: Position = [Math.round(mesh.position.x - 0.5), Math.round(mesh.position.y - 0.5)];
      return animateTo(0, mesh, target, durationMs, signal, options?.wrapped ? from : undefined);
    },



    playEffect(effect, signal) {
      if (effect.kind === "change-hat") { setHat(0, mesh, effect.hat); return Promise.resolve(); }
      if (effect.kind !== "plant") return Promise.resolve();
      return animateAction(0, mesh, signal);
    },

    playDroneEffect(droneId, effect, signal) {
      if (effect.kind === "change-hat") {
        const child = ensureChildMesh(droneId, effect.at);
        if (child) setHat(droneId, child, effect.hat);
        return Promise.resolve();
      }
      if (effect.kind !== "plant") return Promise.resolve();
      const child = ensureChildMesh(droneId, effect.at);
      return child ? animateAction(droneId, child, signal) : Promise.resolve();
    },

    dispose() {
      disposed = true;
      activeAnimations.forEach(animation => animation.finish());
      activeActionAnimations.forEach(finish => finish());
      activeAnimations.clear();
      activeActionAnimations.clear();
      moveQueues.clear();
      moveGenerations.clear();
      hatMeshes.forEach(parts => parts.forEach(part => { part.material?.dispose(); part.dispose(); }));
      hatMeshes.clear();
      childMeshes.forEach(child => child.dispose());
      childMeshes.clear();
    },
  };
}
