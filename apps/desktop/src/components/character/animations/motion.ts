import type { Transition } from 'framer-motion';

/**
 * Shared transitions. Every spring stops as soon as the remaining motion is
 * sub-pixel: Framer's default rest thresholds let springs keep animating
 * invisibly for 1–2 s, and in a transparent WebView2 window each of those
 * frames costs real GPU time. Gaze uses short finite tweens for the same reason.
 */
const REST = { restDelta: 0.3, restSpeed: 2 } as const;

export const SPRING_SHAPE: Transition = { type: 'spring', stiffness: 320, damping: 28, mass: 0.7, ...REST };
export const SPRING_SOFT: Transition = { type: 'spring', stiffness: 260, damping: 24, ...REST };
export const SPRING_TILT: Transition = { type: 'spring', stiffness: 120, damping: 16, ...REST };
export const GAZE: Transition = { duration: 0.32, ease: [0.3, 0.7, 0.3, 1] };
export const BLINK: Transition = { duration: 0.07, ease: 'easeOut' };
export const TALK: Transition = { duration: 0.08, ease: 'easeOut' };
