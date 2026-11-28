import { useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";

type Props = { onClose: () => void; onFocus: () => void };

const NODES = [
  { id: "crops", title: "Crops", description: "Grow and harvest plants", status: "Coming soon" },
  { id: "inventory", title: "Inventory", description: "Manage collected resources", status: "Coming soon" },
  { id: "upgrades", title: "Farm upgrades", description: "Expand and improve your farm", status: "Coming soon" },
];

export default function FarmWindow({ onClose, onFocus }: Props) {
  const [position, setPosition] = useState({ x: 230, y: 90 });
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);

  const startDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if ((event.target as HTMLElement).closest("button")) return;
    drag.current = { x: event.clientX, y: event.clientY, left: position.x, top: position.y };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const moveDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    setPosition({ x: drag.current.left + event.clientX - drag.current.x, y: drag.current.top + event.clientY - drag.current.y });
  };

  return (
    <section className="farm-window" style={{ left: position.x, top: position.y }} aria-label="Farm progression" onPointerDown={onFocus}>
      <div className="farm-window__titlebar" onPointerDown={startDrag} onPointerMove={moveDrag} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
        <strong>Farm</strong>
        <div className="farm-window__window-actions"><button type="button" aria-label="Close Farm" title="Close" onClick={onClose}>×</button></div>
      </div>
      <div className="farm-window__content">
        <div className="farm-window__intro">
          <h2>Farm progression</h2>
          <p>Explore the systems that will grow with your farm.</p>
        </div>
        <div className="farm-tree">
          <div className="farm-tree__root">
            <span className="farm-tree__node-icon" aria-hidden="true">⌂</span>
            <strong>Your Farm</strong>
            <small>Available</small>
          </div>
          <div className="farm-tree__branches" aria-hidden="true"><span /><span /><span /></div>
          <div className="farm-tree__nodes">
            {NODES.map(node => (
              <article className="farm-tree__node farm-tree__node--locked" key={node.id}>
                <strong>{node.title}</strong>
                <p>{node.description}</p>
                <small><span aria-hidden="true">🔒</span> {node.status}</small>
              </article>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
