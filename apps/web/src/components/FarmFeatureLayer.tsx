import { useEffect, useRef, useState, type PointerEvent, type WheelEvent } from "react";
import "../styles/farm-feature.css";

type NodeState = "unlocked" | "locked" | "available" | "upgrade" | "max";

type ResearchNode = {
  id: string;
  label: string;
  x: number;
  y: number;
  state: NodeState;
  description: string;
  cost: string;
};

const NODES: ResearchNode[] = [
  { id: "Loops", label: "Loops", x: 640, y: 12, state: "unlocked", description: "Unlocks a simple while loop.", cost: "5 Hay" },
  { id: "Speed", label: "Speed", x: 490, y: 82, state: "upgrade", description: "Increases the speed of both the drone and code execution.", cost: "20 Hay" },
  { id: "Grass", label: "Grass", x: 790, y: 82, state: "max", description: "Increases the yield of grass.", cost: "100 Hay" },
  { id: "Expand", label: "Expand", x: 350, y: 152, state: "upgrade", description: "Expands the farm land and unlocks movement. Further upgrades expand the farm and clear it.", cost: "30 Hay" },
  { id: "Plant", label: "Plant", x: 640, y: 152, state: "unlocked", description: "Unlocks planting.", cost: "50 Hay" },
  { id: "Carrots", label: "Carrots", x: 240, y: 222, state: "upgrade", description: "Till the soil and plant carrots. Upgrades increase carrot yield and cost.", cost: "50 Wood" },
  { id: "Debug", label: "Debug", x: 640, y: 222, state: "unlocked", description: "Tools to help with debugging programs.", cost: "50 Hay + 50 Wood" },
  { id: "Operators", label: "Operators", x: 1040, y: 222, state: "unlocked", description: "Arithmetic, comparison and logic operators.", cost: "150 Hay + 10 Wood" },
  { id: "Watering", label: "Watering", x: 120, y: 292, state: "upgrade", description: "Water the plants to make them grow faster. Upgrades provide more water.", cost: "50 Wood" },
  { id: "Trees", label: "Trees", x: 350, y: 292, state: "max", description: "Unlocks trees. Upgrades increase the yield of bushes and trees.", cost: "50 Wood + 70 Carrot" },
  { id: "Debug_2", label: "Debug_2", x: 520, y: 292, state: "available", description: "Functions to temporarily slow down the execution and make the farm smaller.", cost: "500 Gold" },
  { id: "Timing", label: "Timing", x: 700, y: 292, state: "unlocked", description: "It's about time!", cost: "1,000 Pumpkin" },
  { id: "Senses", label: "Senses", x: 930, y: 292, state: "unlocked", description: "The drone can see what's under it and where it is.", cost: "100 Hay" },
  { id: "Variables", label: "Variables", x: 1130, y: 292, state: "unlocked", description: "Assign values to variables.", cost: "35 Carrot" },
  { id: "Fertilizer", label: "Fertilizer", x: 80, y: 362, state: "upgrade", description: "Grow plants instantly. Upgrades provide more fertilizer.", cost: "500 Wood" },
  { id: "Sunflowers", label: "Sunflowers", x: 210, y: 362, state: "unlocked", description: "Unlocks sunflowers and power. Upgrades increase the power gained from sunflowers.", cost: "500 Carrot" },
  { id: "Pumpkins", label: "Pumpkins", x: 370, y: 362, state: "upgrade", description: "Unlocks pumpkins. Upgrades increase the yield and cost of pumpkins.", cost: "500 Wood + 200 Carrot" },
  { id: "Simulation", label: "Simulation", x: 700, y: 362, state: "available", description: "Test faster and under reproducible conditions.", cost: "5,000 Gold" },
  { id: "Lists", label: "Lists", x: 1060, y: 362, state: "unlocked", description: "Use lists to store lots of values.", cost: "500 Carrot" },
  { id: "Functions", label: "Functions", x: 1210, y: 362, state: "unlocked", description: "Define your own functions.", cost: "40 Carrot" },
  { id: "Cactus", label: "Cactus", x: 370, y: 432, state: "upgrade", description: "Unlocks cactus. Upgrades increase the yield and cost of cactus.", cost: "5,000 Pumpkin" },
  { id: "Dinosaurs", label: "Dinosaurs", x: 370, y: 512, state: "upgrade", description: "Unlocks majestic ancient creatures. Upgrades increase the yield and cost of dinosaurs.", cost: "2,000 Cactus" },
  { id: "Mazes", label: "Mazes", x: 80, y: 432, state: "upgrade", description: "Unlocks a maze with a treasure in the middle. Upgrades increase treasure gold and the weird substance needed to spawn a maze.", cost: "1,000 Weird Substance" },
  { id: "Leaderboard", label: "Leaderboard", x: 700, y: 432, state: "locked", description: "Enter the leaderboard for the fastest times.", cost: "2,000,000 Bone + 1,000,000 Gold" },
  { id: "Dictionaries", label: "Dictionaries", x: 1060, y: 432, state: "unlocked", description: "Get access to dictionaries and sets.", cost: "2,500 Pumpkin" },
  { id: "Import", label: "Import", x: 1190, y: 432, state: "unlocked", description: "Import things from other files.", cost: "80 Carrot" },
  { id: "Utilities", label: "Utilities", x: 1290, y: 432, state: "unlocked", description: "Unlocks min(), max(), abs() and random().", cost: "1,000 Pumpkin" },
  { id: "Polyculture", label: "Polyculture", x: 510, y: 432, state: "available", description: "Use companion planting to increase the yield. Upgrades increase the yield multiplier.", cost: "3,000 Pumpkin" },
  { id: "Costs", label: "Costs", x: 1060, y: 502, state: "unlocked", description: "Allows access to the cost of things.", cost: "2,500 Pumpkin" },
  { id: "Auto_Unlock", label: "Auto_Unlock", x: 1060, y: 572, state: "available", description: "Automatically unlock things.", cost: "5,000 Pumpkin" },
];

const EDGES: Array<[string, string]> = [
  ["Loops", "Speed"], ["Loops", "Grass"],
  ["Speed", "Expand"], ["Speed", "Plant"],
  ["Plant", "Carrots"], ["Plant", "Debug"], ["Plant", "Operators"],
  ["Carrots", "Watering"], ["Carrots", "Trees"],
  ["Debug", "Debug_2"], ["Debug", "Timing"],
  ["Operators", "Senses"], ["Operators", "Variables"],
  ["Watering", "Fertilizer"], ["Watering", "Sunflowers"],
  ["Trees", "Pumpkins"],
  ["Timing", "Simulation"],
  ["Variables", "Lists"], ["Variables", "Functions"],
  ["Pumpkins", "Cactus"], ["Cactus", "Dinosaurs"], ["Fertilizer", "Mazes"],
  ["Simulation", "Leaderboard"],
  ["Lists", "Dictionaries"],
  ["Functions", "Import"], ["Functions", "Utilities"],
  ["Pumpkins", "Polyculture"],
  ["Dictionaries", "Costs"], ["Costs", "Auto_Unlock"],
];

const TREE_WIDTH = 1400;
const TREE_HEIGHT = 700;
const NODE_WIDTH = 100;
const NODE_HEIGHT = 48;

const STATE_LABEL: Record<NodeState, string> = {
  unlocked: "Unlocked",
  locked: "Locked",
  available: "Unlock",
  upgrade: "Upgrade",
  max: "Max Level",
};

export default function FarmFeatureLayer({
  onClose,
  onAddFile,
  onOpenInfo,
}: {
  onClose: () => void;
  onAddFile: () => void;
  onOpenInfo: () => void;
}) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const nodeById = new Map(NODES.map((node) => [node.id, node]));
  const viewportRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ pointerId: number; startX: number; startY: number; originX: number; originY: number } | null>(null);
  const [view, setView] = useState({ x: 0, y: 0, scale: 1 });

  const zoomAt = (factor: number, clientX?: number, clientY?: number) => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const rect = viewport.getBoundingClientRect();
    const anchorX = (clientX ?? rect.left + rect.width / 2) - (rect.left + rect.width / 2);
    const anchorY = (clientY ?? rect.top + rect.height / 2) - (rect.top + rect.height / 2);
    setView((current) => {
      const scale = Math.min(2.5, Math.max(0.5, current.scale * factor));
      const ratio = scale / current.scale;
      return { scale, x: anchorX - (anchorX - current.x) * ratio, y: anchorY - (anchorY - current.y) * ratio };
    });
  };

  const onViewportPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || (event.target as HTMLElement).closest("button")) return;
    dragRef.current = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, originX: view.x, originY: view.y };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onViewportPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    setView((current) => ({ ...current, x: drag.originX + event.clientX - drag.startX, y: drag.originY + event.clientY - drag.startY }));
  };
  const onViewportPointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };
  const onViewportWheel = (event: WheelEvent<HTMLDivElement>) => {
    event.preventDefault();
    zoomAt(Math.exp(-event.deltaY * 0.0015), event.clientX, event.clientY);
  };


  return (
    <section className="farm-feature-layer" aria-label="Research tree">
      <div className="farm-feature-topbar" aria-label="Game controls">
        <button type="button" onClick={onAddFile} aria-label="New code window" title="New code window">+</button>
        <button type="button" onClick={onOpenInfo} aria-label="Information" title="Information">i</button>
        <button type="button" className="farm-feature-farm-button" onClick={onClose}>Farm</button>
      </div>
      <div
        ref={viewportRef}
        className="farm-feature-viewport"
        onPointerDown={onViewportPointerDown}
        onPointerMove={onViewportPointerMove}
        onPointerUp={onViewportPointerUp}
        onPointerCancel={onViewportPointerUp}
        onWheel={onViewportWheel}
      >
        <div
          className="farm-feature-tree"
          style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}
        >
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
            <div
              key={node.id}
              className={`farm-feature-node is-${node.state}`}
              style={{
                left: `${(node.x / TREE_WIDTH) * 100}%`,
                top: `${(node.y / TREE_HEIGHT) * 100}%`,
                width: `${(NODE_WIDTH / TREE_WIDTH) * 100}%`,
                height: `${(NODE_HEIGHT / TREE_HEIGHT) * 100}%`,
              }}
              title={`${node.description}\nCost: ${node.cost}`}
            >
              <span className="farm-feature-node__name">{node.label}</span>
              <span className="farm-feature-node__state">{STATE_LABEL[node.state]}</span>
            </div>
          ))}
        </div>
      </div>
      <div className="farm-feature-zoom-controls" aria-label="Research tree zoom controls">
        <button type="button" onClick={() => zoomAt(1.2)} aria-label="Zoom in" title="Zoom in">+</button>
        <span>{Math.round(view.scale * 100)}%</span>
        <button type="button" onClick={() => zoomAt(1 / 1.2)} aria-label="Zoom out" title="Zoom out">−</button>
        <button type="button" onClick={() => setView({ x: 0, y: 0, scale: 1 })} aria-label="Reset view" title="Reset view">↺</button>
      </div>
    </section>
  );
}
