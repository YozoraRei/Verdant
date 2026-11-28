import { useEffect, useMemo, useRef, useState, type PointerEvent, type WheelEvent } from "react";
import "../styles/farm-feature.css";

type NodeState = "unlocked" | "locked" | "available" | "upgrade" | "max";

type ResearchNode = {
  id: string;
  label: string;
  state: NodeState;
  description: string;
  cost: string;
  code: string;
};

type PositionedNode = ResearchNode & {
  x: number;
  y: number;
  depth: number;
  subtreeWidth: number;
};

const NODES: ResearchNode[] = [
  { id: "Loops", label: "Loops", state: "unlocked", description: "Unlocks a simple while loop.", cost: "5 Hay", code: "while" },
  { id: "Speed", label: "Speed", state: "upgrade", description: "Increases the speed of both the drone and code execution.", cost: "20 Hay", code: "set_speed()" },
  { id: "Grass", label: "Grass", state: "max", description: "Increases the yield of grass.", cost: "100 Hay", code: "harvest()" },
  { id: "Expand", label: "Expand", state: "upgrade", description: "Expands the farm land and unlocks movement. Further upgrades expand the farm and clear it.", cost: "30 Hay", code: "move()" },
  { id: "Plant", label: "Plant", state: "unlocked", description: "Unlocks planting.", cost: "50 Hay", code: "plant()" },
  { id: "Carrots", label: "Carrots", state: "upgrade", description: "Till the soil and plant carrots. Upgrades increase carrot yield and cost.", cost: "50 Wood", code: "carrot" },
  { id: "Debug", label: "Debug", state: "unlocked", description: "Tools to help with debugging programs.", cost: "50 Hay + 50 Wood", code: "print()" },
  { id: "Operators", label: "Operators", state: "unlocked", description: "Arithmetic, comparison and logic operators.", cost: "150 Hay + 10 Wood", code: "1 + 1" },
  { id: "Watering", label: "Watering", state: "upgrade", description: "Water the plants to make them grow faster. Upgrades provide more water.", cost: "50 Wood", code: "water()" },
  { id: "Trees", label: "Trees", state: "max", description: "Unlocks trees. Upgrades increase the yield of bushes and trees.", cost: "50 Wood + 70 Carrot", code: "tree" },
  { id: "Debug_2", label: "Debug_2", state: "available", description: "Functions to temporarily slow down the execution and make the farm smaller.", cost: "500 Gold", code: "debug()" },
  { id: "Timing", label: "Timing", state: "unlocked", description: "It's about time!", cost: "1,000 Pumpkin", code: "get_time()" },
  { id: "Senses", label: "Senses", state: "unlocked", description: "The drone can see what's under it and where it is.", cost: "100 Hay", code: "can_harvest()" },
  { id: "Variables", label: "Variables", state: "unlocked", description: "Assign values to variables.", cost: "35 Carrot", code: "x = 1" },
  { id: "Fertilizer", label: "Fertilizer", state: "upgrade", description: "Grow plants instantly. Upgrades provide more fertilizer.", cost: "500 Wood", code: "fertilize()" },
  { id: "Sunflowers", label: "Sunflowers", state: "unlocked", description: "Unlocks sunflowers and power. Upgrades increase the power gained from sunflowers.", cost: "500 Carrot", code: "sunflower" },
  { id: "Pumpkins", label: "Pumpkins", state: "upgrade", description: "Unlocks pumpkins. Upgrades increase the yield and cost of pumpkins.", cost: "500 Wood + 200 Carrot", code: "pumpkin" },
  { id: "Simulation", label: "Simulation", state: "available", description: "Test faster and under reproducible conditions.", cost: "5,000 Gold", code: "simulate()" },
  { id: "Lists", label: "Lists", state: "unlocked", description: "Use lists to store lots of values.", cost: "500 Carrot", code: "[]" },
  { id: "Functions", label: "Functions", state: "unlocked", description: "Define your own functions.", cost: "40 Carrot", code: "def" },
  { id: "Cactus", label: "Cactus", state: "upgrade", description: "Unlocks cactus. Upgrades increase the yield and cost of cactus.", cost: "5,000 Pumpkin", code: "cactus" },
  { id: "Dinosaurs", label: "Dinosaurs", state: "upgrade", description: "Unlocks majestic ancient creatures. Upgrades increase the yield and cost of dinosaurs.", cost: "2,000 Cactus", code: "dinosaur" },
  { id: "Mazes", label: "Mazes", state: "upgrade", description: "Unlocks a maze with a treasure in the middle. Upgrades increase treasure gold and the weird substance needed to spawn a maze.", cost: "1,000 Weird Substance", code: "maze" },
  { id: "Leaderboard", label: "Leaderboard", state: "locked", description: "Enter the leaderboard for the fastest times.", cost: "2,000,000 Bone + 1,000,000 Gold", code: "rank()" },
  { id: "Dictionaries", label: "Dictionaries", state: "unlocked", description: "Get access to dictionaries and sets.", cost: "2,500 Pumpkin", code: "{}" },
  { id: "Import", label: "Import", state: "unlocked", description: "Import things from other files.", cost: "80 Carrot", code: "import" },
  { id: "Utilities", label: "Utilities", state: "unlocked", description: "Unlocks min(), max(), abs() and random().", cost: "1,000 Pumpkin", code: "min() max()" },
  { id: "Polyculture", label: "Polyculture", state: "available", description: "Use companion planting to increase the yield. Upgrades increase the yield multiplier.", cost: "3,000 Pumpkin", code: "companion" },
  { id: "Costs", label: "Costs", state: "unlocked", description: "Allows access to the cost of things.", cost: "2,500 Pumpkin", code: "get_cost()" },
  { id: "Auto_Unlock", label: "Auto_Unlock", state: "available", description: "Automatically unlock things.", cost: "5,000 Pumpkin", code: "auto_unlock()" },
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

const NODE_WIDTH = 110;
const NODE_HEIGHT = 72;
const HORIZONTAL_GAP = 28;
const VERTICAL_GAP = 76;
const TREE_PADDING_X = 48;
const TREE_PADDING_TOP = 76;
const TREE_PADDING_BOTTOM = 84;

type TreeLayout = {
  nodes: PositionedNode[];
  childrenById: Map<string, string[]>;
  width: number;
  height: number;
};

type SubtreeLayout = {
  nodes: Array<{ node: ResearchNode; centerX: number; depth: number }>;
  leftContour: number[];
  rightContour: number[];
};

function createTreeLayout(): TreeLayout {
  const nodeById = new Map(NODES.map((node) => [node.id, node]));
  const childrenById = new Map<string, string[]>();
  const parentById = new Map<string, string>();

  for (const [parentId, childId] of EDGES) {
    if (!nodeById.has(parentId) || !nodeById.has(childId)) {
      throw new Error(`Unknown research node in edge: ${parentId} -> ${childId}`);
    }
    if (parentById.has(childId)) {
      throw new Error(`Research node "${childId}" has more than one parent.`);
    }
    parentById.set(childId, parentId);
    const children = childrenById.get(parentId) ?? [];
    children.push(childId);
    childrenById.set(parentId, children);
  }

  const roots = NODES.filter((node) => !parentById.has(node.id));
  if (roots.length !== 1) {
    throw new Error(`Expected one research-tree root, found ${roots.length}.`);
  }

  // Compact contour packing: each subtree only reserves horizontal space where
  // it actually has nodes. A leaf therefore contributes no phantom columns
  // below its own row, allowing adjacent sibling branches to tuck underneath it.
  const layoutSubtree = (id: string, visiting = new Set<string>()): SubtreeLayout => {
    if (visiting.has(id)) throw new Error(`Cycle detected at research node "${id}".`);
    const nextVisiting = new Set(visiting).add(id);
    const node = nodeById.get(id)!;
    const children = (childrenById.get(id) ?? []).map((childId) =>
      layoutSubtree(childId, nextVisiting),
    );

    const childOffsets: number[] = [];
    const packedLeft: number[] = [];
    const packedRight: number[] = [];

    for (const child of children) {
      // Shift this sibling only enough to clear the accumulated right contour
      // at every shared depth. Empty contour levels never reserve space.
      let shift = 0;
      for (let depth = 0; depth < child.leftContour.length; depth += 1) {
        if (packedRight[depth] !== undefined) {
          shift = Math.max(
            shift,
            packedRight[depth] + HORIZONTAL_GAP - child.leftContour[depth],
          );
        }
      }
      childOffsets.push(shift);

      for (let depth = 0; depth < child.leftContour.length; depth += 1) {
        const left = child.leftContour[depth] + shift;
        const right = child.rightContour[depth] + shift;
        packedLeft[depth] = packedLeft[depth] === undefined
          ? left
          : Math.min(packedLeft[depth], left);
        packedRight[depth] = packedRight[depth] === undefined
          ? right
          : Math.max(packedRight[depth], right);
      }
    }

    // Parent center is exactly the midpoint between the first and last
    // children's centers, after the child contours have been tightly packed.
    const childGroupCenter = children.length > 0
      ? (childOffsets[0] + childOffsets[childOffsets.length - 1]) / 2
      : 0;
    const centeredOffsets = childOffsets.map((offset) => offset - childGroupCenter);

    const positionedChildren = children.flatMap((child, index) => {
      const shift = centeredOffsets[index];
      return child.nodes.map((entry) => ({
        ...entry,
        centerX: entry.centerX + shift,
        depth: entry.depth + 1,
      }));
    });

    const leftContour = [-NODE_WIDTH / 2];
    const rightContour = [NODE_WIDTH / 2];
    for (let depth = 0; depth < packedLeft.length; depth += 1) {
      leftContour[depth + 1] = packedLeft[depth] - childGroupCenter;
      rightContour[depth + 1] = packedRight[depth] - childGroupCenter;
    }

    return {
      nodes: [
        { node, centerX: 0, depth: 0 },
        ...positionedChildren,
      ],
      leftContour,
      rightContour,
    };
  };

  const root = roots[0];
  const layout = layoutSubtree(root.id);
  if (layout.nodes.length !== NODES.length) {
    throw new Error("Research tree contains nodes that are disconnected from its root.");
  }

  const minX = Math.min(...layout.nodes.map((entry) => entry.centerX - NODE_WIDTH / 2));
  const maxX = Math.max(...layout.nodes.map((entry) => entry.centerX + NODE_WIDTH / 2));
  const contentWidth = maxX - minX;
  const width = Math.ceil(contentWidth + TREE_PADDING_X * 2);
  const offsetX = TREE_PADDING_X - minX;
  const maxDepth = Math.max(...layout.nodes.map((entry) => entry.depth));
  const height = TREE_PADDING_TOP + maxDepth * (NODE_HEIGHT + VERTICAL_GAP)
    + NODE_HEIGHT + TREE_PADDING_BOTTOM;

  const positioned: PositionedNode[] = layout.nodes.map(({ node, centerX, depth }) => ({
    ...node,
    x: centerX + offsetX - NODE_WIDTH / 2,
    y: TREE_PADDING_TOP + depth * (NODE_HEIGHT + VERTICAL_GAP),
    depth,
    subtreeWidth: 0,
  }));

  return { nodes: positioned, childrenById, width, height };
}
const TREE = createTreeLayout();

export default function FarmFeatureLayer({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const viewportRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);
  const [view, setView] = useState({ x: 0, y: 0, scale: 1 });

  const nodesById = useMemo(
    () => new Map(TREE.nodes.map((node) => [node.id, node])),
    [],
  );

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const updateFit = () => {
      const scale = Math.max(0.12, Math.min(
        1,
        (viewport.clientWidth - 48) / TREE.width,
        (viewport.clientHeight - 96) / TREE.height,
      ));
      setView({ x: 0, y: 0, scale });
    };
    updateFit();
    const observer = new ResizeObserver(updateFit);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, []);

  const zoomAt = (factor: number, clientX?: number, clientY?: number) => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const rect = viewport.getBoundingClientRect();
    const anchorX = (clientX ?? rect.left + rect.width / 2) - (rect.left + rect.width / 2);
    const anchorY = (clientY ?? rect.top + rect.height / 2) - (rect.top + rect.height / 2);
    setView((current) => {
      const scale = Math.min(2.5, Math.max(0.12, current.scale * factor));
      const ratio = scale / current.scale;
      return {
        scale,
        x: anchorX - (anchorX - current.x) * ratio,
        y: anchorY - (anchorY - current.y) * ratio,
      };
    });
  };

  const onViewportPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || (event.target as HTMLElement).closest("button")) return;
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: view.x,
      originY: view.y,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onViewportPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    setView((current) => ({
      ...current,
      x: drag.originX + event.clientX - drag.startX,
      y: drag.originY + event.clientY - drag.startY,
    }));
  };
  const onViewportPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };
  const onViewportWheel = (event: WheelEvent<HTMLDivElement>) => {
    event.preventDefault();
    zoomAt(Math.exp(-event.deltaY * 0.0015), event.clientX, event.clientY);
  };

  return (
    <section className="farm-feature-layer" aria-label="Research tree">
      <nav className="workspace-toolbar farm-feature-backbar" aria-label="Farm upgrade navigation">
        <button
          className="workspace-toolbar__button"
          type="button"
          aria-label="Back to farm"
          title="Back to farm"
          onClick={onClose}
        >
          ←
        </button>
      </nav>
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
          style={{
            width: TREE.width,
            height: TREE.height,
            transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
          }}
        >
          <svg
            className="farm-feature-connections"
            width={TREE.width}
            height={TREE.height}
            viewBox={`0 0 ${TREE.width} ${TREE.height}`}
            aria-hidden="true"
          >
            {TREE.nodes.map((parent) => {
              const childIds = TREE.childrenById.get(parent.id) ?? [];
              if (childIds.length === 0) return null;
              const children = childIds.map((id) => nodesById.get(id)!);
              const parentCenterX = parent.x + NODE_WIDTH / 2;
              const parentBottom = parent.y + NODE_HEIGHT;
              const midY = parentBottom + VERTICAL_GAP / 2;
              const firstChildCenterX = children[0].x + NODE_WIDTH / 2;
              const lastChildCenterX = children[children.length - 1].x + NODE_WIDTH / 2;
              return (
                <g
                  key={parent.id}
                  className={`farm-feature-branch is-${parent.state}`}
                >
                  <path
                    className="farm-feature-connection"
                    d={`M ${parentCenterX} ${parentBottom} V ${midY} H ${firstChildCenterX} H ${lastChildCenterX}`}
                  />
                  {children.map((child) => {
                    const childCenterX = child.x + NODE_WIDTH / 2;
                    return (
                      <path
                        key={child.id}
                        className="farm-feature-connection"
                        d={`M ${childCenterX} ${midY} V ${child.y}`}
                      />
                    );
                  })}
                </g>
              );
            })}
          </svg>
          {TREE.nodes.map((node) => (
            <article
              key={node.id}
              className={`farm-feature-node is-${node.state}`}
              style={{ left: node.x, top: node.y, width: NODE_WIDTH, height: NODE_HEIGHT }}
              title={`${node.description}\nCost: ${node.cost}`}
              aria-label={`${node.label}. ${node.description} Cost: ${node.cost}`}
            >
              <span className="farm-feature-node__name">{node.label}</span>
              <code className="farm-feature-node__code">{node.code}</code>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
