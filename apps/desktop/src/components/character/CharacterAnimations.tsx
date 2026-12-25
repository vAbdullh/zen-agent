import { useAnimationControls } from 'framer-motion';
import { useEffect, useMemo } from 'react';
import type { CompanionState, Expression } from '../../types/companion';
import {
  blendMouth,
  CLOSED_EYE,
  EXPRESSION_POSES,
  SLEEP_MOUTH,
  SPEAK_OPEN,
  type EyeShape,
  type FacePose,
} from './animations/expressions';
import { useBlink, useGaze, useIdleBehavior, useSpeech } from './animations/behaviors';
import { STATE_VISUALS, type BodyAction, type StateVisual } from './animations/stateVisuals';
import { Character } from './Character';
import { FACE_CENTER } from './geometry';

interface CharacterAnimationsProps {
  state: CompanionState;
  expression: Expression;
  expressionLocked: boolean;
  lastInteraction: number;
  /** Reduced motion (Windows animation setting or user preference). */
  reduced: boolean;
  /** Window hidden: stop every timer. */
  paused: boolean;
  pointer: { x: number; y: number } | null;
  hitRegion?: { cx: number; cy: number; rx: number; ry: number } | null;
  backdrop?: 'dark' | 'light';
  /** Live loudness of ZEN's voice (0..1) while really speaking; null = simulated mouth. */
  speechLevel?: number | null;
  /** Live loudness of the user's voice (0..1) while listening. */
  listenLevel?: number;
}

const scaleEye = (eye: EyeShape, k: number): EyeShape => (eye.arc === null ? { ...eye, open: eye.open * k } : eye);

function composePose(expression: Expression, visual: StateVisual, speech: number): FacePose {
  const base = EXPRESSION_POSES[expression];
  let { eyeL, eyeR, mouth } = base;

  if (visual.closedEyes) {
    eyeL = CLOSED_EYE;
    eyeR = CLOSED_EYE;
    mouth = SLEEP_MOUTH;
  } else if (visual.eyeScale) {
    eyeL = scaleEye(eyeL, visual.eyeScale);
    eyeR = scaleEye(eyeR, visual.eyeScale);
  }
  if (visual.speaking) mouth = blendMouth(mouth, SPEAK_OPEN, speech);

  return { ...base, eyeL, eyeR, mouth };
}

const ACTIONS: Record<Exclude<BodyAction, null>, Parameters<ReturnType<typeof useAnimationControls>['start']>[0]> = {
  bounce: {
    y: [0, -10, 0, -4, 0],
    scaleY: [1, 1.04, 0.96, 1.02, 1],
    transition: { duration: 0.75, ease: 'easeOut' },
  },
  shake: {
    x: [0, -5, 5, -4, 4, -2, 0],
    transition: { duration: 0.5, ease: 'easeInOut' },
  },
  recoil: {
    y: [0, 3, 0],
    scale: [1, 0.94, 1],
    transition: { duration: 0.35, ease: 'easeOut' },
  },
};

/**
 * Behaviour layer: turns (state, expression) into a living face — blinking,
 * gaze, speech, idle personality and one-shot reactions — and renders the
 * presentational <Character>.
 */
export function CharacterAnimations({
  state,
  expression,
  expressionLocked,
  lastInteraction,
  reduced,
  paused,
  pointer,
  hitRegion,
  backdrop,
  speechLevel = null,
  listenLevel = 0,
}: CharacterAnimationsProps) {
  const visual = STATE_VISUALS[state];

  const ambient = useIdleBehavior(
    state === 'idle' && !expressionLocked && expression === 'neutral',
    paused,
    lastInteraction,
  );
  const face = ambient ?? expression;

  const blinking = useBlink(visual.closedEyes ? 'off' : visual.blink, paused);
  const gaze = useGaze(visual.gaze, {
    paused,
    reduced,
    pointer: visual.closedEyes ? null : pointer,
    origin: FACE_CENTER,
  });
  const realSpeech = speechLevel !== null && !!visual.speaking;
  const simulated = useSpeech(!!visual.speaking && !realSpeech, paused, reduced);
  // Real audio: the mouth follows what the user hears (softened under reduced motion).
  const speech = realSpeech ? Math.min(1, speechLevel * 1.15) * (reduced ? 0.5 : 1) : simulated;
  // Listening: pupils open up slightly with the user's voice.
  const pupilScale = (visual.pupilScale ?? 1) * (state === 'listening' && !reduced ? 1 + 0.12 * listenLevel : 1);

  const pose = useMemo(() => composePose(face, visual, speech), [face, visual, speech]);

  // One-shot reaction when entering a state (skipped under reduced motion).
  const controls = useAnimationControls();
  useEffect(() => {
    const action = visual.action;
    if (!action || reduced || paused) return;
    void controls.start(ACTIONS[action]);
    return () => controls.stop();
  }, [state, visual.action, reduced, paused, controls]);

  const curiousTilt = face === 'curious' ? -5 : 0;

  return (
    <Character
      pose={pose}
      gaze={gaze}
      blinking={blinking}
      talking={!!visual.speaking}
      tint={visual.tint}
      pupilScale={pupilScale}
      browLift={visual.browLift}
      tilt={reduced ? 0 : visual.tilt + curiousTilt}
      indicator={visual.indicator}
      float={reduced || paused ? 'still' : visual.float}
      bodyControls={controls}
      hitRegion={hitRegion}
      backdrop={backdrop}
    />
  );
}
