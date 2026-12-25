//! User preferences persisted as JSON in the app config directory
//! (`%APPDATA%\com.myagent.zen\prefs.json`).
//!
//! Writes are atomic (temp file + rename). High-frequency updates such as the
//! character position while dragging go through a debounced writer thread that
//! blocks on a channel, so it costs nothing while idle.

use serde::{Deserialize, Serialize};
use std::{
    fs,
    path::PathBuf,
    sync::{mpsc, Arc, Mutex},
    thread,
    time::Duration,
};
use tauri::{AppHandle, Manager};

const PREFS_FILE: &str = "prefs.json";
const SAVE_DEBOUNCE: Duration = Duration::from_millis(400);

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "lowercase")]
pub enum ThemePref {
    #[default]
    System,
    Light,
    Dark,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "lowercase")]
pub enum MotionPref {
    #[default]
    System,
    Reduced,
    Full,
}

/// Face contrast: follow the detected backdrop, or force a variant.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "lowercase")]
pub enum FaceContrast {
    #[default]
    Auto,
    Dark,
    Light,
}

/// Physical (device-pixel) position in virtual-desktop coordinates.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
pub struct SavedPosition {
    pub x: i32,
    pub y: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Prefs {
    pub version: u32,
    pub character_position: Option<SavedPosition>,
    pub character_visible: bool,
    pub theme: ThemePref,
    pub motion: MotionPref,
    pub face_contrast: FaceContrast,
    /// Set once autostart has been enabled on first (release) launch, so a
    /// user who later disables it is not overridden.
    pub autostart_initialized: bool,
    /// Voice service (wake word, speech) on/off.
    pub voice_enabled: bool,
    /// Audio device names; None or empty = system default.
    pub voice_input_device: Option<String>,
    pub voice_output_device: Option<String>,
}

impl Default for Prefs {
    fn default() -> Self {
        Self {
            version: 1,
            character_position: None,
            character_visible: true,
            theme: ThemePref::System,
            motion: MotionPref::System,
            face_contrast: FaceContrast::Auto,
            autostart_initialized: false,
            voice_enabled: true,
            voice_input_device: None,
            voice_output_device: None,
        }
    }
}

/// Shape sent to the frontend (`shared/types/ipc.ts` → `PrefsView`).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PrefsView {
    pub character_visible: bool,
    pub theme: ThemePref,
    pub motion: MotionPref,
    pub face_contrast: FaceContrast,
    pub autostart: bool,
    pub voice_enabled: bool,
    pub voice_input_device: Option<String>,
    pub voice_output_device: Option<String>,
}

/// Partial update from the frontend (`shared/types/ipc.ts` → `PrefsPatch`).
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrefsPatch {
    pub theme: Option<ThemePref>,
    pub motion: Option<MotionPref>,
    pub face_contrast: Option<FaceContrast>,
    /// "" selects the system default device.
    pub voice_input_device: Option<String>,
    pub voice_output_device: Option<String>,
}

struct Inner {
    path: PathBuf,
    prefs: Mutex<Prefs>,
}

impl Inner {
    fn save(&self) {
        let snapshot = self.prefs.lock().unwrap().clone();
        let json = match serde_json::to_string_pretty(&snapshot) {
            Ok(json) => json,
            Err(err) => {
                log::error!("[prefs] serialize failed: {err}");
                return;
            }
        };
        let tmp = self.path.with_extension("json.tmp");
        let result = fs::write(&tmp, json).and_then(|_| fs::rename(&tmp, &self.path));
        match result {
            Ok(()) => log::debug!("[prefs] saved {}", self.path.display()),
            Err(err) => log::error!("[prefs] write {} failed: {err}", self.path.display()),
        }
    }
}

pub struct PrefsStore {
    inner: Arc<Inner>,
    deferred_tx: Mutex<mpsc::Sender<()>>,
}

impl PrefsStore {
    pub fn load(app: &AppHandle) -> Self {
        let dir = app
            .path()
            .app_config_dir()
            .unwrap_or_else(|_| std::env::temp_dir().join("zen"));
        if let Err(err) = fs::create_dir_all(&dir) {
            log::error!("[prefs] cannot create {}: {err}", dir.display());
        }
        let path = dir.join(PREFS_FILE);

        let prefs = match fs::read_to_string(&path) {
            // Tolerate a UTF-8 BOM (e.g. after hand-editing in Notepad).
            Ok(text) => match serde_json::from_str::<Prefs>(text.trim_start_matches('\u{feff}')) {
                Ok(prefs) => {
                    log::info!("[prefs] loaded {}", path.display());
                    prefs
                }
                Err(err) => {
                    log::warn!("[prefs] {} is corrupt ({err}); backing up and using defaults", path.display());
                    let _ = fs::rename(&path, path.with_extension("json.bak"));
                    Prefs::default()
                }
            },
            Err(_) => {
                log::info!("[prefs] no prefs file yet; using defaults");
                Prefs::default()
            }
        };

        let inner = Arc::new(Inner { path, prefs: Mutex::new(prefs) });
        let (tx, rx) = mpsc::channel::<()>();
        let writer = Arc::clone(&inner);
        thread::Builder::new()
            .name("prefs-writer".into())
            .spawn(move || {
                // Block until a change arrives, then wait for a quiet period.
                while rx.recv().is_ok() {
                    while rx.recv_timeout(SAVE_DEBOUNCE).is_ok() {}
                    writer.save();
                }
            })
            .expect("spawn prefs writer");

        Self { inner, deferred_tx: Mutex::new(tx) }
    }

    pub fn get(&self) -> Prefs {
        self.inner.prefs.lock().unwrap().clone()
    }

    /// Mutate and save immediately.
    pub fn update(&self, f: impl FnOnce(&mut Prefs)) -> Prefs {
        let updated = {
            let mut prefs = self.inner.prefs.lock().unwrap();
            f(&mut prefs);
            prefs.clone()
        };
        self.inner.save();
        updated
    }

    /// Mutate now, save after a quiet period (for drag positions).
    pub fn update_deferred(&self, f: impl FnOnce(&mut Prefs)) {
        f(&mut self.inner.prefs.lock().unwrap());
        let _ = self.deferred_tx.lock().unwrap().send(());
    }

    /// Write pending changes synchronously (used before exit).
    pub fn flush(&self) {
        self.inner.save();
    }
}

pub fn view(app: &AppHandle) -> PrefsView {
    let prefs = app.state::<PrefsStore>().get();
    PrefsView {
        character_visible: prefs.character_visible,
        theme: prefs.theme,
        motion: prefs.motion,
        face_contrast: prefs.face_contrast,
        autostart: autostart_enabled(app),
        voice_enabled: prefs.voice_enabled,
        voice_input_device: prefs.voice_input_device,
        voice_output_device: prefs.voice_output_device,
    }
}

pub fn autostart_enabled(app: &AppHandle) -> bool {
    use tauri_plugin_autostart::ManagerExt;
    app.autolaunch().is_enabled().unwrap_or(false)
}

pub fn set_autostart(app: &AppHandle, enabled: bool) -> Result<(), String> {
    use tauri_plugin_autostart::ManagerExt;
    let launcher = app.autolaunch();
    let result = if enabled { launcher.enable() } else { launcher.disable() };
    result.map_err(|err| {
        log::error!("[autostart] set {enabled} failed: {err}");
        err.to_string()
    })?;
    log::info!("[autostart] {}", if enabled { "enabled" } else { "disabled" });
    Ok(())
}

/// Enable launch-at-login on the first release-build launch. Debug builds are
/// skipped so a dev executable path never lands in the Run registry key.
pub fn init_autostart(app: &AppHandle) {
    if cfg!(debug_assertions) {
        log::info!("[autostart] debug build: skipping first-run autostart registration");
        return;
    }
    let store = app.state::<PrefsStore>();
    if store.get().autostart_initialized {
        // Keep the Run entry pointing at *this* executable, so it follows the
        // app after it is installed, updated or moved.
        if autostart_enabled(app) {
            let _ = set_autostart(app, true);
        }
        return;
    }
    if set_autostart(app, true).is_ok() {
        store.update(|p| p.autostart_initialized = true);
    }
}
