import { useEffect, useMemo, useRef, useState, type PointerEvent, type WheelEvent } from "react";
import "../styles/farm-feature.css";
import type { UnlockResult } from "../game-core/progression/progression-state.ts";
import { RESEARCH_EDGES, RESEARCH_NODES, researchParentOf, type ProgressionSnapshot, type ResearchNodeDefinition } from "../game-core/index.ts";

type NodeState = "unlocked" | "available" | "locked";

type ResearchNode = ResearchNodeDefinition & { state: NodeState };

type PositionedNode = ResearchNode & {
  x: number;
  y: number;
  depth: number;
  subtreeWidth: number;
};

const EDGES = RESEARCH_EDGES;
/** Layout only needs geometry; the real state comes from ProgressionState at render time. */
const NODES: ResearchNode[] = RESEARCH_NODES.map((node) => ({ ...node, state: "locked" }));

const NODE_WIDTH = 110;
const NODE_HEIGHT = 88;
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

type FarmFeatureLayerProps = {
  onClose: () => void;
  progression: ProgressionSnapshot;
  onUnlock: (nodeId: string) => UnlockResult;
};

export default function FarmFeatureLayer({ onClose, progression, onUnlock }: FarmFeatureLayerProps) {
  const [feedback, setFeedback] = useState<string | null>(null);
  const handleUnlock = (nodeId: string) => {
    const result = onUnlock(nodeId);
    setFeedback(result.ok
      ? result.alreadyUnlocked ? "Research already unlocked." : `Research unlocked: ${nodeId}.`
      : result.message);
  };
  const statusOf = (id: string): NodeState => {
    if (progression.unlocked.has(id)) return "unlocked";
    const parent = researchParentOf(id);
    return parent === null || progression.unlocked.has(parent) ? "available" : "locked";
  };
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
      {feedback && <div className="farm-feature-feedback" role="status" aria-live="polite">{feedback}</div>}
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
                  className={`farm-feature-branch is-${statusOf(parent.id)}`}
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
          {TREE.nodes.map((node) => {
            const status = statusOf(node.id);
            return (
              <article
                key={node.id}
                className={`farm-feature-node is-${status}`}
                style={{ left: node.x, top: node.y, width: NODE_WIDTH, height: NODE_HEIGHT }}
                title={`${node.description}\nCost: ${node.cost}${status === "available" ? "\nSelect Unlock to purchase this research." : ""}`}
                aria-label={`${node.label}. ${node.description} Cost: ${node.cost}. ${status}.`}
              >
                <span className="farm-feature-node__name">{node.label}</span>
                <code className="farm-feature-node__code">{node.code}</code>
                <span className="farm-feature-node__cost">{node.cost}</span>
                {status === "available" && (
                  <button
                    className="farm-feature-node__unlock"
                    type="button"
                    aria-label={`Unlock ${node.label}`}
                    onClick={() => handleUnlock(node.id)}
                  >Unlock</button>
                )}
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}
