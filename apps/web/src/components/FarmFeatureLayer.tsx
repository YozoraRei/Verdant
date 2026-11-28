import { useEffect, useMemo, useState } from "react";
import "../styles/farm-feature.css";

type ResearchCategory = "Cultivation" | "Automation" | "Programming" | "Special";
type ResearchKind = "repeatable" | "one-time" | "extension" | "hidden";

type ResearchNode = {
  id: string;
  name: string;
  category: ResearchCategory;
  icon: string;
  kind: ResearchKind;
  description: string;
  upgrade?: string;
};

const NODES: ResearchNode[] = [
  { id: "Plant", name: "Plant", category: "Cultivation", icon: "✿", kind: "one-time", description: "Unlocks planting." },
  { id: "Grass", name: "Grass", category: "Cultivation", icon: "♧", kind: "repeatable", description: "Increases the yield of grass." },
  { id: "Trees", name: "Trees", category: "Cultivation", icon: "♣", kind: "repeatable", description: "Unlocks trees.", upgrade: "Increases the yield of bushes and trees." },
  { id: "Carrots", name: "Carrots", category: "Cultivation", icon: "♢", kind: "repeatable", description: "Till the soil and plant carrots.", upgrade: "Increases the yield and cost of carrots." },
  { id: "Watering", name: "Watering", category: "Cultivation", icon: "≋", kind: "repeatable", description: "Water the plants to make them grow faster.", upgrade: "Receive more water." },
  { id: "Sunflowers", name: "Sunflowers", category: "Cultivation", icon: "✺", kind: "repeatable", description: "Unlocks sunflowers and power.", upgrade: "Increases the power gained from sunflowers." },
  { id: "Pumpkins", name: "Pumpkins", category: "Cultivation", icon: "◉", kind: "repeatable", description: "Unlocks pumpkins.", upgrade: "Increases the yield and cost of pumpkins." },
  { id: "Fertilizer", name: "Fertilizer", category: "Cultivation", icon: "✧", kind: "repeatable", description: "Grow plants instantly.", upgrade: "Receive more fertilizer." },
  { id: "Polyculture", name: "Polyculture", category: "Cultivation", icon: "❀", kind: "repeatable", description: "Use companion planting to increase the yield.", upgrade: "Increases the yield multiplier of polyculture." },
  { id: "Cactus", name: "Cactus", category: "Cultivation", icon: "♠", kind: "repeatable", description: "Unlocks cactus.", upgrade: "Increases the yield and cost of cactus." },
  { id: "Dinosaurs", name: "Dinosaurs", category: "Cultivation", icon: "♜", kind: "repeatable", description: "Unlocks majestic ancient creatures.", upgrade: "Increases the yield and cost of dinosaurs." },
  { id: "Mazes", name: "Mazes", category: "Cultivation", icon: "⌘", kind: "repeatable", description: "Unlocks a maze with a treasure in the middle.", upgrade: "Increases the gold in treasure chests and the amount of weird substance needed to spawn a maze." },

  { id: "Speed", name: "Speed", category: "Automation", icon: "»", kind: "repeatable", description: "Increases the speed of both the drone and code execution." },
  { id: "Expand", name: "Expand", category: "Automation", icon: "↗", kind: "repeatable", description: "Expands the farm land and unlocks movement.", upgrade: "Expands the farm. This also clears the farm." },
  { id: "Expand_2", name: "Expand II", category: "Automation", icon: "⬈", kind: "extension", description: "A further expansion node in the same upgrade chain as Expand." },
  { id: "Megafarm", name: "Megafarm", category: "Automation", icon: "▦", kind: "repeatable", description: "Unlocks more drones.", upgrade: "Increases drone count further." },
  { id: "Auto_Unlock", name: "Auto Unlock", category: "Automation", icon: "⟳", kind: "one-time", description: "Automatically unlock things." },
  { id: "Simulation", name: "Simulation", category: "Automation", icon: "◷", kind: "one-time", description: "Test faster and under reproducible conditions." },

  { id: "Variables", name: "Variables", category: "Programming", icon: "x=", kind: "one-time", description: "Assign values to variables." },
  { id: "Operators", name: "Operators", category: "Programming", icon: "±", kind: "one-time", description: "Arithmetic, comparison and logic operators." },
  { id: "Loops", name: "Loops", category: "Programming", icon: "↻", kind: "one-time", description: "Unlocks a simple while loop." },
  { id: "Functions", name: "Functions", category: "Programming", icon: "ƒ", kind: "one-time", description: "Define your own functions." },
  { id: "Lists", name: "Lists", category: "Programming", icon: "[ ]", kind: "one-time", description: "Use lists to store lots of values." },
  { id: "Dictionaries", name: "Dictionaries", category: "Programming", icon: "{ }", kind: "one-time", description: "Get access to dictionaries and sets." },
  { id: "Utilities", name: "Utilities", category: "Programming", icon: "⌁", kind: "one-time", description: "Unlocks the min(), max(), abs() and random() functions." },
  { id: "Import", name: "Import", category: "Programming", icon: "⇥", kind: "one-time", description: "Import things from other files." },
  { id: "Costs", name: "Costs", category: "Programming", icon: "⌗", kind: "one-time", description: "Allows access to the cost of things." },
  { id: "Senses", name: "Senses", category: "Programming", icon: "◎", kind: "one-time", description: "The drone can see what's under it and where it is." },
  { id: "Debug", name: "Debug", category: "Programming", icon: "⌕", kind: "one-time", description: "Tools to help with debugging programs." },
  { id: "Debug_2", name: "Debug II", category: "Programming", icon: "⌖", kind: "one-time", description: "Functions to temporarily slow down the execution and make the farm smaller." },
  { id: "Timing", name: "Timing", category: "Programming", icon: "◴", kind: "one-time", description: "It's about time!" },
  { id: "Leaderboard", name: "Leaderboard", category: "Programming", icon: "≡", kind: "one-time", description: "Enter the leaderboard for the fastest times." },

  { id: "Hats", name: "Hats", category: "Special", icon: "♜", kind: "one-time", description: "Hats for your drone." },
  { id: "Top_Hat", name: "Top Hat", category: "Special", icon: "♛", kind: "hidden", description: "A very fancy hat that only the best drones get to wear." },
  { id: "The_Farmers_Remains", name: "The Farmer's Remains", category: "Special", icon: "?", kind: "hidden", description: "?????????", },
];

const FILTERS: Array<{ id: "All" | ResearchCategory; label: string }> = [
  { id: "All", label: "All research" },
  { id: "Cultivation", label: "Cultivation" },
  { id: "Automation", label: "Automation" },
  { id: "Programming", label: "Programming" },
  { id: "Special", label: "Secrets & cosmetics" },
];

const KIND_LABEL: Record<ResearchKind, string> = {
  repeatable: "Repeatable upgrade",
  "one-time": "One-time unlock",
  extension: "Upgrade chain",
  hidden: "Secret unlock",
};

export default function FarmFeatureLayer({ onClose }: { onClose: () => void }) {
  const [category, setCategory] = useState<(typeof FILTERS)[number]["id"]>("All");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState("Plant");

  const visibleNodes = useMemo(() => {
    const normalizedSearch = search.trim().toLowerCase();
    return NODES.filter((node) => {
      const matchesCategory = category === "All" || node.category === category;
      const matchesSearch = !normalizedSearch
        || node.name.toLowerCase().includes(normalizedSearch)
        || node.description.toLowerCase().includes(normalizedSearch)
        || node.id.toLowerCase().includes(normalizedSearch);
      return matchesCategory && matchesSearch;
    });
  }, [category, search]);

  const selectedNode = NODES.find((node) => node.id === selectedId) ?? NODES[0];

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <section className="farm-feature-layer" aria-label="Farm research and upgrades">
      <header className="farm-feature-header">
        <div className="farm-feature-brand">
          <span className="farm-feature-brand__mark" aria-hidden="true">✳</span>
          <div>
            <span className="farm-feature-brand__eyebrow">VERDANT / FARM SYSTEMS</span>
            <h1>Research & Upgrades</h1>
          </div>
        </div>
        <div className="farm-feature-header__right">
          <span className="farm-feature-header__caption">FARM DEVELOPMENT</span>
          <button className="farm-feature-close" type="button" onClick={onClose}>
            <span aria-hidden="true">←</span> Back to farm
          </button>
        </div>
      </header>

      <div className="farm-feature-body">
        <aside className="farm-feature-sidebar" aria-label="Research categories">
          <div className="farm-feature-sidebar__heading">RESEARCH INDEX</div>
          <nav className="farm-feature-filters">
            {FILTERS.map((filter) => {
              const count = filter.id === "All"
                ? NODES.length
                : NODES.filter((node) => node.category === filter.id).length;
              return (
                <button
                  className={category === filter.id ? "is-active" : ""}
                  type="button"
                  key={filter.id}
                  onClick={() => setCategory(filter.id)}
                >
                  <span>{filter.label}</span>
                  <small>{String(count).padStart(2, "0")}</small>
                </button>
              );
            })}
          </nav>
          <div className="farm-feature-sidebar__note">
            <span className="farm-feature-sidebar__note-icon" aria-hidden="true">⌘</span>
            <strong>Research archive</strong>
            <p>Browse the capabilities and farm improvements documented in the research tree.</p>
          </div>
        </aside>

        <main className="farm-feature-main">
          <div className="farm-feature-main__top">
            <div>
              <span className="farm-feature-section-label">TECHNOLOGY TREE</span>
              <h2>Available research</h2>
              <p>Explore tools, crops and systems that extend your farm.</p>
            </div>
            <label className="farm-feature-search">
              <span aria-hidden="true">⌕</span>
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search research..."
                aria-label="Search research"
              />
              <kbd>/</kbd>
            </label>
          </div>

          <div className="farm-feature-results" aria-live="polite">
            {visibleNodes.length} research nodes
          </div>
          <div className="farm-feature-grid">
            {visibleNodes.map((node) => (
              <button
                className={["farm-feature-node", selectedId === node.id ? "is-selected" : "", node.kind === "hidden" ? "is-secret" : ""].filter(Boolean).join(" ")}
                type="button"
                key={node.id}
                onClick={() => setSelectedId(node.id)}
                aria-pressed={selectedId === node.id}
              >
                <span className="farm-feature-node__icon" aria-hidden="true">{node.icon}</span>
                <span className="farm-feature-node__copy">
                  <strong>{node.name}</strong>
                  <small>{node.category}</small>
                </span>
                <span className="farm-feature-node__arrow" aria-hidden="true">↗</span>
                <span className="farm-feature-node__kind">{KIND_LABEL[node.kind]}</span>
              </button>
            ))}
            {visibleNodes.length === 0 && (
              <div className="farm-feature-empty">
                <strong>No research found</strong>
                <span>Try another name or category.</span>
              </div>
            )}
          </div>
        </main>

        <aside className="farm-feature-detail" aria-label="Selected research details">
          <div className="farm-feature-detail__topline">
            <span>RESEARCH DETAILS</span>
            <span className="farm-feature-detail__index">{String(NODES.findIndex((node) => node.id === selectedNode.id) + 1).padStart(2, "0")} / {NODES.length}</span>
          </div>
          <div className="farm-feature-detail__emblem" aria-hidden="true">{selectedNode.icon}</div>
          <span className="farm-feature-detail__category">{selectedNode.category}</span>
          <h2>{selectedNode.name}</h2>
          <span className="farm-feature-detail__kind">{KIND_LABEL[selectedNode.kind]}</span>
          <div className="farm-feature-detail__divider" />
          <div className="farm-feature-detail__section">
            <span>UNLOCK</span>
            <p>{selectedNode.description}</p>
          </div>
          {selectedNode.upgrade && (
            <div className="farm-feature-detail__section">
              <span>UPGRADE EFFECT</span>
              <p>{selectedNode.upgrade}</p>
            </div>
          )}
          {selectedNode.id === "Expand_2" && (
            <div className="farm-feature-detail__section">
              <span>RESEARCH CHAIN</span>
              <p>Part of the same expansion chain as Expand.</p>
            </div>
          )}
          {selectedNode.kind === "hidden" && (
            <div className="farm-feature-secret-note">
              <span aria-hidden="true">◈</span>
              Hidden or secret research
            </div>
          )}
          <div className="farm-feature-detail__footer">
            <span className="farm-feature-detail__status-dot" />
            <span>VISUAL PREVIEW</span>
            <p>Unlock requirements, costs and progression are not connected yet.</p>
          </div>
        </aside>
      </div>
      <footer className="farm-feature-footer">
        <span>VERDANT RESEARCH TERMINAL</span>
        <span>{NODES.length} ENTRIES <i /> SOURCE: THE FARMER WAS REPLACED WIKI</span>
      </footer>
    </section>
  );
}
