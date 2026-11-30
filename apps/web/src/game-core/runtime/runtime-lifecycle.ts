/** The slice of PythonRuntimeController that the React lifecycle needs. */
export interface ManagedRuntime {
  preload(): Promise<void>;
  stop(): void;
  dispose(): void;
}

export type Scheduler = Readonly<{
  setTimeout: (callback: () => void, ms: number) => unknown;
  clearTimeout: (handle: unknown) => void;
}>;

/**
 * Ties a runtime to a component's mount/unmount. `mount()` starts the background preload and returns
 * the cleanup function. Cleanup stops the running program immediately but defers disposing the worker
 * to the next macrotask; a re-mount in between (React Strict Mode's simulated unmount/remount reuses
 * the same instance) cancels the disposal, so exactly one worker is ever created and kept.
 */
export function createRuntimeLifecycle(
  runtime: ManagedRuntime,
  scheduler: Scheduler = { setTimeout: (callback, ms) => setTimeout(callback, ms), clearTimeout: handle => clearTimeout(handle as ReturnType<typeof setTimeout>) },
): { mount(): () => void } {
  let pendingDispose: unknown = null;
  return {
    mount() {
      if (pendingDispose !== null) {
        scheduler.clearTimeout(pendingDispose);
        pendingDispose = null;
      }
      // A failed preload is reported through the runtime status; Run or Retry tries again.
      runtime.preload().catch(() => undefined);
      return () => {
        runtime.stop();
        pendingDispose = scheduler.setTimeout(() => {
          pendingDispose = null;
          runtime.dispose();
        }, 0);
      };
    },
  };
}
