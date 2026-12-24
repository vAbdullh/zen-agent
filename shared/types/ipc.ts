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
}

export interface PrefsPatch {
  theme?: ThemePref;
  motion?: MotionPref;
  faceContrast?: FaceContrast;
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
}

export interface CommandResults {
  get_prefs: PrefsView;
  update_prefs: PrefsView;
  set_autostart: PrefsView;
  get_backdrop: Backdrop;
  list_monitors: MonitorInfo[];
}

export type CommandName = keyof CommandArgs;
export type CommandResult<C extends CommandName> = C extends keyof CommandResults ? CommandResults[C] : void;
