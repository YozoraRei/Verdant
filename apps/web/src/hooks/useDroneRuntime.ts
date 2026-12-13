import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { DroneRenderer } from "../adapters/babylon-drone-renderer.ts";
import {
  DEFAULT_FARM_BOUNDS, DroneController, FarmState, ProgressionState, RESEARCH_NODES,
  type ApiDescriptor, type FarmSnapshot, type ProgressionSnapshot, WorldTickController,
} from "../game-core/index.ts";
import type { EffectAnimator } from "../game-core/api/game-animator.ts";
import type { PythonApiManifest } from "../game-core/api/api-types.ts";
import { createRuntimeLifecycle } from "../game-core/runtime/runtime-lifecycle.ts";
import { PythonRuntimeController, type PythonExecutionSnapshot, type PythonRuntimeSnapshot } from "../game-core/runtime/python-runtime-controller.ts";

/** Fallback pacing for effects without a dedicated visual animation in FarmScene. */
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
 * Owns the persistent game state (Drone fleet, farm, progression) and the Python execution controller.
 * One Pyodide Worker hosts all cooperative Drone tasks; Game Core handles every action here.
 * A Drone resumes after its own API animation, while other ready Drone tasks keep progressing.
 * State outlives individual Runs.
 */
export function useDroneRuntime() {
  const rendererRef = useRef<DroneRenderer | null>(null);

  const [runtime] = useState(() => {
    const drone = new DroneController(DEFAULT_FARM_BOUNDS);
    // Developer-only sandbox is opt-in; normal sessions start with a small, playable research budget.
    const sandboxMode = typeof window !== "undefined"
      && new URLSearchParams(window.location.search).get("sandbox") === "1";
    const farm = new FarmState(DEFAULT_FARM_BOUNDS, sandboxMode ? {
      hay: 20_000, wood: 20_000, carrot: 20_000, rice: 20_000, pumpkin: 5_000, cactus: 1_000,
      gold: 1_000, bone: 1_000, power: 1_000, water: 1_000, fertilizer: 1_000, "weird-substance": 1_000,
    } : { hay: 200 });
    const progression = new ProgressionState(
      sandboxMode ? RESEARCH_NODES.map(node => node.id) : undefined,
    );
    const worldClock = new WorldTickController(() => farm.advanceRealtimeTick());
    const animator: EffectAnimator = {
      moveTo: (target, durationMs, signal, options) =>
        rendererRef.current?.moveTo(target, durationMs, signal, options) ?? Promise.resolve(),
      moveDroneTo: (droneId, from, target, durationMs, signal, options) =>
        rendererRef.current?.moveDroneTo(droneId, from, target, durationMs, signal, options) ?? Promise.resolve(),
      playDroneButcher: (droneId, effect, signal) =>
        rendererRef.current?.playDroneButcher?.(droneId, effect, signal) ?? wait(EFFECT_PACING_MS, signal),
      playDroneEffect: (droneId, effect, signal) => effect.kind === "plant" || effect.kind === "build"
        ? rendererRef.current?.playDroneEffect?.(droneId, effect, signal) ?? wait(EFFECT_PACING_MS, signal)
        : wait(EFFECT_PACING_MS, signal),
      playEffect: (effect, signal) => effect.kind === "butcher"
        ? rendererRef.current?.playButcher(effect, signal) ?? wait(EFFECT_PACING_MS, signal)
        : effect.kind === "plant" || effect.kind === "build"
          ? rendererRef.current?.playEffect?.(effect, signal) ?? wait(EFFECT_PACING_MS, signal)
          : wait(EFFECT_PACING_MS, signal),
    };
    return { drone, farm, progression, worldClock, sandboxMode, execution: new PythonRuntimeController({ drone, farm, progression, animator }) };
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

  const run = useCallback((source: string, modules?: Readonly<Record<string, string>>) => runtime.execution.run(source, { modules }), [runtime]);
  const step = useCallback((source?: string, modules?: Readonly<Record<string, string>>) => runtime.execution.step(source, modules), [runtime]);
  const stop = useCallback(() => runtime.execution.stop(), [runtime]);
  /** Stand-in for lesson completion until lessons exist: unlocks a research node (parents first). */
  const unlockNode = useCallback((nodeId: string) => runtime.execution.core.unlockResearch(nodeId), [runtime]);

  // Keep one lifecycle instance across Strict Mode's simulated cleanup/setup cycle.
  // Creating it inside the effect would give the second mount a different timer owner,
  // allowing the first instance to dispose the worker after the second has reused it.
  const [lifecycle] = useState(() => createRuntimeLifecycle(runtime.execution));
  useEffect(() => {
    let previousResetVersion = runtime.farm.resetVersion;
    return runtime.farm.subscribe(() => {
      const nextResetVersion = runtime.farm.resetVersion;
      if (nextResetVersion !== previousResetVersion) {
        runtime.worldClock.reset();
        rendererRef.current?.snapTo(runtime.drone.position);
      }
      previousResetVersion = nextResetVersion;
    });
  }, [runtime]);

  useEffect(() => {
    const clock = runtime.worldClock;
    let frameId = 0;
    let previousTimestamp: number | null = null;

    const onFrame = (timestamp: number) => {
      if (document.visibilityState === "visible") {
        if (previousTimestamp !== null) clock.advanceFrame(timestamp - previousTimestamp);
        previousTimestamp = timestamp;
        runtime.farm.setRenderInterpolationAlpha(clock.interpolationAlpha);
      } else {
        previousTimestamp = null;
        clock.reset();
        runtime.farm.setRenderInterpolationAlpha(0);
      }
      frameId = requestAnimationFrame(onFrame);
    };
    const onVisibilityChange = () => {
      // Do not simulate offline time or perform a large catch-up when a hidden tab becomes visible.
      previousTimestamp = null;
      clock.reset();
      runtime.farm.setRenderInterpolationAlpha(0);
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    frameId = requestAnimationFrame(onFrame);
    const unmountRuntime = lifecycle.mount();
    return () => {
      cancelAnimationFrame(frameId);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      clock.reset();
      unmountRuntime();
    };
  }, [lifecycle, runtime]);

  const retryPython = useCallback(() => { runtime.execution.preload().catch(() => undefined); }, [runtime]);

  return { snapshot, pythonRuntime, retryPython, farm, farmState: runtime.farm, progression, sandboxMode: runtime.sandboxMode, apis, manifest, attachRenderer, run, step, stop, unlockNode };
}
