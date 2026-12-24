import type { CompanionState } from '../../../types/companion';

export type GazeMode = 'wander' | 'forward' | 'up' | 'down' | 'scan';
export type BlinkMode = 'normal' | 'slow' | 'off';
export type Indicator = 'sleep' | 'thinking' | 'processing' | 'sparkles' | 'question' | null;
export type BodyAction = 'bounce' | 'shake' | 'recoil' | null;
export type FloatMode = 'normal' | 'slow' | 'still';

/** How a behavioural state looks, independent of the facial expression. */
export interface StateVisual {
  /** Restrained iris tint — the only colour in the face. */
  tint: string;
  gaze: GazeMode;
  blink: BlinkMode;
  closedEyes?: boolean;
  /** Multiplier on eye openness (attentive = wider). */
  eyeScale?: number;
  /** Multiplier on pupil size. */
  pupilScale?: number;
  /** Extra brow lift in px (negative = raised, attentive). */
  browLift?: number;
  speaking?: boolean;
  /** Face tilt in degrees. */
  tilt: number;
  indicator: Indicator;
  /** One-shot reaction played on entering the state. */
  action: BodyAction;
  float: FloatMode;
}

/** Desaturated tints: a hint of mood, never neon. */
export const TINT = {
  graphite: '#8b919b',
  dim: '#6c717a',
  steel: '#7f9cb4',
  lavender: '#9a91b6',
  amber: '#b6a07c',
  sage: '#8fb39b',
  rose: '#b88c87',
  sand: '#b7ae88',
} as const;

export const STATE_VISUALS: Record<CompanionState, StateVisual> = {
  idle: { tint: TINT.graphite, gaze: 'wander', blink: 'normal', tilt: 0, indicator: null, action: null, float: 'normal' },
  sleeping: { tint: TINT.dim, gaze: 'forward', blink: 'off', closedEyes: true, tilt: 4, indicator: 'sleep', action: null, float: 'slow' },
  listening: { tint: TINT.steel, gaze: 'forward', blink: 'normal', eyeScale: 1.08, pupilScale: 1.12, browLift: -3, tilt: 0, indicator: null, action: null, float: 'normal' },
  thinking: { tint: TINT.lavender, gaze: 'up', blink: 'slow', tilt: -4, indicator: 'thinking', action: null, float: 'normal' },
  speaking: { tint: TINT.graphite, gaze: 'forward', blink: 'normal', speaking: true, tilt: 0, indicator: null, action: null, float: 'normal' },
  processing: { tint: TINT.lavender, gaze: 'down', blink: 'slow', tilt: 0, indicator: 'processing', action: null, float: 'normal' },
  executing: { tint: TINT.amber, gaze: 'scan', blink: 'slow', tilt: 0, indicator: null, action: null, float: 'still' },
  waiting: { tint: TINT.graphite, gaze: 'wander', blink: 'slow', tilt: 3, indicator: null, action: null, float: 'slow' },
  confirming: { tint: TINT.steel, gaze: 'forward', blink: 'normal', browLift: -2, tilt: -7, indicator: 'question', action: null, float: 'normal' },
  success: { tint: TINT.sage, gaze: 'forward', blink: 'normal', tilt: 0, indicator: 'sparkles', action: 'bounce', float: 'normal' },
  error: { tint: TINT.rose, gaze: 'forward', blink: 'normal', tilt: 0, indicator: null, action: 'shake', float: 'still' },
  interrupted: { tint: TINT.sand, gaze: 'forward', blink: 'off', eyeScale: 1.1, pupilScale: 0.8, tilt: 0, indicator: null, action: 'recoil', float: 'still' },
};
