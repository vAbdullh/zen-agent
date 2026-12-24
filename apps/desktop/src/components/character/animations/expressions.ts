import type { Expression } from '../../../types/companion';

/** Eye drawn as a rounded graphite shape with a pupil, or as an arc (happy ^ / closed ‿). */
export interface EyeShape {
  /** Height factor; 1 = default eye height. */
  open: number;
  /** Width factor. */
  width: number;
  /** When set, draw an arc instead: negative bulges up (^), positive bulges down (‿). */
  arc: number | null;
  /** Vertical offset in px (positive = down). */
  lift: number;
}

export interface BrowShape {
  /** Vertical offset in px (negative = raised). */
  y: number;
  /** Degrees, clockwise. Left brow +: inner end down. Right brow −: inner end down. */
  rotate: number;
  opacity: number;
}

/** Mouth as two quadratic curves between the corners (same structure for every shape, so paths morph). */
export interface MouthShape {
  /** Half-width in px. */
  width: number;
  /** Upper lip control-point offset (negative = up). */
  top: number;
  /** Lower lip control-point offset (positive = down). */
  bottom: number;
  /** Vertical offset in px. */
  y: number;
  /** Corner tilt in px (positive raises the right corner). */
  tilt: number;
}

export interface FacePose {
  eyeL: EyeShape;
  eyeR: EyeShape;
  /** Pupil size factor (surprise/focus contract, curiosity dilates). */
  pupil: number;
  browL: BrowShape;
  browR: BrowShape;
  mouth: MouthShape;
  /** Warmth under the eyes, 0..1. */
  cheeks: number;
}

const eye = (open = 1, width = 1, arc: number | null = null, lift = 0): EyeShape => ({ open, width, arc, lift });
const brow = (y = 0, rotate = 0, opacity = 0.85): BrowShape => ({ y, rotate, opacity });
const mouth = (width: number, top: number, bottom: number, y = 0, tilt = 0): MouthShape => ({ width, top, bottom, y, tilt });

export const EXPRESSION_POSES: Record<Expression, FacePose> = {
  neutral: {
    eyeL: eye(),
    eyeR: eye(),
    pupil: 1,
    browL: brow(0, 0, 0.6),
    browR: brow(0, 0, 0.6),
    mouth: mouth(6, 1.2, 3),
    cheeks: 0,
  },
  curious: {
    eyeL: eye(1.08, 1.04),
    eyeR: eye(0.9),
    pupil: 1.12,
    browL: brow(-5, -10),
    browR: brow(1, 3, 0.65),
    mouth: mouth(3.5, 0.6, 2.4, 0, -0.8),
    cheeks: 0,
  },
  happy: {
    eyeL: eye(1, 1, -8),
    eyeR: eye(1, 1, -8),
    pupil: 1,
    browL: brow(-3, -4, 0.6),
    browR: brow(-3, 4, 0.6),
    mouth: mouth(9, 0.8, 8.5),
    cheeks: 1,
  },
  confused: {
    eyeL: eye(0.78, 0.95),
    eyeR: eye(1.05),
    pupil: 0.95,
    browL: brow(-1, 14),
    browR: brow(-5, 6),
    mouth: mouth(5.5, 0.3, 0.8, 1, 2.2),
    cheeks: 0,
  },
  surprised: {
    eyeL: eye(1.18, 1.1),
    eyeR: eye(1.18, 1.1),
    pupil: 0.72,
    browL: brow(-7, -4),
    browR: brow(-7, 4),
    mouth: mouth(3.4, -3.4, 3.6, 1),
    cheeks: 0,
  },
  bored: {
    eyeL: eye(0.46, 1.04, null, 5),
    eyeR: eye(0.46, 1.04, null, 5),
    pupil: 1,
    browL: brow(3, 0, 0.45),
    browR: brow(3, 0, 0.45),
    mouth: mouth(4.5, 0.4, 0.6, 1),
    cheeks: 0,
  },
  focused: {
    eyeL: eye(0.68, 1.04, null, 2),
    eyeR: eye(0.68, 1.04, null, 2),
    pupil: 0.85,
    browL: brow(3, 13),
    browR: brow(3, -13),
    mouth: mouth(4.5, 0.3, 0.9),
    cheeks: 0,
  },
};

/** Eyes gently closed (sleep). */
export const CLOSED_EYE: EyeShape = eye(1, 1, 4.5, 4);
/** Relaxed, slightly open sleeping mouth. */
export const SLEEP_MOUTH: MouthShape = mouth(3, -0.6, 2.4, 1);
/** Fully open mouth for speech; blended with the expression's mouth. */
export const SPEAK_OPEN: MouthShape = mouth(6, -1.8, 7, 0);

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export function blendMouth(a: MouthShape, b: MouthShape, t: number): MouthShape {
  return {
    width: lerp(a.width, b.width, t),
    top: lerp(a.top, b.top, t),
    bottom: lerp(a.bottom, b.bottom, t),
    y: lerp(a.y, b.y, t),
    tilt: lerp(a.tilt, b.tilt, t),
  };
}
