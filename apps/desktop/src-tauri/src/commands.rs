//! IPC surface exposed to the frontend. Each command is a thin delegate;
//! names and payloads are mirrored in `shared/types/ipc.ts`.

use crate::{
    persistence::{self, PrefsPatch, PrefsStore, PrefsView},
    tray, voice,
    window_manager::{self, hit_test::HitRegion, MonitorInfo, WindowRuntime},
};
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};

fn broadcast_prefs(app: &AppHandle) -> PrefsView {
    let view = persistence::view(app);
    let _ = app.emit(window_manager::events::PREFS_CHANGED, view.clone());
    view
}

#[tauri::command]
pub fn get_prefs(app: AppHandle) -> PrefsView {
    persistence::view(&app)
}

#[tauri::command]
pub fn update_prefs(app: AppHandle, patch: PrefsPatch) -> PrefsView {
    log::info!("[prefs] update {patch:?}");
    app.state::<PrefsStore>().update(|p| {
        if let Some(theme) = patch.theme {
            p.theme = theme;
        }
        if let Some(motion) = patch.motion {
            p.motion = motion;
        }
        if let Some(contrast) = patch.face_contrast {
            p.face_contrast = contrast;
        }
        if let Some(device) = &patch.voice_input_device {
            p.voice_input_device = Some(device.clone()).filter(|d| !d.is_empty());
        }
        if let Some(device) = &patch.voice_output_device {
            p.voice_output_device = Some(device.clone()).filter(|d| !d.is_empty());
        }
    });
    if patch.voice_input_device.is_some() || patch.voice_output_device.is_some() {
        voice::apply_prefs(&app);
    }
    broadcast_prefs(&app)
}

// --- voice -------------------------------------------------------------------

#[tauri::command]
pub fn voice_status(app: AppHandle) -> voice::VoiceStatus {
    voice::status(&app)
}

/// Forward a command to the voice service (`listen`, `interrupt`, `cancel`,
/// `ask`, `say`, `pause`, `list_devices`). Only known commands pass.
#[tauri::command]
pub fn voice_command(app: AppHandle, command: serde_json::Value) -> Result<(), String> {
    const ALLOWED: [&str; 7] = ["listen", "interrupt", "cancel", "ask", "say", "pause", "list_devices"];
    let name = command.get("cmd").and_then(|c| c.as_str()).unwrap_or_default();
    if !ALLOWED.contains(&name) {
        return Err(format!("unsupported voice command {name:?}"));
    }
    if voice::send(&app, &command) { Ok(()) } else { Err("voice service is not running".into()) }
}

// Async: starting/stopping waits on the child process; keep it off the main thread.
#[tauri::command]
pub async fn voice_set_enabled(app: AppHandle, enabled: bool) -> PrefsView {
    voice::set_enabled(&app, enabled);
    broadcast_prefs(&app)
}

#[tauri::command]
pub async fn voice_restart(app: AppHandle) {
    voice::restart(&app);
}

/// Windows Settings > Privacy & security > Microphone.
#[tauri::command]
pub fn open_mic_settings() -> Result<(), String> {
    std::process::Command::new("explorer.exe")
        .arg("ms-settings:privacy-microphone")
        .spawn()
        .map(|_| ())
        .map_err(|e| e.to_string())
}

/// Latest detected backdrop behind the character (`dark` | `light`).
#[tauri::command]
pub fn get_backdrop(app: AppHandle) -> window_manager::backdrop::Backdrop {
    app.state::<WindowRuntime>().backdrop.get()
}

#[tauri::command]
pub fn set_autostart(app: AppHandle, enabled: bool) -> Result<PrefsView, String> {
    persistence::set_autostart(&app, enabled)?;
    Ok(broadcast_prefs(&app))
}

#[tauri::command]
pub fn open_chat(app: AppHandle) {
    window_manager::open_chat(&app);
}

#[tauri::command]
pub fn toggle_chat(app: AppHandle) {
    window_manager::toggle_chat(&app);
}

#[tauri::command]
pub fn request_close_chat(app: AppHandle) {
    window_manager::request_close_chat(&app);
}

/// Called by the chat frontend once its close animation has finished.
#[tauri::command]
pub fn hide_chat(app: AppHandle) {
    window_manager::hide_chat(&app);
}

#[tauri::command]
pub fn set_character_visible(app: AppHandle, visible: bool) {
    if visible {
        window_manager::show_character(&app);
    } else {
        window_manager::hide_character(&app);
    }
}

#[tauri::command]
pub fn reset_character_position(app: AppHandle) {
    window_manager::reset_character_position(&app);
}

#[tauri::command]
pub fn set_hit_region(app: AppHandle, region: HitRegion) {
    window_manager::set_hit_region(&app, region);
}

#[tauri::command]
pub fn show_character_menu(app: AppHandle, window: WebviewWindow) -> Result<(), String> {
    let menu = tray::character_menu(&app).map_err(|e| e.to_string())?;
    window.popup_menu(&menu).map_err(|e| e.to_string())
}

// Commands that *create* windows must be async: a synchronous command runs on
// the main thread, and building a webview there deadlocks on Windows (the app
// froze when Settings was opened from the chat).
#[tauri::command]
pub async fn open_settings(app: AppHandle) {
    window_manager::open_settings(&app);
}

#[tauri::command]
pub async fn open_dev_panel(app: AppHandle) {
    window_manager::open_dev_panel(&app);
}

#[tauri::command]
pub fn exit_app(app: AppHandle) {
    tray::exit(&app);
}

// --- dev helpers (harmless in release, but only the dev panel calls them) ---

#[tauri::command]
pub fn list_monitors(app: AppHandle) -> Vec<MonitorInfo> {
    window_manager::list_monitors(&app)
}

#[tauri::command]
pub fn move_character_to_monitor(app: AppHandle, index: usize) -> Result<(), String> {
    window_manager::move_character_to_monitor(&app, index)
}

#[tauri::command]
pub fn set_force_interactive(app: AppHandle, force: bool) {
    app.state::<WindowRuntime>().hit_tester.set_force_interactive(force);
}
