import * as tauriLog from '@tauri-apps/plugin-log';

/**
 * Frontend logger. Forwards to the Rust log (stdout + log file) so native and
 * UI events appear in one timeline, and mirrors to the devtools console in dev.
 */
const forward = (level: 'debug' | 'info' | 'warn' | 'error', message: string) => {
  if (import.meta.env.DEV) console[level](message);
  tauriLog[level](message).catch(() => {
    /* logging must never throw */
  });
};

export const logger = {
  debug: (message: string) => forward('debug', message),
  info: (message: string) => forward('info', message),
  warn: (message: string) => forward('warn', message),
  error: (message: string) => forward('error', message),
};
