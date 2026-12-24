/**
 * Character state model.
 *
 * Two independent axes:
 *  - `CompanionState`: what the companion is *doing* (behaviour, animation set).
 *  - `Expression`: how its *face* looks.
 *
 * Every state has a default expression, but either axis can be changed
 * without the other (e.g. "executing" while looking "happy", or visually
 * "sleeping" while future background work runs).
 */

export const COMPANION_STATES = [
  'idle',
  'sleeping',
  'listening',
  'thinking',
  'speaking',
  'processing',
  'executing',
  'waiting',
  'confirming',
  'success',
  'error',
  'interrupted',
] as const;
export type CompanionState = (typeof COMPANION_STATES)[number];

export const EXPRESSIONS = ['neutral', 'curious', 'happy', 'confused', 'surprised', 'bored', 'focused'] as const;
export type Expression = (typeof EXPRESSIONS)[number];

/** Cross-window request to change the character (dev panel, chat window). */
export interface StateRequest {
  state?: CompanionState;
  /** `null` clears an override and returns to the state's default expression. */
  expression?: Expression | null;
  lockExpression?: boolean;
  source?: string;
}

export interface CompanionSnapshot {
  state: CompanionState;
  expression: Expression;
  expressionLocked: boolean;
}
