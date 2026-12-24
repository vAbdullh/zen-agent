import { invoke } from '@tauri-apps/api/core';
import { emitTo, listen, type EventCallback, type UnlistenFn } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import type { CommandArgs, CommandName, CommandResult } from '@shared/types/ipc';
import { WINDOW } from '@shared/types/ipc';
import type { CompanionSnapshot, StateRequest } from '../types/companion';
import { logger } from './logger';

/** Typed wrapper around Tauri `invoke` for the commands in shared/types/ipc.ts. */
export function call<C extends CommandName>(
  command: C,
  ...args: CommandArgs[C] extends undefined ? [] : [CommandArgs[C]]
): Promise<CommandResult<C>> {
  return invoke<CommandResult<C>>(command, args[0] as Record<string, unknown> | undefined).catch((err) => {
    logger.error(`[ipc] ${command} failed: ${String(err)}`);
    throw err;
  });
}

/** Frontend-to-frontend events between windows. */
export const UI_EVENTS = {
  setState: 'companion://set-state',
  stateChanged: 'companion://state-changed',
  requestSnapshot: 'companion://request-snapshot',
  devOverlay: 'dev://overlay',
} as const;

export const requestCharacterState = (request: StateRequest) =>
  emitTo(WINDOW.character, UI_EVENTS.setState, request);

export const publishSnapshot = (snapshot: CompanionSnapshot) => emitTo(WINDOW.dev, UI_EVENTS.stateChanged, snapshot);

/**
 * Subscribe to a Tauri event from a React effect. Handles the async
 * `listen()` race: if the effect is cleaned up before `listen` resolves,
 * the listener is removed as soon as it is registered.
 */
export function subscribe<T>(event: string, handler: EventCallback<T>): () => void {
  let disposed = false;
  let unlisten: UnlistenFn | undefined;
  listen<T>(event, handler, { target: { kind: 'WebviewWindow', label: getCurrentWindow().label } })
    .then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    })
    .catch((err) => logger.error(`[ipc] listen ${event} failed: ${String(err)}`));
  return () => {
    disposed = true;
    unlisten?.();
  };
}

export const currentWindow = getCurrentWindow;
