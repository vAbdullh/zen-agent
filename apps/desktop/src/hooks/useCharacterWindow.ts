import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react';
import { NATIVE_EVENTS, type Backdrop, type PrefsView } from '@shared/types/ipc';
import { HIT_REGION } from '../components/character/geometry';
import { useCompanion } from '../state/companionStore';
import { call, currentWindow, subscribe, UI_EVENTS } from '../services/native';
import { logger } from '../services/logger';
import { useVoice } from '../state/voiceStore';
import { voiceCommand } from './useVoice';

const DRAG_THRESHOLD_PX = 4;

/**
 * Pointer handling for the character window:
 *  - press + move > 4px → native window drag (so a plain click / double-click
 *    is not swallowed by the OS move loop)
 *  - click while ZEN is talking → interrupt (barge-in by touch)
 *  - double-click → open chat
 *  - right-click → native context menu
 *  - hover → eyes follow the cursor; touching a sleeping character wakes it
 */
export function useCharacterPointer() {
  const [pointer, setPointer] = useState<{ x: number; y: number } | null>(null);
  const press = useRef<{ x: number; y: number; dragging: boolean } | null>(null);

  const interact = useCallback(() => {
    const store = useCompanion.getState();
    store.markInteraction();
    if (store.state === 'sleeping') store.setState(store.restingState, 'wake');
  }, []);

  const onPointerDown = useCallback(
    (e: PointerEvent) => {
      interact();
      if (e.button !== 0) return;
      press.current = { x: e.screenX, y: e.screenY, dragging: false };
    },
    [interact],
  );

  const onPointerMove = useCallback((e: PointerEvent) => {
    setPointer({ x: e.clientX, y: e.clientY });
    const p = press.current;
    if (!p || p.dragging || (e.buttons & 1) === 0) return;
    if (Math.hypot(e.screenX - p.x, e.screenY - p.y) < DRAG_THRESHOLD_PX) return;
    p.dragging = true;
    logger.debug('[character] drag start');
    currentWindow()
      .startDragging()
      .catch((err) => logger.error(`[character] startDragging failed: ${String(err)}`))
      .finally(() => {
        press.current = null;
      });
  }, []);

  const onPointerUp = useCallback((e: PointerEvent) => {
    const wasClick = e.button === 0 && press.current && !press.current.dragging;
    press.current = null;
    const voice = useVoice.getState().state;
    if (wasClick && (voice === 'speaking' || voice === 'thinking' || voice === 'transcribing')) {
      logger.info('[character] click → interrupt');
      void voiceCommand({ cmd: 'interrupt' }).catch(() => {});
    }
  }, []);

  const onPointerEnter = useCallback(() => interact(), [interact]);
  const onPointerLeave = useCallback(() => setPointer(null), []);

  const onDoubleClick = useCallback(() => {
    logger.info('[character] double-click → open chat');
    void call('open_chat');
  }, []);

  const onContextMenu = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    void call('show_character_menu');
  }, []);

  return {
    pointer,
    handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerEnter, onPointerLeave, onDoubleClick, onContextMenu },
  };
}

/** Reports the face's click-through ellipse to the native hit-tester. */
export function useHitRegion() {
  useEffect(() => {
    void call('set_hit_region', { region: { ...HIT_REGION } }).catch(() => {});
  }, []);
  return HIT_REGION;
}

/**
 * Backdrop behind the face: detected natively (Auto) or forced in Settings.
 * 'dark' lifts the face's contrast a little; 'light' keeps the original graphite.
 */
export function useBackdrop(prefs: PrefsView | null): Backdrop {
  const [detected, setDetected] = useState<Backdrop>('dark');
  useEffect(() => {
    void call('get_backdrop').then(setDetected).catch(() => {});
    return subscribe<Backdrop>(NATIVE_EVENTS.backdrop, (e) => setDetected(e.payload));
  }, []);
  const forced = prefs?.faceContrast;
  return forced && forced !== 'auto' ? forced : detected;
}

/** False while the character window is hidden (all animation timers pause). */
export function useCharacterVisible(): boolean {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    void currentWindow()
      .isVisible()
      .then(setVisible)
      .catch(() => {});
    return subscribe<boolean>(NATIVE_EVENTS.characterVisibility, (e) => setVisible(e.payload));
  }, []);
  return visible;
}

/** Dev-only: show the hit-test ellipse when toggled from the dev panel. */
export function useDevOverlay(): boolean {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    return subscribe<boolean>(UI_EVENTS.devOverlay, (e) => setEnabled(e.payload));
  }, []);
  return enabled;
}
