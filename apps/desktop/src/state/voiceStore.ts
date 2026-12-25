import { create } from 'zustand';
import type {
  MicStatus,
  VoiceDevices,
  VoiceError,
  VoiceEvent,
  VoiceServiceStatus,
  VoiceState,
  VoiceStatus,
} from '@shared/types/ipc';

/**
 * Voice pipeline status, mirrored from the voice service (one store per window).
 * Kept apart from the companion store: voice *state* drives the character's
 * state through hooks/useVoice, but never its expression.
 */
interface VoiceStore {
  service: VoiceServiceStatus;
  state: VoiceState;
  mic: MicStatus | null;
  micDetail: string;
  error: VoiceError | null;
  /** Model download / load progress while starting. */
  progress: string | null;
  wakeEngine: string | null;
  devices: VoiceDevices | null;
  /** Loudness of ZEN's voice being played (0..1), drives the mouth. */
  level: number;
  /** Loudness of the user's voice while listening (0..1). */
  inputLevel: number;
  hydrate: (status: VoiceStatus) => void;
  apply: (event: VoiceEvent) => void;
}

const NON_FATAL_SERVICE_ERRORS = new Set(['turn_failed', 'unknown_command']);

export const useVoice = create<VoiceStore>((set) => ({
  service: 'disabled',
  state: 'stopped',
  mic: null,
  micDetail: '',
  error: null,
  progress: null,
  wakeEngine: null,
  devices: null,
  level: 0,
  inputLevel: 0,

  hydrate: (s) =>
    set({
      service: s.service,
      state: s.state,
      mic: s.mic?.status ?? null,
      micDetail: s.mic?.detail ?? '',
      error: s.lastError,
      wakeEngine: s.ready?.wakeEngine ?? null,
      devices: s.ready?.devices ?? null,
    }),

  apply: (e) => {
    switch (e.type) {
      case 'service':
        set((prev) => ({
          service: e.status,
          state: e.status === 'running' ? prev.state : 'stopped',
          error: e.error ?? (e.status === 'running' || e.status === 'disabled' ? null : prev.error),
          progress: e.status === 'starting' ? 'Starting voice' : e.status === 'running' ? null : prev.progress,
          level: 0,
          inputLevel: 0,
        }));
        break;
      case 'state':
        set((prev) => ({
          state: e.state,
          level: e.state === 'speaking' ? prev.level : 0,
          inputLevel: e.state === 'listening' ? prev.inputLevel : 0,
        }));
        break;
      case 'status':
        set({ progress: e.message });
        break;
      case 'ready':
        set({ wakeEngine: e.wakeEngine, devices: e.devices, progress: null, error: null });
        break;
      case 'devices':
        set({ devices: { inputs: e.inputs, outputs: e.outputs, defaultInput: e.defaultInput, defaultOutput: e.defaultOutput } });
        break;
      case 'mic':
        set((prev) => ({
          mic: e.status,
          micDetail: e.detail,
          error: e.status === 'ok' && prev.error?.code.startsWith('mic_') ? null : prev.error,
        }));
        break;
      case 'wake_engine':
        set({ wakeEngine: e.engine });
        break;
      case 'level':
        set(e.source === 'output' ? { level: e.value } : { inputLevel: e.value });
        break;
      case 'error':
        if (!NON_FATAL_SERVICE_ERRORS.has(e.code)) set({ error: { code: e.code, message: e.message, fatal: e.fatal } });
        break;
      default:
        break;
    }
  },
}));

/** One-line, human-readable voice status for the UI. */
export function describeVoice(v: Pick<VoiceStore, 'service' | 'state' | 'mic' | 'progress' | 'error'>): string {
  switch (v.service) {
    case 'disabled':
      return 'Voice off';
    case 'missing':
      return 'Voice not installed';
    case 'failed':
      return 'Voice unavailable';
    case 'crashed':
      return 'Voice restarting…';
    case 'starting':
      return v.progress ?? 'Starting voice…';
    default:
      break;
  }
  if (v.mic === 'denied') return 'Microphone blocked';
  if (v.mic === 'missing') return 'No microphone';
  switch (v.state) {
    case 'idle':
      return 'Say “Hey ZEN”';
    case 'listening':
      return 'Listening…';
    case 'transcribing':
      return 'Understanding…';
    case 'thinking':
      return 'Thinking…';
    case 'speaking':
      return 'Speaking…';
    case 'paused':
      return 'Microphone off';
    case 'starting':
      return v.progress ?? 'Starting voice…';
    default:
      return 'Voice off';
  }
}
