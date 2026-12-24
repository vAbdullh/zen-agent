import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Avatar } from './Avatar';

export interface ChatMessage {
  id: number;
  from: 'zen' | 'user' | 'system';
  text: string;
}

const PLACEHOLDER: ChatMessage[] = [
  { id: 1, from: 'zen', text: "Hi! I'm ZEN. I live on your desktop now." },
  {
    id: 2,
    from: 'zen',
    text: "My brain isn't connected yet — that arrives in the next phase. For now you can drag me around, double-click me, or press Esc to tuck this window away.",
  },
  { id: 3, from: 'user', text: 'What can you do right now?' },
  { id: 4, from: 'zen', text: 'Float, blink, look around and keep you company. Ctrl + Space toggles this chat.' },
];

interface ChatPanelProps {
  onClose: () => void;
  onSettings: () => void;
  inputRef: React.RefObject<HTMLTextAreaElement | null>;
}

/** Visual placeholder chat. Not connected to any AI model. */
export function ChatPanel({ onClose, onSettings, inputRef }: ChatPanelProps) {
  const [messages, setMessages] = useState<ChatMessage[]>(PLACEHOLDER);
  const [draft, setDraft] = useState('');
  const listRef = useRef<HTMLDivElement>(null);
  const nextId = useRef(PLACEHOLDER.length + 1);
  const noticeShown = useRef(false);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages]);

  // Auto-grow the textarea up to ~5 lines.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  }, [draft, inputRef]);

  const send = () => {
    const text = draft.trim();
    if (!text) return;
    const added: ChatMessage[] = [{ id: nextId.current++, from: 'user', text }];
    if (!noticeShown.current) {
      noticeShown.current = true;
      added.push({ id: nextId.current++, from: 'system', text: 'Messages stay local — no AI is connected in Phase 1.' });
    }
    setMessages((m) => [...m, ...added]);
    setDraft('');
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send();
    }
  };

  return (
    <>
      <header className="chat-header" data-tauri-drag-region>
        <Avatar />
        <div className="chat-identity" data-tauri-drag-region>
          <div className="chat-name" data-tauri-drag-region>
            ZEN
          </div>
          <div className="chat-status" data-tauri-drag-region>
            <span className="chat-status-dot" /> Offline preview
          </div>
        </div>
        <button className="icon-button" onClick={onSettings} title="Settings" aria-label="Settings">
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden>
            <path
              d="M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm7.4-2.5.1-1-.1-1 2-1.6-2-3.4-2.4 1a7 7 0 0 0-1.7-1l-.4-2.5h-4l-.4 2.5a7 7 0 0 0-1.7 1l-2.4-1-2 3.4L4.6 11l-.1 1 .1 1-2 1.6 2 3.4 2.4-1a7 7 0 0 0 1.7 1l.4 2.5h4l.4-2.5a7 7 0 0 0 1.7-1l2.4 1 2-3.4-2-1.6Z"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinejoin="round"
            />
          </svg>
        </button>
        <button className="icon-button" onClick={onClose} title="Close (Esc)" aria-label="Close chat">
          <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden>
            <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
        </button>
      </header>

      <div className="chat-messages" ref={listRef} role="log" aria-live="polite">
        {messages.map((m) => (
          <div key={m.id} className={`bubble bubble-${m.from}`}>
            {m.text}
          </div>
        ))}
      </div>

      <footer className="chat-composer">
        <div className="composer-box">
          <textarea
            ref={inputRef}
            rows={1}
            value={draft}
            placeholder="Message ZEN…"
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={onKeyDown}
            aria-label="Message"
          />
          <button className="send-button" onClick={send} disabled={!draft.trim()} aria-label="Send">
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden>
              <path d="M12 19V5M5 12l7-7 7 7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
            </svg>
          </button>
        </div>
        <div className="composer-hint">Enter to send · Shift+Enter new line · Esc to close</div>
      </footer>
    </>
  );
}
