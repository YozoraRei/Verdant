import { Component, Suspense, lazy, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import CodeEditorWindow, { type EditorFile } from "./components/CodeEditorWindow";
import InfoWindow from "./components/InfoWindow";
import FarmFeatureLayer from "./components/FarmFeatureLayer";
import InventoryBar from "./components/InventoryBar";
import FairyLayer from "./components/FairyLayer";
import { useDroneRuntime } from "./hooks/useDroneRuntime";
import { afterNextPaint, dismissBootScreen } from "./boot";
import { authStore, useAuth } from "./auth/index.ts";
import { entryButton } from "./auth/entry-button.ts";
import { supabase } from "./auth/supabase-client.ts";
import { loadGuestData, loadPlayerData, saveGuestScripts, saveGuestState, savePlayerScripts, savePlayerState } from "./auth/player-data.ts";

/**
 * The Babylon.js scene is the largest dependency, so it loads as its own chunk instead of blocking the
 * first React render. The Python worker starts in parallel (useDroneRuntime), and the entry overlay
 * reports each part as ready only when it really is (`onSceneReady`, `pythonRuntime.status`).
 */
async function loadFarmScene() {
  const module = await import("./components/FarmScene");
  // Scene construction is synchronous and heavy: let the overlay paint first so the page never looks frozen on a blank screen.
  await afterNextPaint();
  return module;
}

/** Turns a failed scene chunk download or a failed WebGL/engine setup into state, instead of unmounting the whole app. */
class SceneBoundary extends Component<{ onError: (error: Error) => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: unknown) { this.props.onError(error instanceof Error ? error : new Error(String(error))); }
  render() { return this.state.failed ? null : this.props.children; }
}



export default function App() {
  const [files, setFiles] = useState<EditorFile[]>([]);
  const [playerDataReady, setPlayerDataReady] = useState(false);
  const [playerDataError, setPlayerDataError] = useState<string | null>(null);
  const [workspaceTransform, setWorkspaceTransform] = useState({ x: 0, y: 0, scale: 0.35 });
  const workspaceTransformRef = useRef(workspaceTransform);
  const [farmFeatureOpen, setFarmFeatureOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [hasEntered, setHasEntered] = useState(false);
  const [entryVisible, setEntryVisible] = useState(true);
  const [sceneReady, setSceneReady] = useState(false);
  const [sceneError, setSceneError] = useState<string | null>(null);
  const [FarmScene] = useState(() => lazy(loadFarmScene));
  const [loginRequested, setLoginRequested] = useState(false);
  const auth = useAuth();
  // Stable booleans (not the user/session objects) so token refreshes never re-run the entry effects below.
  const signedIn = auth.guest || (auth.user !== null && auth.profile !== null);
  const zIndex = useRef(1);
  const { snapshot, pythonRuntime, retryPython, farm, farmState, progression, progressionState, apis, manifest, attachRenderer, run, step, stop, unlockNode } = useDroneRuntime();
  const [runFileId, setRunFileId] = useState<string | null>(null);
  const executionBusy = snapshot.state === "running" || snapshot.state === "loading" || snapshot.state === "paused";

  const loadingProgress = Math.round((sceneReady ? 50 : 0) + Math.max(0, Math.min(100, pythonRuntime.progress)) * 0.5);

  // Load account-owned resources, progression and scripts before allowing entry.
  useEffect(() => {
    let cancelled = false;
    if (auth.guest) {
      const data = loadGuestData();
      farmState.restoreInventory(data.inventory);
      progressionState.restoreUnlockedNodes(data.unlocked_nodes);
      setFiles(data.scripts);
      setPlayerDataReady(true);
      setPlayerDataError(null);
      return () => { cancelled = true; };
    }
    if (!auth.user || !auth.profile || !supabase) {
      setPlayerDataReady(false);
      return () => { cancelled = true; };
    }
    setPlayerDataReady(false);
    setPlayerDataError(null);
    void loadPlayerData().then(data => {
      if (cancelled) return;
      farmState.restoreInventory(data.inventory);
      progressionState.restoreUnlockedNodes(data.unlocked_nodes);
      setFiles(data.scripts.length ? data.scripts : [{ id: "main", name: "main", code: "", x: 48, y: 64, width: 680, height: 960, minimized: false, zIndex: 1 }]);
      setPlayerDataReady(true);
    }).catch(error => {
      if (cancelled) return;
      setPlayerDataError(error instanceof Error ? error.message : "Could not load player data.");
    });
    return () => { cancelled = true; };
  }, [auth.user?.id, auth.profile?.id, auth.guest, farmState, progressionState]);

  // Debounced account persistence. Guest data remains local and is never sent to account tables.
  useEffect(() => {
    if (!playerDataReady) return;
    if (auth.guest) {
      const timer = window.setTimeout(() => saveGuestState(farm.inventory, [...progression.unlocked]), 500);
      return () => window.clearTimeout(timer);
    }
    if (!auth.user || !supabase) return;
    const timer = window.setTimeout(() => {
      void savePlayerState(farm.inventory, [...progression.unlocked]).catch(error => setPlayerDataError(error instanceof Error ? error.message : "Could not save player state."));
    }, 900);
    return () => window.clearTimeout(timer);
  }, [playerDataReady, auth.guest, auth.user?.id, farm.inventory, progression]);

  useEffect(() => {
    if (!playerDataReady) return;
    if (auth.guest) {
      const timer = window.setTimeout(() => saveGuestScripts(files), 500);
      return () => window.clearTimeout(timer);
    }
    if (!auth.user || !supabase) return;
    const timer = window.setTimeout(() => {
      void savePlayerScripts(files).catch(error => setPlayerDataError(error instanceof Error ? error.message : "Could not save scripts."));
    }, 900);
    return () => window.clearTimeout(timer);
  }, [playerDataReady, auth.guest, auth.user?.id, files]);

  // The entry overlay is now in the DOM: remove the static boot screen from index.html once it has painted.
  useEffect(() => { void dismissBootScreen(); }, []);

  const loadFailed = pythonRuntime.status === "error" || sceneError !== null;

  useEffect(() => {
    if (loadFailed || !signedIn) {
      setLoginRequested(false);
      return;
    }
    if (!loginRequested || !sceneReady || pythonRuntime.status !== "ready" || !playerDataReady) return;
    setHasEntered(true);
  }, [loginRequested, loadFailed, signedIn, sceneReady, pythonRuntime.status, playerDataReady]);

  // Hide the overlay after its leave animation. Separate from the effect above so later state changes cannot cancel it.
  useEffect(() => {
    if (!hasEntered) return;
    const timeout = window.setTimeout(() => setEntryVisible(false), 850);
    return () => window.clearTimeout(timeout);
  }, [hasEntered]);

  // Coming back from Google: the player already asked to play, so enter without a second click.
  useEffect(() => {
    if (signedIn && authStore.takeReturnFromSignIn()) setLoginRequested(true);
  }, [signedIn]);

  // Signed out (or the session could not be refreshed) while playing: return to the login screen.
  useEffect(() => {
    if (hasEntered && auth.configured && !auth.loading && auth.user === null && !auth.guest) window.location.reload();
  }, [hasEntered, auth.configured, auth.loading, auth.user, auth.guest]);

  const entry = entryButton({ loadFailed, loginRequested, auth });
  const guestAvailable = !loadFailed && !auth.loading && !auth.signingIn && !auth.user;
  const onEntryClick = () => {
    if (entry.action === "retry-load") retryLoading();
    else if (entry.action === "login") auth.login();
    else if (entry.action === "retry-profile") auth.retryProfile();
    else if (entry.action === "enter") setLoginRequested(true);
  };
  const playerName = auth.profile?.display_name ?? auth.profile?.email ?? auth.user?.email ?? "your Google account";

  /** A Python failure retries in place; a scene failure reloads the page (nothing is lost before login, and a failed chunk is fetched fresh). */
  const retryLoading = () => {
    if (sceneError !== null) window.location.reload();
    else retryPython();
  };

  /** Only scripts reachable through `import` are sent, so unrelated open files never break a run. */
  const modulesFor = (entryId: string) => {
    const byName = new Map(files.filter(file => file.id !== entryId && /^[A-Za-z_]\w*$/.test(file.name)).map(file => [file.name, file.code] as const));
    const importsOf = (code: string): string[] => [...code.matchAll(/^[ \t]*(?:from[ \t]+([A-Za-z_]\w*)[ \t]+import\b|import[ \t]+([A-Za-z_]\w*(?:[ \t]*,[ \t]*[A-Za-z_]\w*)*))/gm)]
      .flatMap(match => (match[1] ?? match[2] ?? "").split(",").map(name => name.trim()));
    const needed: Record<string, string> = {};
    const queue = importsOf(files.find(file => file.id === entryId)?.code ?? "");
    for (let name = queue.shift(); name !== undefined; name = queue.shift()) {
      const code = byName.get(name);
      if (code === undefined || name in needed) continue;
      needed[name] = code;
      queue.push(...importsOf(code));
    }
    return needed;
  };

  const runFile = (id: string, source: string) => {
    setRunFileId(id);
    void run(source, modulesFor(id));
  };

  const stepFile = (id: string, source: string) => {
    if (snapshot.state === "paused") step();
    else { setRunFileId(id); step(source, modulesFor(id)); }
  };

  const updateFile = (id: string, patch: Partial<EditorFile>) => {
    if (patch.name !== undefined) {
      const name = patch.name.trim();
      if (!/^[A-Za-z_]\w*$/.test(name) || files.some(file => file.id !== id && file.name === name)) return;
      patch = { ...patch, name };
    }
    setFiles(current => current.map(file => file.id === id ? { ...file, ...patch } : file));
  };
  const focusFile = (id: string) => {
    zIndex.current += 1;
    updateFile(id, { zIndex: zIndex.current });
  };
  const createFile = useCallback(() => {
    const id = `script-${Date.now()}`;
    zIndex.current += 1;
    setFiles(current => {
      const rect = document.querySelector(".workspace-layer")?.getBoundingClientRect();
      const viewportWidth = rect?.width ?? window.innerWidth;
      const viewportHeight = rect?.height ?? window.innerHeight;
      const transform = workspaceTransformRef.current;
      const number = current.length + 1;
      const offset = (current.length % 4) * 28;
      const minX = (16 - transform.x) / transform.scale;
      const minY = (16 - transform.y) / transform.scale;
      const maxX = (viewportWidth - transform.x) / transform.scale - 696;
      const maxY = (viewportHeight - transform.y) / transform.scale - 976;
      const centeredX = (viewportWidth / 2 - transform.x) / transform.scale - 340 + offset;
      const centeredY = (viewportHeight / 2 - transform.y) / transform.scale - 480 + offset;
      const x = Math.max(minX, Math.min(centeredX, Math.max(minX, maxX)));
      const y = Math.max(minY, Math.min(centeredY, Math.max(minY, maxY)));
      return [...current, {
        id, name: `script${number}`, code: "",
        x, y, width: 680, height: 960, minimized: false, zIndex: zIndex.current,
      }];
    });
  }, []);
  const closeFile = (id: string) => {
    if (id === runFileId && executionBusy) stop();
    setFiles(current => current.filter(file => file.id !== id));
  };

  const commitWorkspaceTransform = (next: typeof workspaceTransform) => {
    workspaceTransformRef.current = next;
    setWorkspaceTransform(next);
  };
  const onScenePan = (deltaX: number, deltaY: number) => {
    const current = workspaceTransformRef.current;
    commitWorkspaceTransform({ ...current, x: current.x + deltaX, y: current.y + deltaY });
  };
  const onSceneZoom = (factor: number, anchorClientX: number, anchorClientY: number) => {
    const current = workspaceTransformRef.current;
    const nextScale = Math.max(0.05, Math.min(1.12, current.scale * factor));
    const rect = document.querySelector(".game-shell")?.getBoundingClientRect();
    if (!rect) return;

    // Use the screen position of Babylon's camera target as the shared zoom pivot.
    const anchorX = anchorClientX - rect.left;
    const anchorY = anchorClientY - rect.top;
    const ratio = nextScale / current.scale;
    commitWorkspaceTransform({
      scale: nextScale,
      x: anchorX - (anchorX - current.x) * ratio,
      y: anchorY - (anchorY - current.y) * ratio,
    });
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "n") {
        event.preventDefault();
        createFile();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [createFile]);

  return (
    <main className="game-shell" aria-label="Verdant game">
      <div className={`game-content${hasEntered ? " is-entered" : ""}`}>
      <section className="game-layer game-layer--world" aria-label="Farm world">
        <SceneBoundary onError={error => { console.error("[verdant] 3D world failed to start", error); setSceneError(error.message || "The 3D world could not start."); }}>
          <Suspense fallback={null}>
            <FarmScene farm={farm} farmState={farmState} drones={snapshot.drones} onDroneRenderer={attachRenderer} onSceneReady={setSceneReady} onScenePan={onScenePan} onSceneZoom={onSceneZoom} />
          </Suspense>
        </SceneBoundary>
      </section>
      {!farmFeatureOpen && <nav className="workspace-toolbar" aria-label="Workspace tools">
        <button className="workspace-toolbar__button" type="button" aria-label="New file" title="New file" onClick={createFile}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg></button>
        <button className={["workspace-toolbar__button", infoOpen ? "is-active" : ""].filter(Boolean).join(" ")} type="button" aria-label="Information" title="Information" aria-expanded={infoOpen} onClick={() => setInfoOpen(current => !current)}><span className="workspace-toolbar__info-glyph" aria-hidden="true">i</span></button>
        <button className={["workspace-toolbar__button", farmFeatureOpen ? "is-active" : ""].filter(Boolean).join(" ")} type="button" aria-label="Farm features" title="Farm features" aria-expanded={farmFeatureOpen} onClick={() => setFarmFeatureOpen(current => !current)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21v-9M12 15c-5 0-8-3-8-8 5 0 8 0 8 8ZM12 12c0-5 3-8 8-8 0 5-3 8-8 8Z" /></svg></button>
        
      </nav>}
      {infoOpen && <InfoWindow onClose={() => setInfoOpen(false)} onFocus={() => {}} />}
      <InventoryBar amounts={farm.inventory} />
      <section className="workspace-layer" aria-label="Code workspace">
        <div className="workspace-world" style={{ transform: `translate(${workspaceTransform.x}px, ${workspaceTransform.y}px) scale(${workspaceTransform.scale})` }}>
          {files.map(file => <CodeEditorWindow key={file.id} file={file} scale={workspaceTransform.scale} execution={file.id === runFileId ? snapshot : null} apis={apis} manifest={manifest} pythonRuntime={pythonRuntime} onRetryPython={retryPython} executionBusy={executionBusy} onChange={updateFile} onClose={closeFile} onFocus={focusFile} onRun={runFile} onStop={stop} onStep={stepFile} />)}
        </div>
      </section>
      {farmFeatureOpen && <FarmFeatureLayer onClose={() => setFarmFeatureOpen(false)} progression={progression} onUnlock={unlockNode} />}
      </div>
      {hasEntered && <FairyLayer />}
      {(entryVisible || (auth.guest && !loginRequested)) && <div className={`entry-overlay${hasEntered ? " is-leaving" : ""}`} aria-label="Verdant welcome screen">
        <section className="entry-login" aria-labelledby="entry-title">
          <div className="entry-login__brand">VERDANT</div>
          <div className="entry-login__eyebrow">A WORLD TO GROW</div>
          <h1 id="entry-title">Welcome back</h1>
          <p className="entry-login__description">Your little world is waiting. Step inside and let it grow.</p>
          <div className="entry-login__divider" />
          <div className="entry-login__actions"><button className="entry-login__button" type="button" disabled={entry.disabled} onClick={onEntryClick}>{entry.label}</button>{auth.user && <button className="entry-login__logout-button" type="button" aria-label="Log out" title="Log out" onClick={() => void auth.logout()}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 4H5v16h5M15 8l4 4-4 4M19 12H9" /></svg></button>}</div>
          <button className="entry-login__guest-button" type="button" disabled={!guestAvailable} aria-hidden={!guestAvailable} tabIndex={guestAvailable ? 0 : -1} style={{ visibility: guestAvailable ? "visible" : "hidden", pointerEvents: guestAvailable ? "auto" : "none" }} onClick={() => { auth.startGuest(); setLoginRequested(true); }}>{auth.guest ? "CONTINUE AS GUEST" : "SIGN IN AS GUEST"}</button>
          {auth.error !== null && <p className="entry-login__error" role="alert">{auth.error}</p>}
          {playerDataError !== null && <p className="entry-login__error" role="alert">Player data: {playerDataError}</p>}
          {auth.user && !playerDataReady && playerDataError === null && <p className="entry-login__note">Loading your saved world…</p>}
          <p className="entry-login__note">{auth.guest ? "Guest mode is local to this browser." : auth.user ? `Signed in as ${playerName}` : "Sign in with your Google account to play."}</p>
          <div className="entry-login__footer">GROW AT YOUR OWN PACE</div>
        </section>
        <section className="entry-loading" aria-label="Loading game">
          <div className="entry-loading__topline"><span>VERDANT / WORLD SYSTEM</span><span>BUILD 01</span></div>
          <div className="entry-loading__center">
            <div className="entry-loading__mark" aria-hidden="true">V</div>
            <div className="entry-loading__title">A quieter kind of world.</div>
            <div className="entry-loading__subtitle">{sceneError !== null ? sceneError : pythonRuntime.status === "error" ? (pythonRuntime.error ?? "Python runtime could not start.") : "Preparing your fields, tools and little possibilities."}</div>
          </div>
          <div className="entry-loading__bottom">
            <div className="entry-loading__status"><span>{sceneError !== null ? "3D WORLD FAILED TO START" : pythonRuntime.status === "error" ? "PYTHON INITIALIZATION FAILED" : !sceneReady && pythonRuntime.status !== "ready" ? "BUILDING WORLD & PYTHON RUNTIME" : !sceneReady ? "FINALIZING 3D WORLD" : pythonRuntime.status === "ready" ? "WORLD READY" : pythonRuntime.stage.toUpperCase()}</span><strong>{loadingProgress}%</strong></div>
            <div className="entry-loading__track"><div className="entry-loading__fill" style={{ width: `${loadingProgress}%` }} /></div>
            <div className="entry-loading__caption"><span>PLEASE WAIT</span><span>EVERYTHING STARTS WITH A SEED</span></div>
          </div>
        </section>
      </div>}
    </main>
  );
}
