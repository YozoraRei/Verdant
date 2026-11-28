import { useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";

type Props = { onClose: () => void; onFocus: () => void };
type Topic = "workspace" | "editor" | "farm";

const TOPICS: { id: Topic; title: string; summary: string }[] = [
  { id: "workspace", title: "Workspace controls", summary: "Move around the workspace, zoom the view, and arrange windows." },
  { id: "editor", title: "Code editor", summary: "Create Python files, edit code, rename files, and use the Run and Step controls." },
  { id: "farm", title: "Farm interaction", summary: "The farm is the game world. Future guides will explain crops, inventory, tools, and upgrades." },
];

export default function InfoWindow({ onClose, onFocus }: Props) {
  const [topic, setTopic] = useState<Topic | null>(null);
  const [position, setPosition] = useState({ x: 170, y: 110 });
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
    <section className="info-window" style={{ left: position.x, top: position.y }} aria-label="Information window" onPointerDown={onFocus}>
      <div className="info-window__titlebar" onPointerDown={startDrag} onPointerMove={moveDrag} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
        <div className="info-window__navigation">
          <button className="info-window__home" type="button" aria-label="Home" title="Home" onClick={() => setTopic(null)}>⌂</button>
          {topic && <button className="info-window__back" type="button" aria-label="Back" title="Back" onClick={() => setTopic(null)}>←</button>}
        </div>
        <strong className="info-window__title">Information</strong>
        <div className="info-window__window-actions"><button type="button" aria-label="Close information" title="Close" onClick={onClose}>×</button></div>
      </div>
      <div className="info-window__content">
        {topic === null ? <>
          <h2>Welcome to Verdant</h2>
          <p>Choose a topic to learn how to use the game interface.</p>
          <div className="info-window__topics">
            {TOPICS.map(item => <button key={item.id} type="button" onClick={() => setTopic(item.id)}><span>{item.title}</span><span aria-hidden="true">›</span></button>)}
          </div>
        </> : <>
          <h2>{TOPICS.find(item => item.id === topic)?.title}</h2>
          <p>{TOPICS.find(item => item.id === topic)?.summary}</p>
          {topic === "workspace" && <ul><li>Use the mouse wheel to zoom.</li><li>Drag the farm view to pan the scene.</li><li>Drag a window by its title bar to reposition it.</li></ul>}
          {topic === "editor" && <ul><li>Use the + button to create a new Python file.</li><li>Click a filename to rename it.</li><li>Use the window controls to minimize or close a file.</li></ul>}
          {topic === "farm" && <p>Farm systems and their detailed guides will be added as gameplay features become available.</p>}
        </>}
      </div>
    </section>
  );
}
