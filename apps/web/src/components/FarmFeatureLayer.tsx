import { useEffect, useMemo, useState } from "react";
import "../styles/farm-feature.css";

type ResearchNode = {
  id: string;
  label: string;
  x: number;
  y: number;
  description: string;
  cost: string;
  state?: "available" | "locked";
};

const NODES: ResearchNode[] = [
  { id: "Loops", label: "Loops", x: 1010, y: 50, description: "Unlocks a simple while loop.", cost: "5 Hay", state: "available" },

  { id: "Speed", label: "Speed", x: 710, y: 190, description: "Increases the speed of both the drone and code execution.", cost: "20 Hay" },
  { id: "Grass", label: "Grass", x: 1310, y: 190, description: "Increases the yield of grass.", cost: "100 Hay" },

  { id: "Expand", label: "Expand", x: 430, y: 340, description: "Expands the farm land and unlocks movement. Further upgrades expand the farm and clear it.", cost: "30 Hay" },
  { id: "Plant", label: "Plant", x: 850, y: 340, description: "Unlocks planting.", cost: "50 Hay" },
  { id: "Expand_2", label: "Expand 2", x: 1600, y: 340, description: "A further expansion node in the same upgrade chain as Expand.", cost: "20 Wood" },

  { id: "Senses", label: "Senses", x: 850, y: 490, description: "The drone can see what's under it and where it is.", cost: "100 Hay" },
  { id: "Operators", label: "Operators", x: 1600, y: 490, description: "Arithmetic, comparison and logic operators.", cost: "150 Hay + 10 Wood" },

  { id: "Debug", label: "Debug", x: 560, y: 640, description: "Tools to help with debugging programs.", cost: "50 Hay + 50 Wood" },
  { id: "Carrots", label: "Carrots", x: 980, y: 640, description: "Till the soil and plant carrots. Upgrades increase carrot yield and cost.", cost: "50 Wood" },
  { id: "Variables", label: "Variables", x: 1600, y: 640, description: "Assign values to variables.", cost: "35 Carrot" },

  { id: "Debug_2", label: "Debug 2", x: 390, y: 790, description: "Functions to temporarily slow down the execution and make the farm smaller.", cost: "500 Gold" },
  { id: "Trees", label: "Trees", x: 780, y: 790, description: "Unlocks trees. Upgrades increase the yield of bushes and trees.", cost: "50 Wood + 70 Carrot" },
  { id: "Watering", label: "Watering", x: 1120, y: 790, description: "Water the plants to make them grow faster. Upgrades provide more water.", cost: "50 Wood" },
  { id: "Functions", label: "Functions", x: 1600, y: 790, description: "Define your own functions.", cost: "40 Carrot" },

  { id: "Timing", label: "Timing", x: 250, y: 940, description: "It's about time!", cost: "1,000 Pumpkin" },
  { id: "Sunflowers", label: "Sunflowers", x: 650, y: 940, description: "Unlocks sunflowers and power. Upgrades increase the power gained from sunflowers.", cost: "500 Carrot" },
  { id: "Fertilizer", label: "Fertilizer", x: 1050, y: 940, description: "Grow plants instantly. Upgrades provide more fertilizer.", cost: "500 Wood" },
  { id: "Lists", label: "Lists", x: 1500, y: 940, description: "Use lists to store lots of values.", cost: "500 Carrot" },

  { id: "Simulation", label: "Simulation", x: 250, y: 1090, description: "Test faster and under reproducible conditions.", cost: "5,000 Gold" },
  { id: "Cactus", label: "Cactus", x: 650, y: 1090, description: "Unlocks cactus. Upgrades increase the yield and cost of cactus.", cost: "5,000 Pumpkin" },
  { id: "Pumpkins", label: "Pumpkins", x: 1050, y: 1090, description: "Unlocks pumpkins. Upgrades increase the yield and cost of pumpkins.", cost: "500 Wood + 200 Carrot" },
  { id: "Dictionaries", label: "Dictionaries", x: 1500, y: 1090, description: "Get access to dictionaries and sets.", cost: "2,500 Pumpkin" },

  { id: "Dinosaurs", label: "Dinosaurs", x: 500, y: 1240, description: "Unlocks majestic ancient creatures. Upgrades increase the yield and cost of dinosaurs.", cost: "2,000 Cactus" },
  { id: "Polyculture", label: "Polyculture", x: 900, y: 1240, description: "Use companion planting to increase the yield. Upgrades increase the yield multiplier.", cost: "3,000 Pumpkin" },
  { id: "Mazes", label: "Mazes", x: 1200, y: 1240, description: "Unlocks a maze with a treasure in the middle. Upgrades increase treasure gold and the weird substance needed to spawn a maze.", cost: "1,000 Weird Substance" },
  { id: "Utilities", label: "Utilities", x: 1600, y: 1240, description: "Unlocks min(), max(), abs() and random().", cost: "1,000 Pumpkin" },

  { id: "Megafarm", label: "Megafarm", x: 200, y: 1390, description: "Unlocks more drones. Upgrades increase drone count further.", cost: "2,000 Gold" },
  { id: "Import", label: "Import", x: 600, y: 1390, description: "Import things from other files.", cost: "80 Carrot" },
  { id: "Costs", label: "Costs", x: 1000, y: 1390, description: "Allows access to the cost of things.", cost: "2,500 Pumpkin" },
  { id: "Leaderboard", label: "Leaderboard", x: 1400, y: 1390, description: "Enter the leaderboard for the fastest times.", cost: "2,000,000 Bone + 1,000,000 Gold" },

  { id: "Auto_Unlock", label: "Auto Unlock", x: 1000, y: 1540, description: "Automatically unlock things.", cost: "5,000 Pumpkin" },
  { id: "Hats", label: "Hats", x: 1800, y: 790, description: "Hats for your drone.", cost: "50 Hay" },
  { id: "Top_Hat", label: "Top Hat", x: 1800, y: 1090, description: "A very fancy hat that only the best drones get to wear.", cost: "Achievement / special unlock" },
  { id: "The_Farmers_Remains", label: "The Farmer's Remains", x: 1800, y: 1390, description: "?????????", cost: "Hidden unlock" },
];

const EDGES: Array<[string, string]> = [
  ["Loops", "Speed"], ["Loops", "Grass"],
  ["Speed", "Expand"], ["Speed", "Plant"], ["Grass", "Expand_2"],
  ["Plant", "Senses"], ["Expand_2", "Operators"],
  ["Senses", "Debug"], ["Senses", "Carrots"], ["Operators", "Variables"],
  ["Debug", "Debug_2"], ["Debug", "Timing"], ["Carrots", "Trees"], ["Carrots", "Watering"],
  ["Variables", "Functions"], ["Variables", "Hats"],
  ["Trees", "Sunflowers"], ["Watering", "Fertilizer"], ["Functions", "Lists"],
  ["Timing", "Simulation"], ["Sunflowers", "Cactus"], ["Fertilizer", "Pumpkins"], ["Lists", "Dictionaries"],
  ["Cactus", "Dinosaurs"], ["Pumpkins", "Polyculture"], ["Pumpkins", "Mazes"], ["Dictionaries", "Utilities"],
  ["Dinosaurs", "Megafarm"], ["Polyculture", "Import"], ["Mazes", "Costs"], ["Utilities", "Auto_Unlock"],
  ["Hats", "Top_Hat"], ["Top_Hat", "The_Farmers_Remains"], ["Costs", "Leaderboard"],
];

const NODE_WIDTH = 154;
const NODE_HEIGHT = 70;
const TREE_WIDTH = 2050;
const TREE_HEIGHT = 1700;

export default function FarmFeatureLayer({ onClose }: { onClose: () => void }) {
  const [selectedId, setSelectedId] = useState("Loops");
  const selectedNode = useMemo(() => NODES.find((node) => node.id === selectedId) ?? NODES[0], [selectedId]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const nodeById = new Map(NODES.map((node) => [node.id, node]));

  return (
    <section className="farm-feature-layer" aria-label="Research tree">
      <button className="farm-feature-close" type="button" onClick={onClose} aria-label="Close research tree" title="Close (Esc)">×</button>
      <div className="farm-feature-viewport">
        <div className="farm-feature-tree" style={{ width: TREE_WIDTH, height: TREE_HEIGHT }}>
          <svg className="farm-feature-connections" viewBox={`0 0 ${TREE_WIDTH} ${TREE_HEIGHT}`} aria-hidden="true">
            {EDGES.map(([fromId, toId]) => {
              const from = nodeById.get(fromId)!;
              const to = nodeById.get(toId)!;
              const startX = from.x + NODE_WIDTH / 2;
              const startY = from.y + NODE_HEIGHT;
              const endX = to.x + NODE_WIDTH / 2;
              const endY = to.y;
              const middleY = startY + (endY - startY) / 2;
              return (
                <path
                  key={`${fromId}-${toId}`}
                  d={`M ${startX} ${startY} V ${middleY} H ${endX} V ${endY}`}
                  className={from.state === "available" ? "farm-feature-connection is-available" : "farm-feature-connection"}
                />
              );
            })}
          </svg>
          {NODES.map((node) => (
            <button
              key={node.id}
              type="button"
              className={[
                "farm-feature-node",
                node.state === "available" ? "is-available" : "is-locked",
                selectedId === node.id ? "is-selected" : "",
              ].filter(Boolean).join(" ")}
              style={{ left: node.x, top: node.y, width: NODE_WIDTH, height: NODE_HEIGHT }}
              onClick={() => setSelectedId(node.id)}
              title={`${node.description}\nCost: ${node.cost}`}
              aria-pressed={selectedId === node.id}
            >
              <span className="farm-feature-node__name">{node.label}</span>
              <span className="farm-feature-node__state">{node.state === "available" ? "Unlock" : "Locked"}</span>
            </button>
          ))}
          <div className="farm-feature-tooltip" aria-live="polite">
            <strong>{selectedNode.label}</strong>
            <span>{selectedNode.description}</span>
            <small>Cost: {selectedNode.cost}</small>
          </div>
        </div>
      </div>
    </section>
  );
}
