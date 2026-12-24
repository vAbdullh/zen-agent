import type { CompanionState, Expression } from '../types/companion';

export interface StateRule {
  /** Expression applied on entering the state (unless the expression is locked). */
  defaultExpression: Expression;
  /** Transient states revert to the resting state after this many ms. */
  transientMs?: number;
}

export const STATE_RULES: Record<CompanionState, StateRule> = {
  idle: { defaultExpression: 'neutral' },
  sleeping: { defaultExpression: 'neutral' },
  listening: { defaultExpression: 'neutral' },
  thinking: { defaultExpression: 'neutral' },
  speaking: { defaultExpression: 'neutral' },
  processing: { defaultExpression: 'focused' },
  executing: { defaultExpression: 'focused' },
  waiting: { defaultExpression: 'neutral' },
  confirming: { defaultExpression: 'curious' },
  success: { defaultExpression: 'happy', transientMs: 2200 },
  error: { defaultExpression: 'confused', transientMs: 2600 },
  interrupted: { defaultExpression: 'surprised', transientMs: 1400 },
};
