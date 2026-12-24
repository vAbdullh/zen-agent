//! Native window lifecycle: the character window, the chat window, and the
//! on-demand settings / dev windows. Knows nothing about how the character is
//! drawn; it only moves, shows and hides windows and notifies the frontend.

pub mod backdrop;
pub mod hit_test;
#[cfg(windows)]
mod win32;

use crate::persistence::{FaceContrast, PrefsStore, SavedPosition};
use std::{
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
    thread,
    time::Duration,
};
use tauri::{
    AppHandle, Emitter, Manager, Monitor, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder, Window, WindowEvent,
};

pub const CHARACTER: &str = "character";
pub const CHAT: &str = "chat";
pub const SETTINGS: &str = "settings";
pub const DEV: &str = "dev";

/// Event names; mirrored in `shared/types/ipc.ts`.
pub mod events {
    pub const CHAT_OPEN: &str = "chat://open";
    pub const CHAT_CLOSE: &str = "chat://close";
    pub const CHAT_VISIBILITY: &str = "companion://chat-visibility";
    pub const CHARACTER_VISIBILITY: &str = "companion://character-visibility";
    pub const PREFS_CHANGED: &str = "prefs://changed";
    pub const BACKDROP: &str = "companion://backdrop";
}

/// Fallback in case the chat frontend never finishes its close animation.
const CHAT_CLOSE_FALLBACK: Duration = Duration::from_millis(700);
const SCREEN_MARGIN: f64 = 24.0;
const CHAT_GAP: f64 = 4.0;

pub struct WindowRuntime {
    character_visible: Arc<AtomicBool>,
    chat_closing: AtomicBool,
    pub hit_tester: Arc<hit_test::HitTester>,
    pub backdrop: Arc<backdrop::BackdropState>,
}

/// Must run after `PrefsStore` is managed. The windows are declared in
/// tauri.conf.json with `"create": false` and built here, so no window event
/// or frontend command can ever arrive before the managed state exists
/// (Tauri otherwise creates config windows *before* the setup hook runs).
pub fn setup(app: &AppHandle) -> tauri::Result<()> {
    let runtime = WindowRuntime {
        character_visible: Arc::new(AtomicBool::new(false)),
        chat_closing: AtomicBool::new(false),
        hit_tester: Arc::new(hit_test::HitTester::default()),
        backdrop: Arc::new(backdrop::BackdropState::default()),
    };
    let visible_flag = Arc::clone(&runtime.character_visible);
    let hit_tester = Arc::clone(&runtime.hit_tester);
    let backdrop_state = Arc::clone(&runtime.backdrop);
    app.manage(runtime);

    let character = build_config_window(app, CHARACTER)?;
    build_config_window(app, CHAT)?;

    #[cfg(windows)]
    win32::make_tool_window(&character);

    let prefs = app.state::<PrefsStore>().get();
    restore_character_position(app, &character, prefs.character_position);
    hit_test::spawn(character.clone(), Arc::clone(&visible_flag), hit_tester);
    // Sample the backdrop only when the user leaves face contrast on Auto.
    backdrop::spawn(app.clone(), character.clone(), visible_flag, backdrop_state, |app| {
        app.state::<PrefsStore>().get().face_contrast == FaceContrast::Auto
    });

    if prefs.character_visible {
        show_character(app);
    } else {
        log::info!("[window] character starts hidden (user preference)");
    }
    Ok(())
}

fn build_config_window(app: &AppHandle, label: &str) -> tauri::Result<WebviewWindow> {
    let config = app
        .config()
        .app
        .windows
        .iter()
        .find(|w| w.label == label)
        .unwrap_or_else(|| panic!("window '{label}' must be declared in tauri.conf.json"))
        .clone();
    let window = WebviewWindowBuilder::from_config(app, &config)?.build()?;
    log::info!("[window] {label} window created");
    Ok(window)
}

// ---------------------------------------------------------------------------
// Character window
// ---------------------------------------------------------------------------

fn character(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window(CHARACTER)
}

pub fn show_character(app: &AppHandle) {
    let Some(window) = character(app) else { return };
    if let Err(err) = window.show() {
        log::error!("[window] show character failed: {err}");
        return;
    }
    // Explorer restarts can drop TOPMOST; re-assert it cheaply on every show.
    let _ = window.set_always_on_top(true);
    set_character_visible_flag(app, true);
    log::info!("[window] character shown");
}

pub fn hide_character(app: &AppHandle) {
    let Some(window) = character(app) else { return };
    if let Err(err) = window.hide() {
        log::error!("[window] hide character failed: {err}");
        return;
    }
    set_character_visible_flag(app, false);
    log::info!("[window] character hidden");
}

fn set_character_visible_flag(app: &AppHandle, visible: bool) {
    app.state::<WindowRuntime>().character_visible.store(visible, Ordering::Relaxed);
    let store = app.state::<PrefsStore>();
    if store.get().character_visible != visible {
        store.update(|p| p.character_visible = visible);
        let _ = app.emit(events::PREFS_CHANGED, crate::persistence::view(app));
    }
    let _ = app.emit_to(CHARACTER, events::CHARACTER_VISIBILITY, visible);
}

pub fn reset_character_position(app: &AppHandle) {
    let Some(window) = character(app) else { return };
    let size = window.outer_size().unwrap_or(PhysicalSize::new(180, 140));
    let pos = default_character_position(app, size);
    log::info!("[window] reset character position to {pos:?}");
    let _ = window.set_position(pos);
    app.state::<PrefsStore>().update(|p| p.character_position = Some(SavedPosition { x: pos.x, y: pos.y }));
}

fn restore_character_position(app: &AppHandle, window: &WebviewWindow, saved: Option<SavedPosition>) {
    let size = window.outer_size().unwrap_or(PhysicalSize::new(180, 140));
    let monitors = app.available_monitors().unwrap_or_default();

    let restored = saved.filter(|pos| {
        let visible = position_on_some_monitor(*pos, size, &monitors);
        if !visible {
            log::warn!("[window] saved position {pos:?} is off-screen (monitor removed?); using default");
        }
        visible
    });

    let pos = match restored {
        Some(pos) => {
            log::info!("[window] restoring character at {pos:?}");
            PhysicalPosition::new(pos.x, pos.y)
        }
        None => {
            let pos = default_character_position(app, size);
            log::info!("[window] placing character at default {pos:?}");
            pos
        }
    };
    if let Err(err) = window.set_position(pos) {
        log::error!("[window] set character position failed: {err}");
    }
}

/// True when the window's centre lies on a connected monitor.
fn position_on_some_monitor(pos: SavedPosition, size: PhysicalSize<u32>, monitors: &[Monitor]) -> bool {
    let cx = pos.x + size.width as i32 / 2;
    let cy = pos.y + size.height as i32 / 2;
    monitors.iter().any(|m| {
        let p = m.position();
        let s = m.size();
        cx >= p.x && cy >= p.y && cx < p.x + s.width as i32 && cy < p.y + s.height as i32
    })
}

/// Bottom-right corner of the primary monitor's work area (above the taskbar).
fn default_character_position(app: &AppHandle, size: PhysicalSize<u32>) -> PhysicalPosition<i32> {
    let monitor = app
        .primary_monitor()
        .ok()
        .flatten()
        .or_else(|| app.available_monitors().ok().and_then(|m| m.into_iter().next()));
    let Some(monitor) = monitor else {
        return PhysicalPosition::new(100, 100);
    };
    let area = monitor.work_area();
    let margin = (SCREEN_MARGIN * monitor.scale_factor()) as i32;
    PhysicalPosition::new(
        area.position.x + area.size.width as i32 - size.width as i32 - margin,
        area.position.y + area.size.height as i32 - size.height as i32 - margin,
    )
}

pub fn set_hit_region(app: &AppHandle, region: hit_test::HitRegion) {
    app.state::<WindowRuntime>().hit_tester.set_region(region);
}

// ---------------------------------------------------------------------------
// Chat window
// ---------------------------------------------------------------------------

fn chat(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window(CHAT)
}

pub fn open_chat(app: &AppHandle) {
    let Some(window) = chat(app) else { return };
    app.state::<WindowRuntime>().chat_closing.store(false, Ordering::Relaxed);

    if !window.is_visible().unwrap_or(false) {
        position_chat_near_character(app, &window);
        if let Err(err) = window.show() {
            log::error!("[window] show chat failed: {err}");
            return;
        }
        log::info!("[window] chat opened");
    }
    if window.is_minimized().unwrap_or(false) {
        let _ = window.unminimize();
    }
    let _ = window.set_focus();
    let _ = app.emit_to(CHAT, events::CHAT_OPEN, ());
    let _ = app.emit_to(CHARACTER, events::CHAT_VISIBILITY, true);
}

/// Ask the chat frontend to play its close animation; it then calls
/// `hide_chat`. A fallback timer hides the window if that never happens.
pub fn request_close_chat(app: &AppHandle) {
    let Some(window) = chat(app) else { return };
    if !window.is_visible().unwrap_or(false) {
        return;
    }
    let runtime = app.state::<WindowRuntime>();
    if runtime.chat_closing.swap(true, Ordering::Relaxed) {
        return; // already closing
    }
    log::info!("[window] chat close requested");
    let _ = app.emit_to(CHAT, events::CHAT_CLOSE, ());

    let app = app.clone();
    thread::spawn(move || {
        thread::sleep(CHAT_CLOSE_FALLBACK);
        if app.state::<WindowRuntime>().chat_closing.load(Ordering::Relaxed) {
            log::warn!("[window] chat did not finish closing; forcing hide");
            hide_chat(&app);
        }
    });
}

pub fn hide_chat(app: &AppHandle) {
    let Some(window) = chat(app) else { return };
    app.state::<WindowRuntime>().chat_closing.store(false, Ordering::Relaxed);
    if let Err(err) = window.hide() {
        log::error!("[window] hide chat failed: {err}");
        return;
    }
    log::info!("[window] chat hidden");
    let _ = app.emit_to(CHARACTER, events::CHAT_VISIBILITY, false);
}

/// Ctrl+Space / tray click: focused & visible → close; otherwise open/focus.
pub fn toggle_chat(app: &AppHandle) {
    let Some(window) = chat(app) else { return };
    let visible = window.is_visible().unwrap_or(false);
    let focused = window.is_focused().unwrap_or(false);
    let closing = app.state::<WindowRuntime>().chat_closing.load(Ordering::Relaxed);
    if visible && focused && !closing {
        request_close_chat(app);
    } else {
        open_chat(app);
    }
}

/// Place the chat beside the character on the character's monitor, preferring
/// the side with more room, bottom-aligned, clamped to the work area.
fn position_chat_near_character(app: &AppHandle, chat: &WebviewWindow) {
    let Some(character) = character(app) else { return };
    let (Ok(c_pos), Ok(c_size), Ok(chat_size)) =
        (character.outer_position(), character.outer_size(), chat.outer_size())
    else {
        return;
    };
    let monitor = character
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| app.primary_monitor().ok().flatten());
    let Some(monitor) = monitor else { return };

    let area = monitor.work_area();
    let (ax, ay) = (area.position.x, area.position.y);
    let (aw, ah) = (area.size.width as i32, area.size.height as i32);
    let (cw, ch) = (chat_size.width as i32, chat_size.height as i32);
    let gap = (CHAT_GAP * monitor.scale_factor()) as i32;

    let character_center_x = c_pos.x + c_size.width as i32 / 2;
    let place_left = character_center_x > ax + aw / 2;
    let x = if place_left { c_pos.x - cw - gap } else { c_pos.x + c_size.width as i32 + gap };
    let y = c_pos.y + c_size.height as i32 - ch;

    let x = x.clamp(ax, (ax + aw - cw).max(ax));
    let y = y.clamp(ay, (ay + ah - ch).max(ay));
    log::debug!("[window] chat positioned at ({x}, {y}) on monitor {:?}", monitor.name());
    let _ = chat.set_position(PhysicalPosition::new(x, y));
}

// ---------------------------------------------------------------------------
// Settings & dev windows (created on demand, destroyed on close)
// ---------------------------------------------------------------------------

fn focus_or_create(app: &AppHandle, label: &str, build: impl FnOnce() -> tauri::Result<WebviewWindow>) {
    if let Some(window) = app.get_webview_window(label) {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
        return;
    }
    match build() {
        Ok(_) => log::info!("[window] {label} window created"),
        Err(err) => log::error!("[window] create {label} window failed: {err}"),
    }
}

pub fn open_settings(app: &AppHandle) {
    focus_or_create(app, SETTINGS, || {
        WebviewWindowBuilder::new(app, SETTINGS, WebviewUrl::App("index.html".into()))
            .title("ZEN Settings")
            .inner_size(440.0, 600.0)
            .resizable(false)
            .maximizable(false)
            .skip_taskbar(false)
            .center()
            .build()
    });
}

pub fn open_dev_panel(app: &AppHandle) {
    if !cfg!(debug_assertions) {
        log::warn!("[window] dev panel is only available in debug builds");
        return;
    }
    focus_or_create(app, DEV, || {
        WebviewWindowBuilder::new(app, DEV, WebviewUrl::App("index.html".into()))
            .title("ZEN Dev Controls")
            .inner_size(420.0, 760.0)
            .min_inner_size(360.0, 480.0)
            .build()
    });
}

// ---------------------------------------------------------------------------
// Dev helpers
// ---------------------------------------------------------------------------

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MonitorInfo {
    pub index: usize,
    pub name: Option<String>,
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub scale_factor: f64,
    pub is_current: bool,
}

pub fn list_monitors(app: &AppHandle) -> Vec<MonitorInfo> {
    let current = character(app).and_then(|w| w.current_monitor().ok().flatten());
    app.available_monitors()
        .unwrap_or_default()
        .into_iter()
        .enumerate()
        .map(|(index, m)| MonitorInfo {
            index,
            name: m.name().cloned(),
            x: m.position().x,
            y: m.position().y,
            width: m.size().width,
            height: m.size().height,
            scale_factor: m.scale_factor(),
            is_current: current.as_ref().is_some_and(|c| c.position() == m.position()),
        })
        .collect()
}

/// Move the character to the centre of the given monitor's work area.
pub fn move_character_to_monitor(app: &AppHandle, index: usize) -> Result<(), String> {
    let window = character(app).ok_or("no character window")?;
    let monitors = app.available_monitors().map_err(|e| e.to_string())?;
    let monitor = monitors.get(index).ok_or("no such monitor")?;
    let area = monitor.work_area();
    // Size in the *target* monitor's DPI so the window lands centred.
    let logical = window
        .outer_size()
        .map_err(|e| e.to_string())?
        .to_logical::<f64>(window.scale_factor().unwrap_or(1.0));
    let target = logical.to_physical::<i32>(monitor.scale_factor());
    let pos = PhysicalPosition::new(
        area.position.x + (area.size.width as i32 - target.width) / 2,
        area.position.y + (area.size.height as i32 - target.height) / 2,
    );
    log::info!("[window] moving character to monitor {index} at {pos:?}");
    window.set_position(pos).map_err(|e| e.to_string())
}

// ---------------------------------------------------------------------------
// Window events
// ---------------------------------------------------------------------------

pub fn on_window_event(window: &Window, event: &WindowEvent) {
    let app = window.app_handle();
    match (window.label(), event) {
        (CHARACTER, WindowEvent::Moved(pos)) => {
            let saved = SavedPosition { x: pos.x, y: pos.y };
            app.state::<PrefsStore>().update_deferred(|p| p.character_position = Some(saved));
            log::trace!("[window] character moved to {saved:?}");
        }
        (CHARACTER, WindowEvent::CloseRequested { api, .. }) => {
            // Alt+F4 on the character must not quit the app.
            api.prevent_close();
            hide_character(app);
        }
        (CHAT, WindowEvent::CloseRequested { api, .. }) => {
            api.prevent_close();
            request_close_chat(app);
        }
        (label, WindowEvent::ScaleFactorChanged { scale_factor, new_inner_size, .. }) => {
            log::info!("[window] {label} DPI scale -> {scale_factor} (inner size {new_inner_size:?})");
        }
        (label, WindowEvent::Destroyed) => {
            log::info!("[window] {label} destroyed");
        }
        _ => {}
    }
}
