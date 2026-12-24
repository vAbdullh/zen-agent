import { motion, type LegacyAnimationControls } from 'framer-motion';
import { useRef, type CSSProperties } from 'react';
import type { FacePose } from './animations/expressions';
import type { FloatMode, Indicator } from './animations/stateVisuals';
import { useFloat } from './animations/behaviors';
import { Indicators } from './animations/Indicators';
import { Eyebrows } from './Eyebrows';
import { Eyes, type Gaze } from './Eyes';
import { Mouth } from './Mouth';
import { SPRING_TILT } from './animations/motion';
import { CHEEK, VIEW } from './geometry';

const FACE_CROP = '36 30 108 84';

export interface CharacterProps {
  pose: FacePose;
  gaze: Gaze;
  blinking: boolean;
  talking: boolean;
  /** Restrained iris tint for the current state. */
  tint: string;
  /** Extra pupil scale from the state (multiplies pose.pupil). */
  pupilScale?: number;
  /** Extra brow lift from the state, px. */
  browLift?: number;
  tilt: number;
  indicator: Indicator;
  float: FloatMode;
  /** Drives one-shot reactions (bounce / shake / recoil). */
  bodyControls?: LegacyAnimationControls;
  /** Static rendering (no float), e.g. the chat header avatar. */
  still?: boolean;
  /** Crop the viewBox tightly around the face (avatar use). */
  cropped?: boolean;
  /** What is behind the face; 'dark' lifts contrast slightly (see character.css). */
  backdrop?: 'dark' | 'light';
  /** Dev overlay: draw the native hit-test ellipse. */
  hitRegion?: { cx: number; cy: number; rx: number; ry: number } | null;
  className?: string;
}

/**
 * Floating Face: no head, no body — only eyes, brows and a mouth floating on
 * a transparent background in dark graphite. Purely presentational; behaviour
 * lives in CharacterAnimations.
 */
export function Character({
  pose,
  gaze,
  blinking,
  talking,
  tint,
  pupilScale = 1,
  browLift = 0,
  tilt,
  indicator,
  float,
  bodyControls,
  still,
  cropped,
  hitRegion,
  backdrop,
  className,
}: CharacterProps) {
  const floatRef = useRef<HTMLDivElement>(null);
  useFloat(floatRef, still ? 'still' : float);

  const style = { '--zen-tint': tint } as CSSProperties;
  const lift = (b: FacePose['browL']) => ({ ...b, y: b.y + browLift });

  return (
    <div className={`zen ${className ?? ''}`} style={style} data-backdrop={backdrop}>
      <div className="zen-face" ref={floatRef}>
        <svg viewBox={cropped ? FACE_CROP : `0 0 ${VIEW.w} ${VIEW.h}`} width="100%" height="100%" role="img" aria-label="ZEN">
          <defs>
            <linearGradient id="zen-sclera-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="var(--zen-sclera-top)" />
              <stop offset="0.5" stopColor="var(--zen-sclera-mid)" />
              <stop offset="1" stopColor="var(--zen-sclera-bottom)" />
            </linearGradient>
            <radialGradient id="zen-pupil-fill" cx="0.42" cy="0.38" r="0.7">
              <stop offset="0" stopColor="#24262c" />
              <stop offset="1" stopColor="#0a0b0d" />
            </radialGradient>
            <radialGradient id="zen-cheek-fill">
              <stop offset="0" stopColor="#d9aaa5" stopOpacity="0.5" />
              <stop offset="1" stopColor="#d9aaa5" stopOpacity="0" />
            </radialGradient>
            <linearGradient id="zen-lid-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#000" stopOpacity="0.38" />
              <stop offset="0.38" stopColor="#000" stopOpacity="0" />
            </linearGradient>
          </defs>

          <motion.g animate={bodyControls} style={{ originX: 0.5, originY: 0.6 }}>
            <motion.g
              initial={false}
              animate={{ rotate: tilt }}
              transition={SPRING_TILT}
              style={{ originX: 0.5, originY: 0.5 }}
            >
              <motion.g initial={false} animate={{ opacity: pose.cheeks }} transition={{ duration: 0.3 }}>
                <ellipse cx={CHEEK.leftX} cy={CHEEK.cy} rx={10} ry={5} className="zen-cheek" />
                <ellipse cx={CHEEK.rightX} cy={CHEEK.cy} rx={10} ry={5} className="zen-cheek" />
              </motion.g>

              <Eyebrows left={lift(pose.browL)} right={lift(pose.browR)} gaze={gaze} />
              <Eyes
                left={pose.eyeL}
                right={pose.eyeR}
                gaze={gaze}
                blinking={blinking}
                pupilScale={pose.pupil * pupilScale}
              />
              <Mouth shape={pose.mouth} talking={talking} />
            </motion.g>
          </motion.g>

          <Indicators indicator={indicator} />

          {hitRegion && (
            <ellipse
              cx={hitRegion.cx}
              cy={hitRegion.cy}
              rx={hitRegion.rx}
              ry={hitRegion.ry}
              className="zen-hit-overlay"
            />
          )}
        </svg>
      </div>
    </div>
  );
}
