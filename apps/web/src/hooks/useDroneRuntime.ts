import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { DroneRenderer } from "../adapters/babylon-drone-renderer.ts";
import {
  DEFAULT_FARM_BOUNDS, DroneController, FarmState, ProgressionState,
  type ApiDescriptor, type FarmSnapshot, type ProgressionSnapshot,
} from "../game-core/index.ts";
import type { EffectAnimator } from "../game-core/api/game-animator.ts";
import type { PythonApiManifest } from "../game-core/api/api-types.ts";
import { createRuntimeLifecycle } from "../game-core/runtime/runtime-lifecycle.ts";
import { PythonRuntimeController, type PythonExecutionSnapshot, type PythonRuntimeSnapshot } from "../game-core/runtime/python-runtime-controller.ts";

/** Short action-effect pacing; FarmScene now reflects committed farm snapshots as models. */
const EFFECT_PACING_MS = 200;

function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise(resolve => {
    if (signal.aborted) return resolve();
    const done = () => { clearTimeout(timer); signal.removeEventListener("abort", done); resolve(); };
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done, { once: true });
  });
}

/**
 * Owns the persistent game state (drone, farm, progression) and the Python execution controller.
 * Pyodide lives in a Worker; Game Core handles every action here, so each Python call resumes
 * only after its animation completes. State outlives individual Runs.
 */
export function useDroneRuntime() {
  const rendererRef = useRef<DroneRenderer | null>(null);

  const [runtime] = useState(() => {
    const drone = new DroneController(DEFAULT_FARM_BOUNDS);
    // TEMPORARY SANDBOX INVENTORY: enough stock to exercise every plant and consumable without grinding.
    // Replace with the balanced TFWR starting economy when research costs and crop costs are verified.
    const farm = new FarmState(DEFAULT_FARM_BOUNDS, {
      hay: 20_000, wood: 20_000, carrot: 20_000, pumpkin: 5_000, cactus: 1_000,
      gold: 1_000, bone: 1_000, power: 1_000, water: 1_000, fertilizer: 1_000, "weird-substance": 1_000,
    });
    const progression = new ProgressionState();
    const animator: EffectAnimator = {
      moveTo: (target, durationMs, signal, options) =>
        rendererRef.current?.moveTo(target, durationMs, signal, options) ?? Promise.resolve(),
      playEffect: (_effect, signal) => wait(EFFECT_PACING_MS, signal),
    };
    return { drone, farm, progression, execution: new PythonRuntimeController({ drone, farm, progression, animator }) };
  });

  const snapshot: PythonExecutionSnapshot = useSyncExternalStore(runtime.execution.subscribe, runtime.execution.getSnapshot);
  const pythonRuntime: PythonRuntimeSnapshot = useSyncExternalStore(runtime.execution.subscribeRuntime, runtime.execution.getRuntimeSnapshot);
  const farm: FarmSnapshot = useSyncExternalStore(runtime.farm.subscribe, runtime.farm.getSnapshot);
  const progression: ProgressionSnapshot = useSyncExternalStore(runtime.progression.subscribe, runtime.progression.getSnapshot);
  const apis: readonly ApiDescriptor[] = useMemo(
    () => runtime.execution.core.describeApis(),
    // Unlock state lives in ProgressionState; re-describe whenever its snapshot changes.
    [runtime, progression],
  );

  const manifest: PythonApiManifest = useMemo(() => runtime.execution.core.registry.pythonManifest(), [runtime]);

  const attachRenderer = useCallback((renderer: DroneRenderer | null) => {
    rendererRef.current = renderer;
    renderer?.snapTo(runtime.drone.position);
  }, [runtime]);

  const run = useCallback((source: string) => runtime.execution.run(source), [runtime]);
  const step = useCallback((source?: string) => runtime.execution.step(source), [runtime]);
  const stop = useCallback(() => runtime.execution.stop(), [runtime]);
  /** Stand-in for lesson completion until lessons exist: unlocks a research node (parents first). */
  const unlockNode = useCallback((nodeId: string) => runtime.progression.unlock(nodeId), [runtime]);

  // Keep one lifecycle instance across Strict Mode's simulated cleanup/setup cycle.
  // Creating it inside the effect would give the second mount a different timer owner,
  // allowing the first instance to dispose the worker after the second has reused it.
  const [lifecycle] = useState(() => createRuntimeLifecycle(runtime.execution));
  useEffect(() => lifecycle.mount(), [lifecycle]);

  const retryPython = useCallback(() => { runtime.execution.preload().catch(() => undefined); }, [runtime]);

  return { snapshot, pythonRuntime, retryPython, farm, progression, apis, manifest, attachRenderer, run, step, stop, unlockNode };
}
