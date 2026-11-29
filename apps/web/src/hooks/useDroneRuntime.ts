import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { DroneRenderer } from "../adapters/babylon-drone-renderer.ts";
import {
  DEFAULT_FARM_BOUNDS, DroneController, ExecutionController,
  type DroneAnimator, type ExecutionSnapshot,
} from "../game-core/index.ts";

/**
 * Owns the (non-React) game-core objects for the lifetime of the app and
 * exposes the execution snapshot to React. Game state stays in game-core;
 * React only re-renders when the snapshot object changes.
 */
export function useDroneRuntime() {
  const rendererRef = useRef<DroneRenderer | null>(null);

  const [runtime] = useState(() => {
    const drone = new DroneController(DEFAULT_FARM_BOUNDS);
    // Forwards to whichever Babylon renderer is currently mounted. Without
    // one (scene not ready / unmounted) moves complete instantly.
    const animator: DroneAnimator = {
      moveTo: (target, durationMs, signal) => rendererRef.current?.moveTo(target, durationMs, signal) ?? Promise.resolve(),
    };
    return { drone, execution: new ExecutionController({ drone, animator }) };
  });

  const snapshot: ExecutionSnapshot = useSyncExternalStore(runtime.execution.subscribe, runtime.execution.getSnapshot);

  /** Passed to FarmScene; re-syncs the picture with the logical position on (re)mount. */
  const attachRenderer = useCallback((renderer: DroneRenderer | null) => {
    rendererRef.current = renderer;
    renderer?.snapTo(runtime.drone.position);
  }, [runtime]);

  const run = useCallback((source: string) => runtime.execution.run(source), [runtime]);
  const stop = useCallback(() => runtime.execution.stop(), [runtime]);

  useEffect(() => () => runtime.execution.stop(), [runtime]);

  return { snapshot, attachRenderer, run, stop };
}
