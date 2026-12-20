import { useCallback, useEffect, useRef, useState, type CSSProperties, type FormEvent, type MouseEvent, type PointerEvent } from "react";

type ChatMessage = { id: string; role: "user" | "fairy"; content: string; createdAt: number };
/** The orb is docked to the right edge and can only be dragged vertically. */
type FairyPosition = { bottom: number };
const CHAT_KEY = "verdant:fairy-chat:v1";
const POSITION_KEY = "verdant:fairy-position:v1";
const EDGE_MARGIN = 8;
const DEFAULT_ORB_SIZE = 62;
const DEFAULT_MESSAGES: ChatMessage[] = [{ id: "fairy-welcome", role: "fairy", content: "Hello! I'm Fairy, your little companion in Verdant. The AI tutor is not connected yet, but you can try the chat interface here.", createdAt: 0 }];

function readMessages(): ChatMessage[] {
  try {
    const value = localStorage.getItem(CHAT_KEY);
    if (!value) return DEFAULT_MESSAGES;
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return DEFAULT_MESSAGES;
    const valid = parsed.filter((item): item is ChatMessage => item !== null && typeof item === "object" && typeof item.id === "string" && (item.role === "user" || item.role === "fairy") && typeof item.content === "string" && typeof item.createdAt === "number").slice(-100);
    return valid.length ? valid : DEFAULT_MESSAGES;
  } catch { return DEFAULT_MESSAGES; }
}

function clampBottom(value: number, orbSize: number): number {
  const max = Math.max(EDGE_MARGIN, window.innerHeight - orbSize - EDGE_MARGIN);
  return Math.min(Math.max(EDGE_MARGIN, value), max);
}

function readPosition(): FairyPosition {
  try {
    // Older saved data also contained `right`; it is ignored now.
    const parsed = JSON.parse(localStorage.getItem(POSITION_KEY) ?? "null") as Partial<FairyPosition> | null;
    if (parsed && typeof parsed.bottom === "number" && Number.isFinite(parsed.bottom)) return { bottom: clampBottom(parsed.bottom, DEFAULT_ORB_SIZE) };
  } catch { /* Storage may be unavailable. */ }
  return { bottom: 24 };
}

function savePosition(position: FairyPosition) {
  try { localStorage.setItem(POSITION_KEY, JSON.stringify(position)); } catch { /* Position remains until reload. */ }
}

export default function FairyLayer() {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>(readMessages);
  const [position, setPosition] = useState<FairyPosition>(readPosition);
  const [draft, setDraft] = useState("");
  const dragRef = useRef<{ pointerId: number; startX: number; startY: number; bottom: number; latest: number; moved: boolean } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const orbRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLElement>(null);

  const orbSize = () => orbRef.current?.offsetHeight || DEFAULT_ORB_SIZE;
  const closePanel = useCallback(() => {
    // Hand focus back to the orb so keyboard users do not lose their place when the panel slides away.
    if (panelRef.current?.contains(document.activeElement)) orbRef.current?.focus({ preventScroll: true });
    setOpen(false);
  }, []);

  useEffect(() => { try { localStorage.setItem(CHAT_KEY, JSON.stringify(messages.slice(-100))); } catch { /* Current session remains usable. */ } }, [messages]);

  // Keep the orb on screen when the viewport changes (rotation, resize, mobile browser bars).
  useEffect(() => {
    const onResize = () => setPosition(current => {
      const bottom = clampBottom(current.bottom, orbSize());
      return bottom === current.bottom ? current : { bottom };
    });
    onResize();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // Escape closes the panel.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") closePanel(); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, closePanel]);

  // On open: jump to the latest message and, on devices with a real keyboard, focus the input
  // (focusing on touch devices would pop the keyboard up in the middle of the slide-in).
  useEffect(() => {
    if (!open) return;
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
    if (window.matchMedia("(hover: hover) and (pointer: fine)").matches) inputRef.current?.focus({ preventScroll: true });
  }, [open]);
  useEffect(() => {
    if (open) listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [messages.length, open]);

  const onPointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    dragRef.current = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, bottom: position.bottom, latest: position.bottom, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (Math.abs(dx) + Math.abs(dy) > 6) drag.moved = true;
    if (!drag.moved) return;
    drag.latest = clampBottom(drag.bottom - dy, orbSize());
    setPosition({ bottom: drag.latest });
  };
  const onPointerUp = (event: PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (drag.moved) savePosition({ bottom: drag.latest });
    else if (open) closePanel();
    else setOpen(true);
  };
  // Pointer taps are handled above; this only serves keyboard activation (Enter / Space), where detail === 0.
  const onOrbClick = (event: MouseEvent<HTMLButtonElement>) => {
    if (event.detail !== 0) return;
    if (open) closePanel(); else setOpen(true);
  };
  const sendMessage = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const content = draft.trim();
    if (!content) return;
    const message: ChatMessage = { id: "user-" + Date.now(), role: "user", content, createdAt: Date.now() };
    setMessages(current => [...current, message].slice(-100));
    setDraft("");
  };

  const anchorStyle = { bottom: position.bottom } as CSSProperties;

  return (
    <div className={"fairy-layer" + (open ? " is-open" : "")} aria-label="Fairy companion">
      <aside className="fairy-panel" id="fairy-panel" ref={panelRef} aria-hidden={!open} aria-label="Fairy chat">
        <header className="fairy-panel__header">
          <div className="fairy-panel__identity">
            <span className="fairy-panel__avatar-mark" aria-hidden="true">✦</span>
            <span><strong>Fairy</strong><small>Your little companion</small></span>
          </div>
          <button className="fairy-panel__close" type="button" aria-label="Close Fairy chat" onClick={closePanel}>×</button>
        </header>
        <div className="fairy-panel__notice"><span className="fairy-panel__notice-icon" aria-hidden="true">✧</span><span>Fairy AI is coming soon. Your messages are saved locally on this device.</span></div>
        <div className="fairy-panel__messages" ref={listRef} role="log" aria-live="polite" aria-label="Chat history">
          {messages.map(message => (
            <div className={"fairy-message fairy-message--" + message.role} key={message.id}>
              {message.role === "fairy" && <span className="fairy-message__mark" aria-hidden="true">✦</span>}
              <div className="fairy-message__bubble"><span className="fairy-message__sender">{message.role === "fairy" ? "FAIRY" : "YOU"}</span><p>{message.content}</p></div>
            </div>
          ))}
        </div>
        <form className="fairy-panel__composer" onSubmit={sendMessage}>
          <label className="fairy-panel__input-label" htmlFor="fairy-message-input">MESSAGE FAIRY</label>
          <div className="fairy-panel__input-row">
            <textarea id="fairy-message-input" ref={inputRef} value={draft} onChange={event => setDraft(event.target.value)} onKeyDown={event => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); }
            }} placeholder="Write a message..." rows={2} maxLength={2000} />
            <button type="submit" disabled={!draft.trim()} aria-label="Send message"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12 20 4l-5 16-3-7-8-1Zm8 1 8-9" /></svg></button>
          </div>
          <span className="fairy-panel__hint">Enter to send · Shift + Enter for a new line</span>
        </form>
      </aside>
      {/* The anchor slides with the panel, so the orb stays flush against the panel's left edge. */}
      <div className="fairy-orb-anchor" style={anchorStyle}>
        <button className="fairy-orb" ref={orbRef} type="button" aria-controls="fairy-panel" aria-expanded={open}
          aria-label={open ? "Close Fairy chat. Drag to move." : "Open Fairy chat. Drag to move."}
          onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onClick={onOrbClick}
          onPointerCancel={() => { dragRef.current = null; }} onLostPointerCapture={() => { dragRef.current = null; }}>
          <span className="fairy-orb__aura" /><span className="fairy-orb__face" aria-hidden="true">✧</span><span className="fairy-orb__spark fairy-orb__spark--one" /><span className="fairy-orb__spark fairy-orb__spark--two" />
        </button>
      </div>
    </div>
  );
}