//! Detects whether the desktop *behind* the character is dark or light, so the
//! face can lift its contrast on dark apps.
//!
//! The character window's corners are fully transparent, so the composed
//! screen pixels there are exactly what lies behind the face. Every ~1.2 s
//! (only while visible) we copy the window's rectangle from the screen once and
//! average the luma of a few empty-corner points. Hysteresis avoids flicker on
//! mid-grey backgrounds. Emits `companion://backdrop` only on change.

use serde::Serialize;
use std::{
    sync::{
        atomic::{AtomicBool, AtomicU8, Ordering},
        Arc,
    },
    thread,
    time::Duration,
};
use tauri::{AppHandle, Emitter};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Backdrop {
    Dark,
    Light,
}

const DARK: u8 = 0;
const LIGHT: u8 = 1;

/// Latest detected backdrop (for windows that load after the last change).
#[derive(Default)]
pub struct BackdropState(AtomicU8);

impl BackdropState {
    pub fn get(&self) -> Backdrop {
        if self.0.load(Ordering::Relaxed) == LIGHT { Backdrop::Light } else { Backdrop::Dark }
    }
}

/// Empty points of the 180x140 face window (logical px), clear of the eyes,
/// brows, mouth and the top-right state indicators.
const SAMPLE_POINTS: [(f64, f64); 10] = [
    (6.0, 6.0),
    (60.0, 6.0),
    (6.0, 40.0),
    (6.0, 80.0),
    (6.0, 134.0),
    (50.0, 134.0),
    (90.0, 134.0),
    (130.0, 134.0),
    (174.0, 134.0),
    (174.0, 80.0),
];
/// sRGB luma thresholds (0..1) with hysteresis.
const TO_DARK_BELOW: f64 = 0.40;
const TO_LIGHT_ABOVE: f64 = 0.52;

#[cfg(windows)]
pub fn spawn(
    app: AppHandle,
    window: tauri::WebviewWindow,
    visible: Arc<AtomicBool>,
    state: Arc<BackdropState>,
    enabled: impl Fn(&AppHandle) -> bool + Send + 'static,
) {
    use super::win32;
    const TICK: Duration = Duration::from_millis(1200);

    let Some(hwnd) = win32::raw_hwnd(&window) else { return };
    thread::Builder::new()
        .name("backdrop".into())
        .spawn(move || {
            let mut current: Option<Backdrop> = None;
            while win32::is_window(hwnd) {
                thread::sleep(TICK);
                if !visible.load(Ordering::Relaxed) || !enabled(&app) {
                    continue;
                }
                let Some(luma) = win32::sample_backdrop_luma(hwnd, &SAMPLE_POINTS) else { continue };
                let next = match current {
                    Some(Backdrop::Light) if luma < TO_DARK_BELOW => Backdrop::Dark,
                    Some(Backdrop::Dark) if luma > TO_LIGHT_ABOVE => Backdrop::Light,
                    Some(same) => same,
                    None if luma < (TO_DARK_BELOW + TO_LIGHT_ABOVE) / 2.0 => Backdrop::Dark,
                    None => Backdrop::Light,
                };
                if current != Some(next) {
                    current = Some(next);
                    state.0.store(if next == Backdrop::Light { LIGHT } else { DARK }, Ordering::Relaxed);
                    log::info!("[backdrop] {next:?} (luma {luma:.2})");
                    let _ = app.emit_to(super::CHARACTER, super::events::BACKDROP, next);
                }
            }
        })
        .expect("spawn backdrop thread");
}

#[cfg(not(windows))]
pub fn spawn(
    _app: AppHandle,
    _window: tauri::WebviewWindow,
    _visible: Arc<AtomicBool>,
    _state: Arc<BackdropState>,
    _enabled: impl Fn(&AppHandle) -> bool + Send + 'static,
) {
}
