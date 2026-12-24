import { useEffect } from 'react';
import { NATIVE_EVENTS } from '@shared/types/ipc';
import { useCompanion } from '../state/companionStore';
import { publishSnapshot, subscribe, UI_EVENTS } from '../services/native';
import type { StateRequest } from '../types/companion';

/**
 * Character-window glue between Tauri events and the pure state store:
 *  - state requests from other windows (dev panel, chat) → store
 *  - chat visibility → resting state (listening while chat is open)
 *  - store changes → snapshot for the dev panel
 */
export function useCompanionBridge() {
  useEffect(() => {
    const store = useCompanion.getState;
    const publish = () => {
      const { state, expression, expressionLocked } = store();
      void publishSnapshot({ state, expression, expressionLocked }).catch(() => {});
    };

    const unsubscribers = [
      subscribe<StateRequest>(UI_EVENTS.setState, (e) => store().apply({ source: 'ipc', ...e.payload })),
      subscribe<boolean>(NATIVE_EVENTS.chatVisibility, (e) => store().setRestingState(e.payload ? 'listening' : 'idle')),
      subscribe(UI_EVENTS.requestSnapshot, publish),
      useCompanion.subscribe((s, prev) => {
        if (s.state !== prev.state || s.expression !== prev.expression || s.expressionLocked !== prev.expressionLocked) {
          publish();
        }
      }),
    ];
    return () => unsubscribers.forEach((off) => off());
  }, []);
}

const AUTO_SLEEP_MS = 5 * 60_000;

/** Falls asleep after 5 idle minutes without interaction. One timer, re-armed on interaction. */
export function useAutoSleep(paused: boolean) {
  const state = useCompanion((s) => s.state);
  const lastInteraction = useCompanion((s) => s.lastInteraction);

  useEffect(() => {
    if (paused || state !== 'idle') return;
    const remaining = Math.max(0, AUTO_SLEEP_MS - (Date.now() - lastInteraction));
    const timer = setTimeout(() => useCompanion.getState().setState('sleeping', 'auto-sleep'), remaining);
    return () => clearTimeout(timer);
  }, [state, lastInteraction, paused]);
}
