//! Global shortcuts. Only Ctrl+Space is global; Escape is handled locally by
//! the chat window so it never interferes with other applications.

use crate::window_manager;
use tauri::{plugin::TauriPlugin, AppHandle, Wry};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

fn toggle_chat_shortcut() -> Shortcut {
    Shortcut::new(Some(Modifiers::CONTROL), Code::Space)
}

pub fn plugin() -> TauriPlugin<Wry> {
    tauri_plugin_global_shortcut::Builder::new()
        .with_handler(|app, shortcut, event| {
            if event.state() == ShortcutState::Pressed && shortcut == &toggle_chat_shortcut() {
                log::info!("[hotkey] Ctrl+Space");
                window_manager::toggle_chat(app);
            }
        })
        .build()
}

pub fn register(app: &AppHandle) {
    match app.global_shortcut().register(toggle_chat_shortcut()) {
        Ok(()) => log::info!("[hotkey] registered Ctrl+Space (toggle chat)"),
        // Commonly taken by IME input switching; the tray and double-click still work.
        Err(err) => log::warn!("[hotkey] Ctrl+Space unavailable: {err}"),
    }
}
