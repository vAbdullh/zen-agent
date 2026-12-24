/**
 * Floating Face proportions, in SVG user units. The viewBox matches the
 * 180x140 character window 1:1, so these are also logical (CSS) pixels,
 * which is what the native hit-test region uses.
 *
 * There is no head or body: the eyes, brows and mouth float on their own.
 */
export const VIEW = { w: 180, h: 140 } as const;

export const FACE_CENTER = { x: 90, y: 72 } as const;

export const EYE = { leftX: 66, rightX: 114, cy: 66, w: 26, h: 30 } as const;
/** Whole-eye drift for gaze = ±1 (the face "turns" slightly). */
export const EYE_SHIFT = { x: 2.5, y: 2 } as const;
/** Pupil travel inside the eye for gaze = ±1. */
export const PUPIL = { r: 7.2, rangeX: 5.5, rangeY: 6 } as const;

export const BROW = { y: 42, halfWidth: 9 } as const;
export const MOUTH = { cx: 90, cy: 98 } as const;
export const CHEEK = { leftX: 52, rightX: 128, cy: 88 } as const;

/** Interactive region (ellipse) reported to the native hit-tester. */
export const HIT_REGION = { cx: 90, cy: 72, rx: 56, ry: 42 } as const;
