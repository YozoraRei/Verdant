import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { apiFetch } from "../auth/api.ts";
import { useAuth } from "../auth/index.ts";

type ChatMessage = { id: string; role: "user" | "fairy"; content: string; createdAt: number };
type SessionResponse = { session_id: string };
type MessageResponse = { response: string; request_id: string; model?: string; used_fallback?: boolean; attempts?: number };
const CHAT_KEY = "verdant:fairy-chat:v1";
const DEFAULT_MESSAGES: ChatMessage[] = [{ id: "fairy-welcome", role: "fairy", content: "Hello! I'm Fairy, your little companion in Verdant. Ask me anything about programming.", createdAt: 0 }];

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

function newRequestId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `fairy-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function logFairy(stage: string, details: Record<string, unknown> = {}) {
  // Never log message text, access tokens, or player-provided context.
  console.info("[Fairy]", JSON.stringify({ timestamp: new Date().toISOString(), stage, ...details }));
}

async function readError(response: Response): Promise<string> {
  try {
    const body = await response.json();
    return body?.detail?.message ?? body?.detail ?? body?.message ?? `Request failed (${response.status})`;
  } catch { return `Request failed (${response.status})`; }
}

export default function FairyLayer() {
  const auth = useAuth();
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>(readMessages);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const sessionIdRef = useRef<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const orbRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLElement>(null);

  const closePanel = useCallback(() => {
    if (panelRef.current?.contains(document.activeElement)) orbRef.current?.focus({ preventScroll: true });
    setOpen(false);
  }, []);

  useEffect(() => { try { localStorage.setItem(CHAT_KEY, JSON.stringify(messages.slice(-100))); } catch { /* Current session remains usable. */ } }, [messages]);
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") closePanel(); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, closePanel]);
  useEffect(() => {
    if (!open) return;
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
    if (window.matchMedia("(hover: hover) and (pointer: fine)").matches) inputRef.current?.focus({ preventScroll: true });
  }, [open]);
  useEffect(() => {
    if (open) listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [messages.length, open]);

  const sendMessage = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const content = draft.trim();
    if (!content || sending) return;
    if (auth.loading) {
      setConnectionError("Đang khôi phục phiên đăng nhập. Vui lòng thử lại sau giây lát.");
      return;
    }
    if (!auth.user || auth.guest) {
      const loginNotice: ChatMessage = { id: "fairy-" + Date.now(), role: "fairy", content: "Bạn cần đăng nhập tài khoản để trò chuyện với Fairy AI.", createdAt: Date.now() };
      setMessages(current => [...current, loginNotice].slice(-100));
      setConnectionError("Fairy AI yêu cầu đăng nhập.");
      return;
    }

    const requestId = newRequestId();
    const userMessage: ChatMessage = { id: "user-" + requestId, role: "user", content, createdAt: Date.now() };
    setMessages(current => [...current, userMessage].slice(-100));
    setDraft("");
    setSending(true);
    setConnectionError(null);
    const started = performance.now();
    logFairy("message.send.started", { request_id: requestId, message_chars: content.length });

    try {
      let sessionId = sessionIdRef.current;
      if (!sessionId) {
        logFairy("session.open.started", { request_id: requestId });
        const openResponse = await apiFetch("/api/ai/sessions", {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Request-ID": requestId },
        });
        if (!openResponse.ok) throw new Error(await readError(openResponse));
        const session = await openResponse.json() as SessionResponse;
        if (!session.session_id) throw new Error("Backend returned an empty Fairy session ID.");
        sessionId = session.session_id;
        sessionIdRef.current = sessionId;
        logFairy("session.open.completed", { request_id: requestId, session_id: sessionId, status: openResponse.status });
      }

      logFairy("message.api.started", { request_id: requestId, session_id: sessionId });
      const response = await apiFetch(`/api/ai/sessions/${encodeURIComponent(sessionId)}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Request-ID": requestId },
        body: JSON.stringify({ message: content }),
      });
      if (!response.ok) throw new Error(await readError(response));
      const result = await response.json() as MessageResponse;
      if (!result.response?.trim()) throw new Error("Backend returned an empty Fairy response.");
      const fairyReply: ChatMessage = { id: "fairy-" + requestId, role: "fairy", content: result.response, createdAt: Date.now() };
      setMessages(current => [...current, fairyReply].slice(-100));
      logFairy("message.send.completed", {
        request_id: requestId,
        session_id: sessionId,
        backend_request_id: result.request_id,
        model: result.model,
        used_fallback: result.used_fallback,
        attempts: result.attempts,
        duration_ms: Math.round(performance.now() - started),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown network error";
      setConnectionError(message);
      const errorReply: ChatMessage = {
        id: "fairy-error-" + requestId,
        role: "fairy",
        content: `Mình chưa thể trả lời lúc này. (${message})`,
        createdAt: Date.now(),
      };
      setMessages(current => [...current, errorReply].slice(-100));
      logFairy("message.send.failed", {
        request_id: requestId,
        session_id: sessionIdRef.current,
        error: message,
        duration_ms: Math.round(performance.now() - started),
      });
      // A session can expire between messages. Clear it so the next send opens a fresh session.
      if (/session not found|expired/i.test(message)) sessionIdRef.current = null;
    } finally {
      setSending(false);
    }
  };

  return (
    <div className={"fairy-layer" + (open ? " is-open" : "")} aria-label="Fairy companion">
      <aside className="fairy-panel" id="fairy-panel" ref={panelRef} aria-hidden={!open} aria-label="Fairy chat">
        <header className="fairy-panel__header">
          <div className="fairy-panel__identity">
            <span className="fairy-panel__avatar-mark" aria-hidden="true">✦</span>
            <span><strong>Fairy</strong><small>Your AI programming tutor</small></span>
          </div>
          <button className="fairy-panel__close" type="button" aria-label="Close Fairy chat" onClick={closePanel}>×</button>
        </header>
        <div className="fairy-panel__notice"><span className="fairy-panel__notice-icon" aria-hidden="true">✧</span><span>{auth.user ? "Fairy is ready. Ask a programming question." : "Sign in to start a conversation with Fairy AI."}</span></div>
        <div className="fairy-panel__messages" ref={listRef} role="log" aria-live="polite" aria-label="Chat history">
          {messages.map(message => (
            <div className={"fairy-message fairy-message--" + message.role} key={message.id}>
              {message.role === "fairy" && <span className="fairy-message__mark" aria-hidden="true">✦</span>}
              <div className="fairy-message__bubble"><span className="fairy-message__sender">{message.role === "fairy" ? "FAIRY" : "YOU"}</span><p>{message.content}</p></div>
            </div>
          ))}
          {sending && <div className="fairy-message fairy-message--fairy"><span className="fairy-message__mark" aria-hidden="true">✦</span><div className="fairy-message__bubble"><span className="fairy-message__sender">FAIRY</span><p>Fairy is thinking…</p></div></div>}
        </div>
        {connectionError && <div className="fairy-panel__notice" role="status"><span>{connectionError}</span></div>}
        <form className="fairy-panel__composer" onSubmit={sendMessage}>
          <label className="fairy-panel__input-label" htmlFor="fairy-message-input">MESSAGE FAIRY</label>
          <div className="fairy-panel__input-row">
            <textarea id="fairy-message-input" ref={inputRef} value={draft} onChange={event => setDraft(event.target.value)} onKeyDown={event => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); }
            }} placeholder="Write a message..." rows={2} maxLength={12000} disabled={sending || auth.loading} />
            <button type="submit" disabled={!draft.trim() || sending || auth.loading} aria-label="Send message"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12 20 4l-5 16-3-7-8-1Zm8 1 8-9" /></svg></button>
          </div>
          <span className="fairy-panel__hint">{sending ? "Fairy is thinking…" : "Enter to send · Shift + Enter for a new line"}</span>
        </form>
      </aside>
      <div className="fairy-orb-anchor">
        <button className="fairy-orb" ref={orbRef} type="button" aria-controls="fairy-panel" aria-expanded={open}
          aria-label={open ? "Close Fairy chat" : "Open Fairy chat"}
          onClick={() => { if (open) closePanel(); else setOpen(true); }}>
          <span className="fairy-orb__aura" /><span className="fairy-orb__face" aria-hidden="true">✧</span><span className="fairy-orb__spark fairy-orb__spark--one" /><span className="fairy-orb__spark fairy-orb__spark--two" />
        </button>
      </div>
    </div>
  );
}
