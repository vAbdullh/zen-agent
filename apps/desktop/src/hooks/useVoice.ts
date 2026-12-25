import { useEffect } from 'react';
import { VOICE_EVENT, type VoiceCommand, type VoiceEvent, type VoiceState } from '@shared/types/ipc';
import { call, subscribe } from '../services/native';
import { logger } from '../services/logger';
import { useCompanion } from '../state/companionStore';
import { useVoice } from '../state/voiceStore';
import type { CompanionState } from '../types/companion';

export function voiceCommand(command: VoiceCommand): Promise<void> {
  return call('voice_command', { command }).catch((err) => {
    logger.warn(`[voice] ${command.cmd} failed: ${String(err)}`);
    throw err;
  });
}

/** Mirror the voice service into this window's voice store. Call once per window. */
export function useVoiceSync() {
  useEffect(() => {
    const store = useVoice.getState;
    void call('voice_status')
      .then((s) => store().hydrate(s))
      .catch(() => {});
    return subscribe<VoiceEvent>(VOICE_EVENT, (e) => store().apply(e.payload));
  }, []);
}

/** Voice pipeline state -> character state. Expressions are left alone. */
const VOICE_TO_CHARACTER: Partial<Record<VoiceState, CompanionState>> = {
  listening: 'listening',
  transcribing: 'processing',
  thinking: 'thinking',
  speaking: 'speaking',
};
const VOICE_DRIVEN = new Set<CompanionState>(Object.values(VOICE_TO_CHARACTER));

/**
 * Character window: drive the companion's state from the voice pipeline.
 * When the pipeline goes back to waiting for the wake word, the character
 * returns to its resting state (idle, or listening while the chat is open).
 */
export function useVoiceCharacter() {
  useEffect(() => {
    const companion = useCompanion.getState;
    const unsubscribeState = useVoice.subscribe((v, prev) => {
      if (v.state === prev.state) return;
      const target = VOICE_TO_CHARACTER[v.state];
      const c = companion();
      if (target) {
        c.markInteraction(); // wakes a sleeping character, resets boredom
        c.setState(target, `voice:${v.state}`);
      } else if (VOICE_DRIVEN.has(c.state)) {
        c.setState(c.restingState, `voice:${v.state}`);
      }
    });
    const unsubscribeEvents = subscribe<VoiceEvent>(VOICE_EVENT, (e) => {
      const ev = e.payload;
      if (ev.type === 'error' && ev.code === 'turn_failed') companion().setState('error', 'voice:error');
    });
    return () => {
      unsubscribeState();
      unsubscribeEvents();
    };
  }, []);
}
