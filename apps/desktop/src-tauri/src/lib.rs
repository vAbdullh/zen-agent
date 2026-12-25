mod commands;
mod hotkeys;
mod persistence;
mod tray;
mod voice;
mod window_manager;

use tauri::{Manager, RunEvent};
use tauri_plugin_log::{Target, TargetKind};

/// Release builds abort on panic with no console, so record the message and
/// location in %LOCALAPPDATA%\com.myagent.zen\logs\panic.log first.
fn install_panic_log() {
    let default_hook = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let thread = std::thread::current();
        let line = format!(
            "[{}] panic in thread '{}': {info}
{}
",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_secs())
                .unwrap_or_default(),
            thread.name().unwrap_or("?"),
            std::backtrace::Backtrace::force_capture(),
        );
        if let Some(dir) = std::env::var_os("LOCALAPPDATA") {
            let dir = std::path::Path::new(&dir).join("com.myagent.zen").join("logs");
            let _ = std::fs::create_dir_all(&dir);
            if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(dir.join("panic.log")) {
                use std::io::Write;
                let _ = f.write_all(line.as_bytes());
            }
        }
        log::error!("{line}");
        default_hook(info);
    }));
}

pub fn run() {
    install_panic_log();
    let log_level = if cfg!(debug_assertions) { log::LevelFilter::Debug } else { log::LevelFilter::Info };

    tauri::Builder::default()
        // Must be first: a second launch (e.g. autostart + manual start)
        // surfaces the running companion instead of starting another.
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            log::info!("[app] second instance launched {argv:?}; surfacing companion");
            window_manager::show_character(app);
            window_manager::open_chat(app);
        }))
        .plugin(
            tauri_plugin_log::Builder::new()
                .targets([
                    Target::new(TargetKind::Stdout),
                    Target::new(TargetKind::LogDir { file_name: None }),
                    Target::new(TargetKind::Webview),
                ])
                .level(log_level)
                // The default keeps a single 40 KB file, which the voice service's
                // log fills in minutes; keep a few 2 MB files instead.
                .max_file_size(2 * 1024 * 1024)
                .rotation_strategy(tauri_plugin_log::RotationStrategy::KeepSome(3))
                // Keep dependency noise out of the log.
                .level_for("tao", log::LevelFilter::Warn)
                .level_for("wry", log::LevelFilter::Warn)
                .build(),
        )
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec!["--autostart"]),
        ))
        .plugin(hotkeys::plugin())
        .invoke_handler(tauri::generate_handler![
            commands::get_prefs,
            commands::update_prefs,
            commands::set_autostart,
            commands::get_backdrop,
            commands::voice_status,
            commands::voice_command,
            commands::voice_set_enabled,
            commands::voice_restart,
            commands::open_mic_settings,
            commands::open_chat,
            commands::toggle_chat,
            commands::request_close_chat,
            commands::hide_chat,
            commands::set_character_visible,
            commands::reset_character_position,
            commands::set_hit_region,
            commands::show_character_menu,
            commands::open_settings,
            commands::open_dev_panel,
            commands::exit_app,
            commands::list_monitors,
            commands::move_character_to_monitor,
            commands::set_force_interactive,
        ])
        .on_window_event(window_manager::on_window_event)
        .setup(|app| {
            let handle = app.handle().clone();
            log::info!(
                "[app] ZEN {} starting ({} build, autostart launch: {})",
                app.package_info().version,
                if cfg!(debug_assertions) { "debug" } else { "release" },
                std::env::args().any(|a| a == "--autostart"),
            );
            app.manage(persistence::PrefsStore::load(&handle));
            persistence::init_autostart(&handle);
            window_manager::setup(&handle)?;
            tray::setup(&handle)?;
            hotkeys::register(&handle);
            voice::init(&handle);
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("failed to build ZEN")
        .run(|app, event| match event {
            // Hidden windows are not "closed", but if every window were ever
            // destroyed, stay resident in the tray. Only `exit` (code set) quits.
            RunEvent::ExitRequested { code: None, api, .. } => api.prevent_exit(),
            RunEvent::Exit => voice::stop(app),
            _ => {}
        });
}
