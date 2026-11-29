import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { DroneRenderer } from "../adapters/babylon-drone-renderer.ts";
import {
  DEFAULT_FARM_BOUNDS, DroneController,
  type DroneAnimator,
} from "../game-core/index.ts";
import { PythonRuntimeController, type PythonExecutionSnapshot } from "../game-core/runtime/python-runtime-controller.ts";

/**
 * Owns the persistent farm state and the Python execution controller.
 * Pyodide lives in a Worker; game actions are handled here so each Python
 * call resumes only after the corresponding renderer animation completes.
 */
export function useDroneRuntime() {
  const rendererRef = useRef<DroneRenderer | null>(null);

  const [runtime] = useState(() => {
    const drone = new DroneController(DEFAULT_FARM_BOUNDS);
    const animator: DroneAnimator = {
      moveTo: (target, durationMs, signal, options) =>
        rendererRef.current?.moveTo(target, durationMs, signal, options) ?? Promise.resolve(),
    };
    return { drone, execution: new PythonRuntimeController({ drone, animator }) };
  });

  const snapshot: PythonExecutionSnapshot = useSyncExternalStore(
    runtime.execution.subscribe,
    runtime.execution.getSnapshot,
  );

  const attachRenderer = useCallback((renderer: DroneRenderer | null) => {
    rendererRef.current = renderer;
    renderer?.snapTo(runtime.drone.position);
  }, [runtime]);

  const run = useCallback((source: string) => runtime.execution.run(source), [runtime]);
  const stop = useCallback(() => runtime.execution.stop(), [runtime]);

  useEffect(() => () => runtime.execution.stop(), [runtime]);

  return { snapshot, attachRenderer, run, stop };
}
