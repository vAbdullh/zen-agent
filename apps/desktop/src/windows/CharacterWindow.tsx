import { MotionConfig } from 'framer-motion';
import { useShallow } from 'zustand/react/shallow';
import { CharacterAnimations } from '../components/character/CharacterAnimations';
import { useAutoSleep, useCompanionBridge } from '../hooks/useCompanionBridge';
import { useBackdrop, useCharacterPointer, useCharacterVisible, useDevOverlay, useHitRegion } from '../hooks/useCharacterWindow';
import { useMotionReduced, usePrefs } from '../hooks/usePrefs';
import { useVoiceCharacter, useVoiceSync } from '../hooks/useVoice';
import { useCompanion } from '../state/companionStore';
import { useVoice } from '../state/voiceStore';

/** The always-on-top, transparent, frameless companion window. */
export default function CharacterWindow() {
  const prefs = usePrefs();
  const reduced = useMotionReduced(prefs);
  const visible = useCharacterVisible();
  const paused = !visible;

  useCompanionBridge();
  useAutoSleep(paused);
  useVoiceSync();
  useVoiceCharacter();
  const speechLevel = useVoice((v) => (v.state === 'speaking' ? v.level : null));
  const listenLevel = useVoice((v) => (v.state === 'listening' ? v.inputLevel : 0));

  const { state, expression, expressionLocked, lastInteraction } = useCompanion(
    useShallow((s) => ({
      state: s.state,
      expression: s.expression,
      expressionLocked: s.expressionLocked,
      lastInteraction: s.lastInteraction,
    })),
  );

  const { pointer, handlers } = useCharacterPointer();
  const region = useHitRegion();
  const overlay = useDevOverlay();
  const backdrop = useBackdrop(prefs);

  return (
    <MotionConfig reducedMotion={reduced ? 'always' : 'never'}>
      <div className="character-window" {...handlers}>
        <CharacterAnimations
          state={state}
          expression={expression}
          expressionLocked={expressionLocked}
          lastInteraction={lastInteraction}
          reduced={reduced}
          paused={paused}
          pointer={pointer}
          hitRegion={overlay ? region : null}
          backdrop={backdrop}
          speechLevel={speechLevel}
          listenLevel={listenLevel}
        />
      </div>
    </MotionConfig>
  );
}
