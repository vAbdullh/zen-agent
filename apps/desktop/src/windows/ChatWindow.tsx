import { motion, MotionConfig } from 'framer-motion';
import { useCallback, useEffect, useRef, useState } from 'react';
import { NATIVE_EVENTS } from '@shared/types/ipc';
import { ChatPanel } from '../components/chat/ChatPanel';
import { ResizeHandles } from '../components/chat/ResizeHandles';
import { useMotionReduced, usePrefs, useTheme } from '../hooks/usePrefs';
import { useVoiceSync } from '../hooks/useVoice';
import { call, currentWindow, subscribe } from '../services/native';

/**
 * Chat window. Rust shows/hides the native window; this component plays the
 * open/close animation and tells Rust when the close animation has finished.
 */
export default function ChatWindow() {
  const prefs = usePrefs();
  useTheme(prefs);
  useVoiceSync();
  const reduced = useMotionReduced(prefs);

  const [open, setOpen] = useState(false);
  const openRef = useRef(false);
  const closingRef = useRef(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const setOpenState = (value: boolean) => {
    openRef.current = value;
    setOpen(value);
  };

  useEffect(() => {
    const offOpen = subscribe(NATIVE_EVENTS.chatOpen, () => {
      closingRef.current = false;
      setOpenState(true);
      setTimeout(() => inputRef.current?.focus(), 30);
    });
    const offClose = subscribe(NATIVE_EVENTS.chatClose, () => {
      if (!openRef.current) {
        void call('hide_chat');
        return;
      }
      closingRef.current = true;
      setOpenState(false);
    });
    // Covers a reload while the window is visible.
    void currentWindow()
      .isVisible()
      .then((v) => v && setOpenState(true))
      .catch(() => {});
    return () => {
      offOpen();
      offClose();
    };
  }, []);

  const requestClose = useCallback(() => void call('request_close_chat'), []);

  // Escape is local to this window, never a global shortcut.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        requestClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [requestClose]);

  return (
    <MotionConfig reducedMotion={reduced ? 'always' : 'never'}>
      <div className="chat-root">
        <ResizeHandles />
        <motion.div
          className="chat-shell"
          initial={false}
          animate={open ? 'open' : 'closed'}
          variants={{
            open: { opacity: 1, scale: 1, y: 0 },
            closed: { opacity: 0, scale: 0.97, y: 10 },
          }}
          transition={{ duration: reduced ? 0.08 : 0.18, ease: [0.2, 0.8, 0.2, 1] }}
          onAnimationComplete={(definition) => {
            if (definition === 'closed' && closingRef.current) {
              closingRef.current = false;
              void call('hide_chat');
            }
          }}
          style={{ transformOrigin: '50% 100%' }}
        >
          <ChatPanel onClose={requestClose} onSettings={() => void call('open_settings')} inputRef={inputRef} />
        </motion.div>
      </div>
    </MotionConfig>
  );
}
