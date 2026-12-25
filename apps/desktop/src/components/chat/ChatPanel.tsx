import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { VOICE_EVENT, type VoiceEvent } from '@shared/types/ipc';
import { call, subscribe } from '../../services/native';
import { voiceCommand } from '../../hooks/useVoice';
import { describeVoice, useVoice } from '../../state/voiceStore';
import { Avatar } from './Avatar';

export interface ChatMessage {
  id: number;
  from: 'zen' | 'user' | 'system';
  text: string;
  voice?: boolean;
}

const INTRO: ChatMessage[] = [
  { id: 1, from: 'zen', text: "Hi! I'm ZEN. Say “Hey ZEN” and ask me something, or type below." },
  {
    id: 2,
    from: 'zen',
    text: "My real brain arrives in a later phase — for now I answer simple things like the time or the date. Interrupt me any time by saying “Hey ZEN”, clicking me, or pressing the mic button.",
  },
];

interface ChatPanelProps {
  onClose: () => void;
  onSettings: () => void;
  inputRef: React.RefObject<HTMLTextAreaElement | null>;
}

const BUSY = new Set(['transcribing', 'thinking', 'speaking']);

export function ChatPanel({ onClose, onSettings, inputRef }: ChatPanelProps) {
  const [messages, setMessages] = useState<ChatMessage[]>(INTRO);
  const [draft, setDraft] = useState('');
  const listRef = useRef<HTMLDivElement>(null);
  const nextId = useRef(INTRO.length + 1);
  const replyId = useRef<number | null>(null);
  const offlineNoticeShown = useRef(false);

  const voice = useVoice(
    useShallow((v) => ({ service: v.service, state: v.state, mic: v.mic, progress: v.progress, error: v.error })),
  );
  const online = voice.service === 'running';
  const status = describeVoice(voice);

  const push = (msg: Omit<ChatMessage, 'id'>) => {
    const id = nextId.current++;
    setMessages((m) => [...m, { id, ...msg }]);
    return id;
  };

  // Spoken (and typed) turns from the voice service.
  useEffect(
    () =>
      subscribe<VoiceEvent>(VOICE_EVENT, (e) => {
        const ev = e.payload;
        if (ev.type === 'transcript') {
          replyId.current = null;
          push({ from: 'user', text: ev.text, voice: true });
        } else if (ev.type === 'response_delta') {
          if (replyId.current === null) {
            replyId.current = push({ from: 'zen', text: ev.text });
          } else {
            const id = replyId.current;
            setMessages((m) => m.map((x) => (x.id === id ? { ...x, text: x.text + ev.text } : x)));
          }
        } else if (ev.type === 'response') {
          const id = replyId.current;
          if (id === null) push({ from: 'zen', text: ev.text });
          else setMessages((m) => m.map((x) => (x.id === id ? { ...x, text: ev.text } : x)));
          replyId.current = null;
        } else if (ev.type === 'interrupted') {
          replyId.current = null;
        }
      }),
    [],
  );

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
    setDraft('');
    push({ from: 'user', text });
    if (online) {
      replyId.current = null;
      void voiceCommand({ cmd: 'ask', text }).catch(() =>
        push({ from: 'system', text: 'ZEN could not answer — the voice service is not responding.' }),
      );
    } else if (!offlineNoticeShown.current) {
      offlineNoticeShown.current = true;
      push({ from: 'system', text: `Voice is not running (${status.toLowerCase()}), so ZEN can't answer yet.` });
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send();
    }
  };

  const busy = BUSY.has(voice.state);
  const listening = voice.state === 'listening';
  const onMic = () => {
    const cmd = busy ? 'interrupt' : listening ? 'cancel' : 'listen';
    void voiceCommand({ cmd }).catch(() => {});
  };
  const micLabel = busy ? 'Interrupt ZEN' : listening ? 'Stop listening' : 'Talk to ZEN';
  const banner = voiceBanner(voice.service, voice.mic, voice.error);

  return (
    <>
      <header className="chat-header" data-tauri-drag-region>
        <Avatar />
        <div className="chat-identity" data-tauri-drag-region>
          <div className="chat-name" data-tauri-drag-region>
            ZEN
          </div>
          <div className="chat-status" data-tauri-drag-region data-voice={online ? voice.state : voice.service}>
            <span className="chat-status-dot" /> {status}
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

      {banner && (
        <div className="voice-banner" role="status">
          <span>{banner.text}</span>
          {banner.action && (
            <button className="voice-banner-action" onClick={banner.action.run}>
              {banner.action.label}
            </button>
          )}
        </div>
      )}

      <div className="chat-messages" ref={listRef} role="log" aria-live="polite">
        {messages.map((m) => (
          <div key={m.id} className={`bubble bubble-${m.from}`} data-voice={m.voice || undefined}>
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
          <button
            className="mic-button"
            data-state={busy ? 'busy' : listening ? 'listening' : 'idle'}
            onClick={onMic}
            disabled={!online}
            title={micLabel}
            aria-label={micLabel}
          >
            {busy ? (
              <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden>
                <rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden>
                <rect x="9" y="3" width="6" height="11" rx="3" fill="none" stroke="currentColor" strokeWidth="1.8" />
                <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              </svg>
            )}
          </button>
          <button className="send-button" onClick={send} disabled={!draft.trim()} aria-label="Send">
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden>
              <path d="M12 19V5M5 12l7-7 7 7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
            </svg>
          </button>
        </div>
        <div className="composer-hint">Enter to send · “Hey ZEN” or the mic to talk · Esc to close</div>
      </footer>
    </>
  );
}

type Banner = { text: string; action?: { label: string; run: () => void } };

function voiceBanner(service: string, mic: string | null, error: { message: string } | null): Banner | null {
  const openPrivacy = () => void call('open_mic_settings').catch(() => {});
  if (service === 'running') {
    if (mic === 'denied') {
      return { text: 'Windows is blocking the microphone for desktop apps.', action: { label: 'Open settings', run: openPrivacy } };
    }
    if (mic === 'missing') return { text: 'No microphone found. Plug one in — ZEN will pick it up.' };
    if (mic === 'silent') {
      return { text: 'The microphone only sends silence. Is it muted?', action: { label: 'Privacy settings', run: openPrivacy } };
    }
    return null;
  }
  if (service === 'failed') {
    return {
      text: error?.message ?? 'The voice service stopped.',
      action: { label: 'Retry', run: () => void call('voice_restart').catch(() => {}) },
    };
  }
  if (service === 'missing') return { text: error?.message ?? 'The voice service is not installed.' };
  return null;
}
