import { useEffect, useState } from "react";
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
  { id: "Loops", label: "Loops", x: 489, y: 15, description: "Unlocks a simple while loop.", cost: "5 Hay", state: "available" },
  { id: "Speed", label: "Speed", x: 444, y: 76, description: "Increases the speed of both the drone and code execution.", cost: "20 Hay" },
  { id: "Grass", label: "Grass", x: 534, y: 76, description: "Increases the yield of grass.", cost: "100 Hay" },
  { id: "Expand", label: "Expand", x: 398, y: 138, description: "Expands the farm land and unlocks movement. Further upgrades expand the farm and clear it.", cost: "30 Hay" },
  { id: "Plant", label: "Plant", x: 489, y: 138, description: "Unlocks planting.", cost: "50 Hay" },
  { id: "Carrots", label: "Carrots", x: 309, y: 200, description: "Till the soil and plant carrots. Upgrades increase carrot yield and cost.", cost: "50 Wood" },
  { id: "Debug", label: "Debug", x: 489, y: 200, description: "Tools to help with debugging programs.", cost: "50 Hay + 50 Wood" },
  { id: "Operators", label: "Operators", x: 669, y: 200, description: "Arithmetic, comparison and logic operators.", cost: "150 Hay + 10 Wood" },
  { id: "Watering", label: "Watering", x: 218, y: 262, description: "Water the plants to make them grow faster. Upgrades provide more water.", cost: "50 Wood" },
  { id: "Trees", label: "Trees", x: 354, y: 262, description: "Unlocks trees. Upgrades increase the yield of bushes and trees.", cost: "50 Wood + 70 Carrot" },
  { id: "Debug_2", label: "Debug_2", x: 444, y: 262, description: "Functions to temporarily slow down the execution and make the farm smaller.", cost: "500 Gold" },
  { id: "Timing", label: "Timing", x: 534, y: 262, description: "It's about time!", cost: "1,000 Pumpkin" },
  { id: "Senses", label: "Senses", x: 624, y: 262, description: "The drone can see what's under it and where it is.", cost: "100 Hay" },
  { id: "Variables", label: "Variables", x: 714, y: 262, description: "Assign values to variables.", cost: "35 Carrot" },
  { id: "Fertilizer", label: "Fertilizer", x: 172, y: 324, description: "Grow plants instantly. Upgrades provide more fertilizer.", cost: "500 Wood" },
  { id: "Sunflowers", label: "Sunflowers", x: 263, y: 324, description: "Unlocks sunflowers and power. Upgrades increase the power gained from sunflowers.", cost: "500 Carrot" },
  { id: "Pumpkins", label: "Pumpkins", x: 353, y: 324, description: "Unlocks pumpkins. Upgrades increase the yield and cost of pumpkins.", cost: "500 Wood + 200 Carrot" },
  { id: "Simulation", label: "Simulation", x: 534, y: 324, description: "Test faster and under reproducible conditions.", cost: "5,000 Gold" },
  { id: "Lists", label: "Lists", x: 624, y: 324, description: "Use lists to store lots of values.", cost: "500 Carrot" },
  { id: "Functions", label: "Functions", x: 759, y: 324, description: "Define your own functions.", cost: "40 Carrot" },
  { id: "Cactus", label: "Cactus", x: 263, y: 386, description: "Unlocks cactus. Upgrades increase the yield and cost of cactus.", cost: "5,000 Pumpkin" },
  { id: "Dinosaurs", label: "Dinosaurs", x: 353, y: 386, description: "Unlocks majestic ancient creatures. Upgrades increase the yield and cost of dinosaurs.", cost: "2,000 Cactus" },
  { id: "Mazes", label: "Mazes", x: 444, y: 386, description: "Unlocks a maze with a treasure in the middle. Upgrades increase treasure gold and the weird substance needed to spawn a maze.", cost: "1,000 Weird Substance" },
  { id: "Leaderboard", label: "Leaderboard", x: 534, y: 386, description: "Enter the leaderboard for the fastest times.", cost: "2,000,000 Bone + 1,000,000 Gold" },
  { id: "Dictionaries", label: "Dictionaries", x: 624, y: 386, description: "Get access to dictionaries and sets.", cost: "2,500 Pumpkin" },
  { id: "Import", label: "Import", x: 714, y: 386, description: "Import things from other files.", cost: "80 Carrot" },
  { id: "Utilities", label: "Utilities", x: 804, y: 386, description: "Unlocks min(), max(), abs() and random().", cost: "1,000 Pumpkin" },
  { id: "Polyculture", label: "Polyculture", x: 444, y: 448, description: "Use companion planting to increase the yield. Upgrades increase the yield multiplier.", cost: "3,000 Pumpkin" },
  { id: "Costs", label: "Costs", x: 624, y: 448, description: "Allows access to the cost of things.", cost: "2,500 Pumpkin" },
  { id: "Auto_Unlock", label: "Auto_Unlock", x: 624, y: 510, description: "Automatically unlock things.", cost: "5,000 Pumpkin" },
  { id: "Hats", label: "Hats", x: 894, y: 262, description: "Hats for your drone.", cost: "50 Hay" },
  { id: "Megafarm", label: "Megafarm", x: 894, y: 386, description: "Unlocks more drones. Upgrades increase drone count further.", cost: "2,000 Gold" },
];

const EDGES: Array<[string, string]> = [
  ["Loops", "Speed"], ["Loops", "Grass"],
  ["Speed", "Expand"], ["Speed", "Plant"],
  ["Expand", "Carrots"], ["Plant", "Debug"], ["Plant", "Operators"],
  ["Carrots", "Watering"], ["Carrots", "Trees"],
  ["Debug", "Debug_2"], ["Debug", "Timing"],
  ["Operators", "Senses"], ["Operators", "Variables"],
  ["Watering", "Fertilizer"],
  ["Trees", "Sunflowers"], ["Trees", "Pumpkins"],
  ["Timing", "Simulation"],
  ["Variables", "Lists"], ["Variables", "Functions"],
  ["Pumpkins", "Cactus"], ["Pumpkins", "Dinosaurs"], ["Pumpkins", "Mazes"],
  ["Simulation", "Leaderboard"],
  ["Lists", "Dictionaries"],
  ["Functions", "Import"], ["Functions", "Utilities"],
  ["Mazes", "Polyculture"],
  ["Dictionaries", "Costs"], ["Costs", "Auto_Unlock"],
  ["Plant", "Hats"], ["Costs", "Megafarm"],
];

const TREE_WIDTH = 1000;
const TREE_HEIGHT = 562;
const NODE_WIDTH = 73;
const NODE_HEIGHT = 42;

export default function FarmFeatureLayer({
  onClose,
  onAddFile,
  onOpenInfo,
}: {
  onClose: () => void;
  onAddFile: () => void;
  onOpenInfo: () => void;
}) {
  const [selectedId, setSelectedId] = useState("Loops");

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
      <div className="farm-feature-topbar" aria-label="Game controls">
        <button type="button" onClick={onAddFile} aria-label="New code window" title="New code window">+</button>
        <button type="button" onClick={onOpenInfo} aria-label="Information" title="Information">i</button>
        <button type="button" className="farm-feature-farm-button" onClick={onClose}>Farm</button>
      </div>
      <div className="farm-feature-viewport">
        <div className="farm-feature-tree">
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
              style={{
                left: `${(node.x / TREE_WIDTH) * 100}%`,
                top: `${(node.y / TREE_HEIGHT) * 100}%`,
                width: `${(NODE_WIDTH / TREE_WIDTH) * 100}%`,
                height: `${(NODE_HEIGHT / TREE_HEIGHT) * 100}%`,
              }}
              onClick={() => setSelectedId(node.id)}
              title={`${node.description}\nCost: ${node.cost}`}
              aria-pressed={selectedId === node.id}
            >
              <span className="farm-feature-node__name">{node.label}</span>
              <span className="farm-feature-node__state">{node.state === "available" ? "Unlock" : "Locked"}</span>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
