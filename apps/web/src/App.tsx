import FarmScene from "./components/FarmScene";

export default function App() {
  return (
    <main className="game-shell" aria-label="Verdant game">
      <section className="game-layer game-layer--world" aria-label="Farm world">
        <FarmScene />
      </section>
      <section
        className="game-layer game-layer--editor"
        data-layer="1"
        aria-label="Code editor placeholder"
      />
      <section
        className="game-layer game-layer--hud"
        data-layer="2"
        aria-label="HUD placeholder"
      />
    </main>
  );
}
