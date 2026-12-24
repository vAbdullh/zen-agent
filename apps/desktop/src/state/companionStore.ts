import { create } from 'zustand';
import type { CompanionState, Expression, StateRequest } from '../types/companion';
import { STATE_RULES } from './stateRules';
import { logger } from '../services/logger';

/**
 * Character state engine. Pure frontend state: it does not know about Tauri
 * windows. Window glue (hooks/useCompanionBridge) feeds it requests.
 */
interface CompanionStore {
  state: CompanionState;
  expression: Expression;
  expressionLocked: boolean;
  previousState: CompanionState;
  /** Where transient states (success/error/interrupted) return to. */
  restingState: CompanionState;
  /** Timestamp of the last user interaction with the character. */
  lastInteraction: number;

  setState: (state: CompanionState, source?: string) => void;
  setExpression: (expression: Expression | null, lock?: boolean) => void;
  setRestingState: (state: CompanionState) => void;
  apply: (request: StateRequest) => void;
  markInteraction: () => void;
}

let transientTimer: ReturnType<typeof setTimeout> | undefined;

export const useCompanion = create<CompanionStore>((set, get) => ({
  state: 'idle',
  expression: 'neutral',
  expressionLocked: false,
  previousState: 'idle',
  restingState: 'idle',
  lastInteraction: Date.now(),

  setState: (next, source = 'app') => {
    clearTimeout(transientTimer);
    const { state: current, expressionLocked, expression } = get();
    const rule = STATE_RULES[next];

    if (next !== current) logger.info(`[state] ${current} -> ${next} (${source})`);
    set({
      state: next,
      previousState: current,
      expression: expressionLocked ? expression : rule.defaultExpression,
    });

    if (rule.transientMs) {
      transientTimer = setTimeout(() => {
        if (get().state === next) get().setState(get().restingState, `${next}:auto-revert`);
      }, rule.transientMs);
    }
  },

  setExpression: (expression, lock) => {
    const { state, expressionLocked } = get();
    const locked = lock ?? expressionLocked;
    if (expression === null) {
      set({ expression: STATE_RULES[state].defaultExpression, expressionLocked: false });
      logger.debug('[state] expression reset to state default');
      return;
    }
    logger.debug(`[state] expression -> ${expression}${locked ? ' (locked)' : ''}`);
    set({ expression, expressionLocked: locked });
  },

  /** E.g. "listening" while the chat is open, "idle" otherwise. */
  setRestingState: (resting) => {
    const { state, restingState } = get();
    set({ restingState: resting });
    // Follow the change if we were sitting in the old resting state (or asleep).
    if (state === restingState || state === 'sleeping') get().setState(resting, 'resting-state');
  },

  apply: ({ state, expression, lockExpression, source }) => {
    if (lockExpression !== undefined && expression === undefined) {
      set({ expressionLocked: lockExpression });
    }
    if (state) get().setState(state, source);
    if (expression !== undefined) get().setExpression(expression, lockExpression);
  },

  markInteraction: () => set({ lastInteraction: Date.now() }),
}));
