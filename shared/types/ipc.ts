/**
 * Contract between the Rust backend (apps/desktop/src-tauri) and the
 * frontend windows. Keep in sync with:
 *   - src-tauri/src/commands.rs        (command names + payloads)
 *   - src-tauri/src/persistence/mod.rs (PrefsView / PrefsPatch)
 *   - src-tauri/src/window_manager/mod.rs (window labels + event names)
 */

export type ThemePref = 'system' | 'light' | 'dark';
export type MotionPref = 'system' | 'reduced' | 'full';
/** Face contrast: follow the detected backdrop, or force a variant. */
export type FaceContrast = 'auto' | 'dark' | 'light';
/** What is behind the character: dark → brighten the face slightly. */
export type Backdrop = 'dark' | 'light';

export interface PrefsView {
  characterVisible: boolean;
  theme: ThemePref;
  motion: MotionPref;
  faceContrast: FaceContrast;
  autostart: boolean;
  voiceEnabled: boolean;
  voiceInputDevice: string | null;
  voiceOutputDevice: string | null;
}

export interface PrefsPatch {
  theme?: ThemePref;
  motion?: MotionPref;
  faceContrast?: FaceContrast;
  /** '' = system default device */
  voiceInputDevice?: string;
  voiceOutputDevice?: string;
}

/** Ellipse in logical px relative to the character window's client area. */
export interface HitRegion {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
}

export interface MonitorInfo {
  index: number;
  name: string | null;
  x: number;
  y: number;
  width: number;
  height: number;
  scaleFactor: number;
  isCurrent: boolean;
}

export const WINDOW = {
  character: 'character',
  chat: 'chat',
  settings: 'settings',
  dev: 'dev',
} as const;
export type WindowLabel = (typeof WINDOW)[keyof typeof WINDOW];

/** Events emitted by Rust. */
export const NATIVE_EVENTS = {
  chatOpen: 'chat://open',
  chatClose: 'chat://close',
  chatVisibility: 'companion://chat-visibility',
  characterVisibility: 'companion://character-visibility',
  prefsChanged: 'prefs://changed',
  backdrop: 'companion://backdrop',
} as const;

/** Commands handled by Rust, with their argument types. */
export interface CommandArgs {
  get_prefs: undefined;
  update_prefs: { patch: PrefsPatch };
  set_autostart: { enabled: boolean };
  get_backdrop: undefined;
  open_chat: undefined;
  toggle_chat: undefined;
  request_close_chat: undefined;
  hide_chat: undefined;
  set_character_visible: { visible: boolean };
  reset_character_position: undefined;
  set_hit_region: { region: HitRegion };
  show_character_menu: undefined;
  open_settings: undefined;
  open_dev_panel: undefined;
  exit_app: undefined;
  list_monitors: undefined;
  move_character_to_monitor: { index: number };
  set_force_interactive: { force: boolean };
  voice_status: undefined;
  voice_command: { command: VoiceCommand };
  voice_set_enabled: { enabled: boolean };
  voice_restart: undefined;
  open_mic_settings: undefined;
}

export interface CommandResults {
  get_prefs: PrefsView;
  update_prefs: PrefsView;
  set_autostart: PrefsView;
  get_backdrop: Backdrop;
  list_monitors: MonitorInfo[];
  voice_status: VoiceStatus;
  voice_set_enabled: PrefsView;
}

export type CommandName = keyof CommandArgs;
export type CommandResult<C extends CommandName> = C extends keyof CommandResults ? CommandResults[C] : void;

// --- voice (services/voice <-> src-tauri/src/voice) -------------------------

export const VOICE_EVENT = 'voice://event';

/** What the voice pipeline is doing (reported by the service). */
export type VoiceState =
  | 'stopped'
  | 'starting'
  | 'idle' // waiting for "Hey ZEN"
  | 'listening'
  | 'transcribing'
  | 'thinking'
  | 'speaking'
  | 'paused';

/** Lifecycle of the service process (managed by ZEN). */
export type VoiceServiceStatus = 'disabled' | 'missing' | 'starting' | 'running' | 'crashed' | 'failed';
export type MicStatus = 'ok' | 'denied' | 'missing' | 'silent';

export interface VoiceError {
  code: string;
  message: string;
  fatal?: boolean;
}

export type VoiceEvent =
  | { type: 'service'; status: VoiceServiceStatus; error?: VoiceError | null }
  | { type: 'state'; state: VoiceState; reason?: string }
  | { type: 'status'; phase: 'downloading' | 'loading'; message: string }
  | { type: 'ready'; wakeEngine: string | null; tts: string; stt: string; devices: VoiceDevices }
  | { type: 'devices' } & VoiceDevices
  | { type: 'mic'; status: MicStatus; detail: string }
  | { type: 'wake'; engine: string; score: number; bargeIn: boolean }
  | { type: 'interrupted'; by: 'wake' | 'user' | 'speech'; audioStoppedMs: number }
  | { type: 'transcript'; text: string; final: boolean }
  | { type: 'response_delta'; text: string }
  | { type: 'response'; text: string; final: boolean }
  | { type: 'level'; source: 'input' | 'output'; value: number }
  | { type: 'no_speech' }
  | { type: 'wake_engine'; engine: string; phrase: string }
  | ({ type: 'error' } & VoiceError);

export interface VoiceDevices {
  inputs: string[];
  outputs: string[];
  defaultInput: string | null;
  defaultOutput: string | null;
}

export type VoiceCommand =
  | { cmd: 'listen' }
  | { cmd: 'interrupt' }
  | { cmd: 'cancel' }
  | { cmd: 'ask'; text: string }
  | { cmd: 'say'; text: string }
  | { cmd: 'pause'; paused: boolean }
  | { cmd: 'list_devices' };

export interface VoiceStatus {
  service: VoiceServiceStatus;
  state: VoiceState;
  mic: { status: MicStatus; detail: string } | null;
  ready: { wakeEngine: string | null; tts: string; stt: string; devices: VoiceDevices } | null;
  lastError: VoiceError | null;
}
