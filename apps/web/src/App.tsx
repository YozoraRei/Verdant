import { useState } from "react";
import FarmScene, { type CameraBridge } from "./components/FarmScene";
import CodeEditorWindow from "./components/CodeEditorWindow";

export default function App() {
  const [cameraBridge, setCameraBridge] = useState<CameraBridge | null>(null);
  return (
    <main className="game-shell" aria-label="Verdant game">
      <section className="game-layer game-layer--world" aria-label="Farm world">
        <FarmScene onCameraBridge={setCameraBridge} />
      </section>
      <section className="game-layer game-layer--editor" data-layer="1" aria-label="Code editor">
        {cameraBridge && <CodeEditorWindow cameraBridge={cameraBridge} />}
      </section>
      <section className="game-layer game-layer--hud" data-layer="2" aria-label="HUD placeholder" />
    </main>
  );
}
