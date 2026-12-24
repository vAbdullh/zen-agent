//! Shape-aware click-through for the transparent character window.
//!
//! WebView2 captures the mouse over the *whole* window rectangle, even fully
//! transparent pixels. To avoid blocking the apps underneath, a small thread
//! polls the cursor and switches `set_ignore_cursor_events` only when the
//! cursor crosses the character's ellipse. The frontend reports that ellipse
//! (logical px, relative to the window) via `set_hit_region`.
//!
//! Cost: one `GetCursorPos` per tick (25 Hz near the window, ~8 Hz when the
//! cursor is far away, ~4 Hz while hidden) and a Tauri call only on change.

use serde::Deserialize;
use std::{
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    thread,
    time::Duration,
};
use tauri::WebviewWindow;

#[derive(Debug, Clone, Copy, Deserialize)]
pub struct HitRegion {
    pub cx: f64,
    pub cy: f64,
    pub rx: f64,
    pub ry: f64,
}

impl Default for HitRegion {
    fn default() -> Self {
        // Matches the character's resting head in a 180x140 window.
        Self { cx: 90.0, cy: 80.0, rx: 60.0, ry: 50.0 }
    }
}

impl HitRegion {
    fn contains(&self, x: f64, y: f64) -> bool {
        if self.rx <= 0.0 || self.ry <= 0.0 {
            return false;
        }
        let dx = (x - self.cx) / self.rx;
        let dy = (y - self.cy) / self.ry;
        dx * dx + dy * dy <= 1.0
    }
}

#[derive(Default)]
pub struct HitTester {
    region: Mutex<HitRegion>,
    /// Dev-tools override: keep the whole window interactive.
    force_interactive: AtomicBool,
}

impl HitTester {
    pub fn set_region(&self, region: HitRegion) {
        log::debug!("[hit-test] region = {region:?}");
        *self.region.lock().unwrap() = region;
    }

    pub fn set_force_interactive(&self, force: bool) {
        log::info!("[hit-test] force interactive = {force}");
        self.force_interactive.store(force, Ordering::Relaxed);
    }
}

#[cfg(windows)]
pub fn spawn(window: WebviewWindow, visible: Arc<AtomicBool>, tester: Arc<HitTester>) {
    use super::win32;

    let Some(hwnd) = win32::raw_hwnd(&window) else {
        log::warn!("[hit-test] no HWND; click-through disabled");
        return;
    };

    thread::Builder::new()
        .name("hit-test".into())
        .spawn(move || {
            const NEAR: Duration = Duration::from_millis(40);
            const FAR: Duration = Duration::from_millis(120);
            const HIDDEN: Duration = Duration::from_millis(250);
            const NEAR_MARGIN: f64 = 80.0;

            // Windows are created interactive.
            let mut interactive = true;
            log::info!("[hit-test] started");

            loop {
                if !win32::is_window(hwnd) {
                    break;
                }
                if !visible.load(Ordering::Relaxed) {
                    thread::sleep(HIDDEN);
                    continue;
                }
                let Some(sample) = win32::sample_cursor(hwnd) else {
                    thread::sleep(FAR);
                    continue;
                };

                let region = *tester.region.lock().unwrap();
                let inside = region.contains(sample.x, sample.y);
                // Never drop interactivity in the middle of a press/drag.
                let held = interactive && win32::left_button_down();
                let want = inside || held || tester.force_interactive.load(Ordering::Relaxed);

                if want != interactive {
                    match window.set_ignore_cursor_events(!want) {
                        Ok(()) => {
                            interactive = want;
                            log::trace!("[hit-test] interactive = {want}");
                        }
                        Err(err) => {
                            log::warn!("[hit-test] set_ignore_cursor_events failed: {err}");
                            break;
                        }
                    }
                }

                let near = sample.x > -NEAR_MARGIN
                    && sample.y > -NEAR_MARGIN
                    && sample.x < sample.width + NEAR_MARGIN
                    && sample.y < sample.height + NEAR_MARGIN;
                thread::sleep(if near { NEAR } else { FAR });
            }
            log::info!("[hit-test] stopped (window gone)");
        })
        .expect("spawn hit-test thread");
}

#[cfg(not(windows))]
pub fn spawn(_window: WebviewWindow, _visible: Arc<AtomicBool>, _tester: Arc<HitTester>) {
    log::warn!("[hit-test] shape-aware click-through is only implemented on Windows");
}
