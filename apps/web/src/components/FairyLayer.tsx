import { useEffect, useRef, useState, type CSSProperties, type FormEvent, type PointerEvent } from "react";

type ChatMessage = { id: string; role: "user" | "fairy"; content: string; createdAt: number };
type FairyPosition = { right: number; bottom: number };
const CHAT_KEY = "verdant:fairy-chat:v1";
const POSITION_KEY = "verdant:fairy-position:v1";
const DEFAULT_MESSAGES: ChatMessage[] = [{ id: "fairy-welcome", role: "fairy", content: "Hello! I'm Fairy, your little companion in Verdant. The AI tutor is not connected yet, but you can try the chat interface here.", createdAt: 0 }];

function readMessages(): ChatMessage[] {
  try {
    const value = localStorage.getItem(CHAT_KEY);
    if (!value) return DEFAULT_MESSAGES;
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return DEFAULT_MESSAGES;
    return parsed.filter((item): item is ChatMessage => item !== null && typeof item === "object" && typeof item.id === "string" && (item.role === "user" || item.role === "fairy") && typeof item.content === "string" && typeof item.createdAt === "number").slice(-100);
  } catch { return DEFAULT_MESSAGES; }
}

function readPosition(): FairyPosition {
  try {
    const parsed = JSON.parse(localStorage.getItem(POSITION_KEY) ?? "null") as Partial<FairyPosition> | null;
    if (parsed && Number.isFinite(parsed.right) && Number.isFinite(parsed.bottom)) return { right: Math.max(8, parsed.right!), bottom: Math.max(8, parsed.bottom!) };
  } catch { /* Storage may be unavailable. */ }
  return { right: 24, bottom: 24 };
}

export default function FairyLayer() {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>(readMessages);
  const [position, setPosition] = useState<FairyPosition>(readPosition);
  const [draft, setDraft] = useState("");
  const dragRef = useRef<{ pointerId: number; startX: number; startY: number; right: number; bottom: number; moved: boolean } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => { try { localStorage.setItem(CHAT_KEY, JSON.stringify(messages.slice(-100))); } catch { /* Current session remains usable. */ } }, [messages]);
  useEffect(() => { try { localStorage.setItem(POSITION_KEY, JSON.stringify(position)); } catch { /* Position remains until reload. */ } }, [position]);
  useEffect(() => {
    if (!open) return;
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
    inputRef.current?.focus();
  }, [open, messages.length]);

  const onPointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    dragRef.current = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, right: position.right, bottom: position.bottom, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (Math.abs(dx) + Math.abs(dy) > 5) drag.moved = true;
    if (!drag.moved) return;
    setPosition({ right: Math.max(8, Math.min(window.innerWidth - 70, drag.right - dx)), bottom: Math.max(8, Math.min(window.innerHeight - 70, drag.bottom - dy)) });
  };
  const onPointerUp = (event: PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (!drag.moved) setOpen(value => !value);
    dragRef.current = null;
  };
  const sendMessage = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const content = draft.trim();
    if (!content) return;
    setMessages(current => [...current, { id: "user-" + Date.now(), role: "user", content, createdAt: Date.now() }].slice(-100));
    setDraft("");
  };

  const dockStyle = {
    right: position.right,
    bottom: position.bottom,
    "--fairy-dock-right": `${position.right}px`,
  } as CSSProperties;

  return (
    <div className={"fairy-layer" + (open ? " is-open" : "")} aria-label="Fairy companion">
      <div className="fairy-dock" style={dockStyle}>
        <aside className="fairy-panel" aria-hidden={!open} inert={!open} aria-label="Fairy chat">
          <header className="fairy-panel__header">
            <div className="fairy-panel__identity">
              <span className="fairy-panel__avatar-mark" aria-hidden="true">✦</span>
              <span><strong>Fairy</strong><small>Your little companion</small></span>
            </div>
            <button className="fairy-panel__close" type="button" aria-label="Close Fairy chat" onClick={() => setOpen(false)}>×</button>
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
                if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); }
              }} placeholder="Write a message..." rows={2} maxLength={2000} />
              <button type="submit" disabled={!draft.trim()} aria-label="Send message"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12 20 4l-5 16-3-7-8-1Zm8 1 8-9" /></svg></button>
            </div>
            <span className="fairy-panel__hint">Enter to send · Shift + Enter for a new line</span>
          </form>
        </aside>
        <button className="fairy-orb" type="button" aria-label={open ? "Fairy chat is open. Drag to move or click to close." : "Open Fairy chat. Drag to move."} aria-expanded={open}
          onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
          onPointerCancel={() => { dragRef.current = null; }} onLostPointerCapture={() => { dragRef.current = null; }}>
          <span className="fairy-orb__aura" /><span className="fairy-orb__face" aria-hidden="true">✧</span><span className="fairy-orb__spark fairy-orb__spark--one" /><span className="fairy-orb__spark fairy-orb__spark--two" />
        </button>
      </div>
    </div>
  );
}
