//! System tray icon plus the shared menu actions used by both the tray menu
//! and the character's right-click menu.

use crate::{persistence::PrefsStore, window_manager};
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, Wry,
};

pub mod action {
    pub const OPEN_CHAT: &str = "open_chat";
    pub const SHOW_CHARACTER: &str = "show_character";
    pub const HIDE_CHARACTER: &str = "hide_character";
    pub const SETTINGS: &str = "settings";
    pub const DEV_PANEL: &str = "dev_panel";
    pub const EXIT: &str = "exit";
}

pub fn setup(app: &AppHandle) -> tauri::Result<()> {
    let menu = tray_menu(app)?;
    let mut builder = TrayIconBuilder::with_id("zen-tray")
        .tooltip("ZEN")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                window_manager::toggle_chat(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)?;

    // One global handler serves the tray menu and the character context menu.
    app.on_menu_event(|app, event| handle_action(app, event.id().as_ref()));
    log::info!("[tray] ready");
    Ok(())
}

fn tray_menu(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let menu = Menu::with_items(
        app,
        &[
            &MenuItem::with_id(app, action::OPEN_CHAT, "Open Chat", true, Some("Ctrl+Space"))?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, action::SHOW_CHARACTER, "Show Character", true, None::<&str>)?,
            &MenuItem::with_id(app, action::HIDE_CHARACTER, "Hide Character", true, None::<&str>)?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, action::SETTINGS, "Settings", true, None::<&str>)?,
        ],
    )?;
    if cfg!(debug_assertions) {
        menu.append(&MenuItem::with_id(app, action::DEV_PANEL, "Dev Controls", true, None::<&str>)?)?;
    }
    menu.append(&PredefinedMenuItem::separator(app)?)?;
    menu.append(&MenuItem::with_id(app, action::EXIT, "Exit", true, None::<&str>)?)?;
    Ok(menu)
}

/// Right-click menu shown at the cursor over the character.
pub fn character_menu(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let menu = Menu::with_items(
        app,
        &[
            &MenuItem::with_id(app, action::OPEN_CHAT, "Open Chat", true, Some("Ctrl+Space"))?,
            &MenuItem::with_id(app, action::SETTINGS, "Settings", true, None::<&str>)?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, action::HIDE_CHARACTER, "Hide Character", true, None::<&str>)?,
        ],
    )?;
    if cfg!(debug_assertions) {
        menu.append(&MenuItem::with_id(app, action::DEV_PANEL, "Dev Controls", true, None::<&str>)?)?;
    }
    menu.append(&PredefinedMenuItem::separator(app)?)?;
    menu.append(&MenuItem::with_id(app, action::EXIT, "Exit", true, None::<&str>)?)?;
    Ok(menu)
}

pub fn handle_action(app: &AppHandle, id: &str) {
    log::info!("[menu] {id}");
    match id {
        action::OPEN_CHAT => window_manager::open_chat(app),
        action::SHOW_CHARACTER => window_manager::show_character(app),
        action::HIDE_CHARACTER => window_manager::hide_character(app),
        action::SETTINGS => window_manager::open_settings(app),
        action::DEV_PANEL => window_manager::open_dev_panel(app),
        action::EXIT => exit(app),
        other => log::warn!("[menu] unknown action {other}"),
    }
}

pub fn exit(app: &AppHandle) {
    log::info!("[app] exiting");
    app.state::<PrefsStore>().flush();
    app.exit(0);
}
